import { mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MASK, addServer, deleteServer, listMasked, loadServers, setServerFlags, toSdkConfig, trustedNames, updateServer, validateServer } from './mcp';

const dir = () => mkdtempSync(path.join(tmpdir(), 'mcp-'));
const stdio = { name: 'fs', type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { TOKEN: 'secret' } };

describe('validateServer', () => {
  it('accepts stdio and http, defaulting enabled=true trusted=false', () => {
    const a = validateServer(stdio);
    expect(a).toMatchObject({ ok: true, value: { enabled: true, trusted: false, type: 'stdio' } });
    const b = validateServer({ name: 'web', type: 'sse', url: 'https://x.test/mcp', headers: { Authorization: 'Bearer 1' } });
    expect(b).toMatchObject({ ok: true, value: { type: 'sse' } });
  });
  it.each([
    [{ ...stdio, name: 'bad name' }],
    [{ ...stdio, name: 'a__b' }],
    [{ ...stdio, name: '' }],
    [{ ...stdio, command: ' ' }],
    [{ ...stdio, args: [1] }],
    [{ ...stdio, env: { 'A-B': 'x' } }],
    [{ ...stdio, env: { A: 'x\ny' } }],
    [{ ...stdio, type: 'ws' }],
    [{ ...stdio, trusted: 'yes' }],
    [{ name: 'w', type: 'http', url: 'file:///etc/passwd' }],
    [{ name: 'w', type: 'http', url: 'nope' }],
    [{ name: 'w', type: 'http', url: 'https://x.test', headers: { 'Bad Key': 'v' } }],
    [{ ...stdio, env: { A: MASK } }],
    [null],
  ])('rejects %j', (raw) => {
    expect(validateServer(raw).ok).toBe(false);
  });
});

describe('persistence', () => {
  it('adds, rejects duplicates, lists masked, and stores with 0600', async () => {
    const d = dir();
    expect(await loadServers(d)).toEqual([]);
    expect((await addServer(d, stdio)).ok).toBe(true);
    expect((await addServer(d, stdio)).ok).toBe(false);
    const list = await listMasked(d);
    expect(list[0]).toMatchObject({ env: { TOKEN: MASK } });
    expect(JSON.stringify(list)).not.toContain('secret');
    expect((await loadServers(d))[0]).toMatchObject({ env: { TOKEN: 'secret' } });
    expect(statSync(path.join(d, '.studio/mcp.json')).mode & 0o777).toBe(0o600);
  });
  it('update keeps masked secrets, replaces edited ones, refuses renames', async () => {
    const d = dir();
    await addServer(d, { ...stdio, env: { TOKEN: 'secret', OTHER: 'o' } });
    const r = await updateServer(d, 'fs', { ...stdio, env: { TOKEN: MASK, OTHER: 'new' } });
    expect(r.ok).toBe(true);
    expect((await loadServers(d))[0]).toMatchObject({ env: { TOKEN: 'secret', OTHER: 'new' } });
    expect((await updateServer(d, 'fs', { ...stdio, name: 'other' })).ok).toBe(false);
    expect((await updateServer(d, 'nope', stdio)).ok).toBe(false);
  });
  it('toggles flags and deletes', async () => {
    const d = dir();
    await addServer(d, stdio);
    expect((await setServerFlags(d, 'fs', { trusted: true, enabled: false })).ok).toBe(true);
    expect((await setServerFlags(d, 'fs', { trusted: 1 })).ok).toBe(false);
    expect((await loadServers(d))[0]).toMatchObject({ trusted: true, enabled: false });
    expect((await deleteServer(d, 'fs')).ok).toBe(true);
    expect((await deleteServer(d, 'fs')).ok).toBe(false);
    expect(await loadServers(d)).toEqual([]);
  });
  it('a corrupt file is an error, not an empty list', async () => {
    const d = dir();
    await addServer(d, stdio);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path.join(d, '.studio/mcp.json'), '{nope');
    await expect(loadServers(d)).rejects.toThrow(/JSON/);
    expect(readFileSync(path.join(d, '.studio/mcp.json'), 'utf8')).toBe('{nope');
  });
});

describe('agent config', () => {
  it('passes only enabled servers; trusted only when enabled', () => {
    const s = [
      validateServer({ ...stdio, trusted: true }),
      validateServer({ name: 'off', type: 'http', url: 'https://a.test', enabled: false, trusted: true }),
      validateServer({ name: 'web', type: 'http', url: 'https://a.test' }),
    ].map((r) => (r as { ok: true; value: any }).value);
    expect(Object.keys(toSdkConfig(s))).toEqual(['fs', 'web']);
    expect(toSdkConfig(s).fs).toEqual({ type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { TOKEN: 'secret' } });
    expect(trustedNames(s)).toEqual(['fs']);
  });
});
