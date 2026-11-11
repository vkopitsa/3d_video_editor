import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectHost, type HostDeps, type ProjectContext } from './projectHost';
import type { Session } from './session';
import type { RenderManager } from './render';

const manifest = {
  id: 'p', title: 'P', compositionId: 'P', fps: 30, width: 10, height: 10, durationInFrames: 60,
  scenes: [{ id: 'a', label: 'A', start: 0, end: 2 }], parts: [],
};

let root: string;
let calls: unknown[][];
let host: ProjectHost;
let busy: boolean;

const project = (name: string, studio: string = JSON.stringify(manifest)) => {
  mkdirSync(path.join(root, name), { recursive: true });
  writeFileSync(path.join(root, name, 'studio.json'), studio);
};

function deps(): HostDeps {
  return {
    repoDir: path.dirname(root),
    projectsDir: root,
    async makeContext(dir) {
      calls.push(['makeContext', dir]);
      const session = { get busy() { return busy; } } as unknown as Session;
      const render = { busyReason: () => null } as unknown as RenderManager;
      return { name: path.basename(dir), dir, session, render } satisfies ProjectContext;
    },
    async disposeContext(c) { calls.push(['disposeContext', c.name]); },
    async startPreview(dir) { calls.push(['startPreview', dir]); },
    async stopPreview() { calls.push(['stopPreview']); },
    broadcast(m) { calls.push(['broadcast', m]); },
  };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'host-'));
  calls = [];
  busy = false;
  host = new ProjectHost(deps());
});
afterEach(() => host.dispose());

describe('ProjectHost.open', () => {
  it('refuses unknown or unsafe names without touching anything', async () => {
    project('real');
    for (const n of ['missing', '../x', '..', 'a/b', 'Real', '']) {
      expect(await host.open(n)).toMatchObject({ ok: false });
    }
    expect(await host.open(42 as unknown as string)).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
    expect(host.current()).toBeNull();
  });

  it('refuses while Claude is working and keeps the old project', async () => {
    project('aa');
    project('bb');
    expect(await host.open('aa')).toEqual({ ok: true });
    busy = true;
    calls = [];
    expect(await host.open('bb')).toEqual({ ok: false, error: expect.stringMatching(/Claude/) });
    expect(host.current()?.name).toBe('aa');
    expect(calls).toEqual([]);
  });

  it('refuses while a render lock of a live process exists in any project', async () => {
    project('aa');
    project('bb');
    mkdirSync(path.join(root, 'bb/renders'));
    writeFileSync(path.join(root, 'bb/renders/.render.lock'), JSON.stringify({ pid: process.pid }));
    expect(await host.open('aa')).toEqual({ ok: false, error: expect.stringMatching(/render/) });
    expect(host.externalBusy()).toMatch(/render/);
    expect(calls).toEqual([]);
  });

  it('keeps the old project when the new studio.json is broken (preview untouched)', async () => {
    project('aa');
    project('bb', '{nope');
    await host.open('aa');
    calls = [];
    expect(await host.open('bb')).toEqual({ ok: false, error: expect.stringMatching(/studio\.json/) });
    expect(host.current()?.name).toBe('aa');
    expect(calls).toEqual([]);
  });

  it('switches in order: dispose, stop preview, make context, start preview, broadcast', async () => {
    project('aa');
    project('bb');
    await host.open('aa');
    calls = [];
    expect(await host.open('bb')).toEqual({ ok: true });
    const dir = path.join(root, 'bb');
    expect(calls).toEqual([
      ['disposeContext', 'aa'],
      ['stopPreview'],
      ['makeContext', dir],
      ['startPreview', dir],
      ['broadcast', { type: 'project-changed', name: 'bb' }],
    ]);
    expect(host.current()).toMatchObject({ name: 'bb', dir });
  });

  it('refuses a second switch while one is in progress', async () => {
    project('aa');
    project('bb');
    const first = host.open('aa');
    expect(await host.open('bb')).toMatchObject({ ok: false });
    expect(await first).toEqual({ ok: true });
    expect(host.current()?.name).toBe('aa');
  });
});

describe('ProjectHost.close', () => {
  it('leaves no project open and broadcasts name null', async () => {
    project('aa');
    await host.open('aa');
    calls = [];
    expect(await host.close()).toEqual({ ok: true });
    expect(host.current()).toBeNull();
    expect(calls).toEqual([['disposeContext', 'aa'], ['stopPreview'], ['broadcast', { type: 'project-changed', name: null }]]);
  });

  it('refuses while Claude is working', async () => {
    project('aa');
    await host.open('aa');
    busy = true;
    expect(await host.close()).toEqual({ ok: false, error: expect.stringMatching(/Claude/) });
    expect(host.current()?.name).toBe('aa');
  });
});

describe('ProjectHost.hold', () => {
  const deferred = () => { let resolve!: () => void; const p = new Promise<void>((r) => { resolve = r; }); return { p, resolve }; };

  it('reports the reason while held and refuses open, close and another hold', async () => {
    project('aa');
    project('bb');
    await host.open('aa');
    const gate = deferred();
    const held = host.hold('Studio is saving an asset.', async () => { await gate.p; return 7; });
    await new Promise((r) => setTimeout(r, 0));
    expect(host.externalBusy()).toBe('Studio is saving an asset.');
    expect(await host.busyReason()).toBe('Studio is saving an asset.');
    calls = [];
    expect(await host.open('bb')).toEqual({ ok: false, error: 'Studio is saving an asset.' });
    expect(await host.close()).toEqual({ ok: false, error: 'Studio is saving an asset.' });
    expect(await host.hold('other', async () => 1)).toEqual({ ok: false, error: 'Studio is saving an asset.' });
    expect(calls).toEqual([]);
    gate.resolve();
    expect(await held).toEqual({ ok: true, value: 7 });
    expect(host.externalBusy()).toBeNull();
    expect(await host.busyReason()).toBeNull();
    expect(host.current()?.name).toBe('aa');
  });

  it('is refused while Claude is working, and releases after fn throws', async () => {
    project('aa');
    await host.open('aa');
    busy = true;
    let ran = false;
    expect(await host.hold('x', async () => { ran = true; })).toEqual({ ok: false, error: expect.stringMatching(/Claude/) });
    expect(ran).toBe(false);
    busy = false;
    await expect(host.hold('x', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(host.externalBusy()).toBeNull();
  });

  it('is refused during a switch', async () => {
    project('aa');
    const gate = deferred();
    let started!: () => void;
    const inPreview = new Promise<void>((r) => { started = r; });
    host.dispose();
    host = new ProjectHost({ ...deps(), async startPreview() { started(); await gate.p; } });
    const opening = host.open('aa');
    await inPreview; // the switch is in progress
    expect(await host.hold('x', async () => 1)).toEqual({ ok: false, error: expect.stringMatching(/switching/) });
    gate.resolve();
    expect(await opening).toEqual({ ok: true });
  });

  it('can open a project from inside the hold (create + open)', async () => {
    project('aa');
    const r = await host.hold('Studio is creating a project.', async (h) => h.open('aa'));
    expect(r).toEqual({ ok: true, value: { ok: true } });
    expect(host.current()?.name).toBe('aa');
    expect(host.externalBusy()).toBeNull();
  });
});
