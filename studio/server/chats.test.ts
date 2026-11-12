import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ChatStore } from './chats';

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'chats-')); });

describe('ChatStore', () => {
  it('creates, titles from the first user message, persists and reloads', () => {
    const s = new ChatStore(dir);
    expect(s.currentId()).toBeNull();
    const c = s.create();
    s.append(c.id, { type: 'user', text: 'x'.repeat(100), tags: [] });
    s.append(c.id, { type: 'done', ok: true });
    const again = new ChatStore(dir);
    expect(again.currentId()).toBe(c.id);
    const l = again.load(c.id)!;
    expect(l.title).toBe('x'.repeat(60));
    expect(l.events.map((e) => e.type)).toEqual(['user', 'done']);
    expect(again.list()).toEqual([{ id: c.id, title: 'x'.repeat(60), updatedAt: expect.any(Number) }]);
  });

  it('merges consecutive text events and writes them with the next other event', () => {
    const s = new ChatStore(dir);
    const c = s.create();
    s.append(c.id, { type: 'user', text: 'q', tags: [] });
    s.append(c.id, { type: 'text', text: 'a' });
    s.append(c.id, { type: 'text', text: 'b' });
    const file = path.join(dir, '.studio/chats', `${c.id}.json`);
    expect(JSON.parse(readFileSync(file, 'utf8')).events.map((e: { type: string }) => e.type)).toEqual(['user', 'text']);
    s.append(c.id, { type: 'tool', name: 'Read', summary: '' });
    s.append(c.id, { type: 'text', text: 'c' });
    const ev = new ChatStore(dir).load(c.id)!.events;
    expect(ev).toHaveLength(4);
    expect(ev[1].text).toBe('ab');
  });

  it('reuses an empty current chat, keeps others, and ignores itself in git', () => {
    const s = new ChatStore(dir);
    const a = s.create();
    expect(s.create().id).toBe(a.id);
    s.append(a.id, { type: 'user', text: 'one', tags: [] });
    const b = s.create();
    expect(b.id).not.toBe(a.id);
    expect(s.currentId()).toBe(b.id);
    expect(readFileSync(path.join(dir, '.studio/chats/.gitignore'), 'utf8')).toBe('*\n');
    expect(s.setCurrent(a.id)).toBe(true);
    expect(new ChatStore(dir).currentId()).toBe(a.id);
    expect(s.setCurrent('nope')).toBe(false);
  });

  it('stores the sdk session id and deletes with fallback of the current chat', () => {
    const s = new ChatStore(dir);
    const a = s.create();
    s.append(a.id, { type: 'user', text: 'one', tags: [] });
    s.setSession(a.id, 'sid-1');
    expect(new ChatStore(dir).load(a.id)!.sdkSessionId).toBe('sid-1');
    const b = s.create();
    s.delete(b.id);
    expect(s.currentId()).toBe(a.id);
    s.delete(a.id);
    expect(s.currentId()).toBeNull();
    expect(existsSync(path.join(dir, '.studio/chats', `${a.id}.json`))).toBe(false);
  });

  it('refuses ids that are not uuids (no path traversal)', () => {
    const s = new ChatStore(dir);
    expect(s.load('../../x')).toBeNull();
    s.delete('../../x');
  });
});
