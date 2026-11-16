import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { symlinkSync } from 'node:fs';
import { RenderManager, resolveStillFile, type RenderMsg } from './render';
import { spawnSync } from 'node:child_process';

let proj: string;
const script = (name: string, body: string) => writeFileSync(path.join(proj, `${name}.cjs`), body);
const setup = (externalBusy?: () => string | null) => {
  const out: RenderMsg[] = [];
  return { out, r: new RenderManager({ projectDir: proj, send: (m) => out.push(m), externalBusy, now: () => new Date('2026-11-11T10:20:30Z') }) };
};
const writeLock = (lock: unknown) => {
  mkdirSync(path.join(proj, 'renders'), { recursive: true });
  writeFileSync(path.join(proj, 'renders/.render.lock'), typeof lock === 'string' ? lock : JSON.stringify(lock));
};
const deadPid = () => { const r = spawnSync('true'); return r.pid!; };
const until = async (f: () => boolean) => { for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); };

beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'rend-'));
  writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ scripts: { render: 'node render.cjs', still: 'node still.cjs' } }));
  writeFileSync(path.join(proj, 'studio.json'), JSON.stringify({ scripts: { render: 'render', still: 'still', typecheck: 't' } }));
});

describe('RenderManager', () => {
  it('emits progress then done in order, ignoring noise', async () => {
    script('render', `console.log('hello');console.log('PROGRESS 1/2');console.log('PROGRESS 2/2');console.log('DONE x.mp4');`);
    const { r, out } = setup();
    expect(await r.startRender()).toEqual({ ok: true });
    await until(() => out.some((m) => m.type === 'render-done'));
    expect(out.filter((m) => m.type !== 'render-state')).toEqual([
      { type: 'render-progress', done: 1, total: 2 },
      { type: 'render-progress', done: 2, total: 2 },
      { type: 'render-done', path: 'x.mp4' },
    ]);
    await until(() => r.busyReason() === null);
    expect(r.busyReason()).toBeNull();
  });

  it('reports FAILED with the stderr tail', async () => {
    script('render', `console.error('chunk 3 crashed');console.log('FAILED boom');process.exit(1);`);
    const { r, out } = setup();
    await r.startRender();
    await until(() => out.some((m) => m.type === 'render-failed'));
    const f = out.find((m) => m.type === 'render-failed') as Extract<RenderMsg, { type: 'render-failed' }>;
    expect(f.reason).toBe('boom');
    expect(f.stderrTail).toContain('chunk 3 crashed');
    expect(out.some((m) => m.type === 'render-done')).toBe(false);
  });

  it('fails when exit is 0 but no DONE was printed', async () => {
    script('render', `console.log('PROGRESS 1/2');`);
    const { r, out } = setup();
    await r.startRender();
    await until(() => out.some((m) => m.type === 'render-failed'));
    expect(out.some((m) => m.type === 'render-done')).toBe(false);
  });

  it('is busy during an agent turn, and a second render/still is busy during a render', async () => {
    const turn = setup(() => 'Claude is working.');
    expect(await turn.r.startRender()).toEqual({ ok: false, busy: 'Claude is working.' });
    expect(await turn.r.runStill(5)).toMatchObject({ ok: false, busy: 'Claude is working.' });

    script('render', `setTimeout(()=>console.log('DONE y'),60000)`);
    const { r, out } = setup();
    await r.startRender();
    expect(r.busyReason()).toMatch(/render is running/);
    expect(await r.startRender()).toMatchObject({ ok: false });
    expect(await r.runStill(1)).toMatchObject({ ok: false });
    r.cancel();
    await until(() => out.some((m) => m.type === 'render-cancelled'));
    expect(out.some((m) => m.type === 'render-cancelled')).toBe(true);
    expect(out.some((m) => m.type === 'render-failed')).toBe(false);
  });

  it('cancel kills the whole process tree it spawned', async () => {
    const pidFile = path.join(proj, 'grandchild.pid');
    script('render', `const c=require('child_process').spawn('sleep',['60'],{stdio:'ignore'});require('fs').writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setInterval(()=>{},1000)`);
    const { r, out } = setup();
    await r.startRender();
    await until(() => existsSync(pidFile));
    const pid = Number(readFileSync(pidFile, 'utf8'));
    r.cancel();
    await until(() => out.some((m) => m.type === 'render-cancelled'));
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('runs a still with the final quality args', async () => {
    script('still', `const a=process.argv.slice(2);console.log('DONE '+a.join(' '));require('fs').writeFileSync(a.find(x=>x.startsWith('--out=')).slice(6),'png')`);
    const { r } = setup();
    expect(await r.runStill(12)).toEqual({ ok: true, file: 'out/studio-still-12.png' });
    expect(existsSync(path.join(proj, 'out/studio-still-12.png'))).toBe(true);
  });

  it('agent still passes jpg/scale args and ignores externalBusy', async () => {
    script('still', `const a=process.argv.slice(2);console.log('DONE '+a.join(' '));require('fs').writeFileSync(a.find(x=>x.startsWith('--out=')).slice(6),a.join(' '))`);
    const { r, out } = setup(() => 'Claude is working.');
    expect(await r.runAgentStill(7, { quality: 'draft', scale: 0.4 })).toEqual({ ok: true, file: 'out/studio-view-7.jpg' });
    expect(readFileSync(path.join(proj, 'out/studio-view-7.jpg'), 'utf8')).toBe('--frame=7 --quality=draft --scale=0.4 --out=out/studio-view-7.jpg');
    expect(out.some((m) => m.type === 'render-state' && m.running === 'still')).toBe(true);
  });

  it('agent still is refused while a job runs or a CLI render is live', async () => {
    script('render', `setInterval(()=>{},1000)`);
    const { r, out } = setup();
    await r.startRender();
    expect(await r.runAgentStill(1, { quality: 'draft', scale: 0.5 })).toMatchObject({ ok: false, busy: expect.any(String) });
    r.cancel();
    await until(() => out.some((m) => m.type === 'render-cancelled'));
    await until(() => r.busyReason() === null);
    writeLock({ pid: process.pid, out: 'renders/x.mp4' });
    expect(await r.runAgentStill(1, { quality: 'draft', scale: 0.5 })).toMatchObject({ ok: false, busy: expect.stringContaining('already rendering') });
  });

  it('reports a failed still', async () => {
    script('still', `console.error('no gpu');console.log('FAILED nope');process.exit(1)`);
    const { r } = setup();
    const res = await r.runStill(3);
    expect(res).toMatchObject({ ok: false });
    expect((res as { error: string }).error).toContain('nope');
    expect((res as { error: string }).error).toContain('no gpu');
  });

  it('rejects malformed frame ranges', async () => {
    const { r } = setup();
    await expect(r.startRender({ frames: '0-1; rm -rf' })).rejects.toThrow();
  });
});

describe('start races and shutdown', () => {
  it('second back-to-back startRender gets busy; a still and an agent turn see busy while starting', async () => {
    script('render', `setInterval(()=>{},1000)`);
    const { r, out } = setup();
    const a = r.startRender();
    expect(r.busyReason()).toMatch(/starting/); // what Session.externalBusy sees: an ask is rejected
    const b = r.startRender();
    const c = r.runStill(4);
    expect(await b).toMatchObject({ ok: false });
    expect(await c).toMatchObject({ ok: false, busy: expect.any(String) });
    expect(await a).toEqual({ ok: true });
    r.cancel();
    await until(() => out.some((m) => m.type === 'render-cancelled'));
  });

  it('releases the slot when starting fails', async () => {
    const { r } = setup();
    await expect(r.startRender({ frames: 'bad' })).rejects.toThrow();
    expect(r.busyReason()).toBeNull();
  });

  it('dispose kills the process group', async () => {
    const pidFile = path.join(proj, 'gc.pid');
    script('render', `const c=require('child_process').spawn('sleep',['60'],{stdio:'ignore'});require('fs').writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setInterval(()=>{},1000)`);
    const { r } = setup();
    await r.startRender();
    await until(() => existsSync(pidFile));
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await r.dispose();
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
    expect(() => process.kill(pid, 0)).toThrow();
    expect(r.busyReason()).toBeNull();
  });
});

describe('resolveStillFile', () => {
  it('only allows studio stills inside out/', () => {
    mkdirSync(path.join(proj, 'out'), { recursive: true });
    expect(resolveStillFile(proj, 'out/studio-still-5.png')).toBe(path.join(proj, 'out/studio-still-5.png'));
    for (const bad of ['../x.png', 'out/../studio.json', 'out/x.png', 'out/sub/studio-still-1.png', '/etc/passwd', 'out/studio-still-1.png\0', 5, undefined])
      expect(resolveStillFile(proj, bad)).toBeNull();
  });
  it('rejects a symlink leading out of out/', () => {
    mkdirSync(path.join(proj, 'out'), { recursive: true });
    symlinkSync(path.join(proj, 'studio.json'), path.join(proj, 'out/studio-still-9.png'));
    expect(resolveStillFile(proj, 'out/studio-still-9.png')).toBeNull();
  });
});

describe('Studio-specific output and the CLI render lock', () => {
  const argvScript = `require('fs').writeFileSync('argv.json',JSON.stringify(process.argv.slice(2)));console.log('DONE x');`;
  const argv = async (out: RenderMsg[]) => { await until(() => out.some((m) => m.type === 'render-done')); return JSON.parse(readFileSync(path.join(proj, 'argv.json'), 'utf8')) as string[]; };

  it('passes a Studio-only --out so it cannot touch the CLI output or work dir', async () => {
    script('render', argvScript);
    const { r, out } = setup();
    await r.startRender();
    expect(await argv(out)).toEqual(['--quality=final', '--out=renders/studio-20261111-102030.mp4']);
  });

  it('names a frame-range render after the range', async () => {
    script('render', argvScript);
    const { r, out } = setup();
    await r.startRender({ frames: '5-20' });
    expect(await argv(out)).toEqual(['--quality=final', '--frames=5-20', '--out=renders/studio-frames-5-20-20261111-102030.mp4']);
  });

  it('refuses to start while a live process holds renders/.render.lock', async () => {
    script('render', argvScript);
    writeLock({ pid: process.pid, out: 'renders/escalator-final.mp4', startedAt: 1 });
    const { r } = setup();
    const res = await r.startRender();
    expect(res).toMatchObject({ ok: false });
    expect((res as { busy: string }).busy).toMatch(/already rendering.*renders\/escalator-final\.mp4/is);
    expect(r.busyReason()).toBeNull();
    expect(await r.runStill(1)).not.toMatchObject({ busy: expect.stringMatching(/already rendering/) });
  });

  it('ignores a stale lock (dead pid) and a malformed lock', async () => {
    script('render', argvScript);
    for (const lock of [{ pid: deadPid(), out: 'x', startedAt: 1 }, 'not json', { pid: 'abc' }]) {
      writeLock(lock);
      const { r, out } = setup();
      expect(await r.startRender()).toEqual({ ok: true });
      await until(() => out.some((m) => m.type === 'render-done'));
    }
  });

  it('ignores the script names in studio.json (agent-editable) and runs fixed render/still', async () => {
    writeFileSync(path.join(proj, 'studio.json'), JSON.stringify({ scripts: { render: 'evil', still: 'evil', typecheck: 't' } }));
    script('render', `console.log('DONE ok')`);
    const { r, out } = setup();
    expect(await r.startRender()).toEqual({ ok: true });
    await until(() => out.some((m) => m.type === 'render-done'));
    expect(out.some((m) => m.type === 'render-done')).toBe(true);
  });

  it('dispose also kills descendants that left the process group (Chrome)', async () => {
    const pidFile = path.join(proj, 'chrome.pid');
    script('render', `const c=require('child_process').spawn('sleep',['60'],{stdio:'ignore',detached:true});require('fs').writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setInterval(()=>{},1000)`);
    const { r } = setup();
    await r.startRender();
    await until(() => existsSync(pidFile));
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await r.dispose();
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
