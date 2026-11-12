import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export type ChatEvent = { type: string; [k: string]: unknown };
export type Chat = { id: string; title: string; createdAt: number; updatedAt: number; sdkSessionId?: string; events: ChatEvent[] };
export type ChatInfo = { id: string; title: string; updatedAt: number };

const ID = /^[0-9a-f-]{36}$/;

/**
 * Chats of one project in `<projectDir>/.studio/chats/<id>.json`. The agent cannot touch `.studio`, and a `*`
 * .gitignore keeps the files out of every commit. Writes are synchronous (small files); consecutive `text` deltas are
 * merged in memory and written with the next other event (every turn ends with `done`).
 */
export class ChatStore {
  private dir: string;
  private cache = new Map<string, Chat>();

  constructor(projectDir: string) {
    this.dir = path.join(projectDir, '.studio', 'chats');
  }

  private file = (id: string) => path.join(this.dir, `${id}.json`);

  private write(c: Chat): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(path.join(this.dir, '.gitignore'), '*\n');
    writeFileSync(this.file(c.id), JSON.stringify(c));
  }

  load(id: string): Chat | null {
    if (!ID.test(id)) return null;
    const hit = this.cache.get(id);
    if (hit) return hit;
    try {
      const c = JSON.parse(readFileSync(this.file(id), 'utf8')) as Chat;
      if (c?.id !== id || !Array.isArray(c.events)) return null;
      this.cache.set(id, c);
      return c;
    } catch {
      return null;
    }
  }

  /** Most recent first. */
  list(): ChatInfo[] {
    let names: string[] = [];
    try { names = readdirSync(this.dir); } catch { /* no chats yet */ }
    const out: ChatInfo[] = [];
    for (const n of names) {
      const c = n.endsWith('.json') ? this.load(n.slice(0, -5)) : null;
      if (c) out.push({ id: c.id, title: c.title, updatedAt: c.updatedAt });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** The persisted current chat id, else the most recent chat, else null. */
  currentId(): string | null {
    try {
      const id = readFileSync(path.join(this.dir, 'current'), 'utf8').trim();
      if (this.load(id)) return id;
    } catch { /* none stored */ }
    return this.list()[0]?.id ?? null;
  }

  setCurrent(id: string): boolean {
    if (!this.load(id)) return false;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(path.join(this.dir, 'current'), id);
    return true;
  }

  /** Starts a chat and makes it current; an existing empty current chat is reused. */
  create(): Chat {
    const cur = this.currentId();
    const reuse = cur ? this.load(cur) : null;
    if (reuse && reuse.events.length === 0) return reuse;
    const now = Date.now();
    const c: Chat = { id: randomUUID(), title: '', createdAt: now, updatedAt: now, events: [] };
    this.cache.set(c.id, c);
    this.write(c);
    this.setCurrent(c.id);
    return c;
  }

  /** The current chat, created when there is none. */
  ensureCurrent(): Chat {
    const id = this.currentId();
    return (id ? this.load(id) : null) ?? this.create();
  }

  append(id: string, ev: ChatEvent): void {
    const c = this.load(id);
    if (!c) return;
    const last = c.events[c.events.length - 1];
    c.updatedAt = Date.now();
    if (ev.type === 'text' && last?.type === 'text') {
      last.text = String(last.text) + String(ev.text);
      return;
    }
    c.events.push(ev);
    if (ev.type === 'user' && !c.title) c.title = String(ev.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    this.write(c);
  }

  setSession(id: string, sdkSessionId: string | undefined): void {
    const c = this.load(id);
    if (!c) return;
    if (sdkSessionId) c.sdkSessionId = sdkSessionId;
    else delete c.sdkSessionId;
    this.write(c);
  }

  /** Deletes a chat; the current one falls back to the most recent remaining chat. */
  delete(id: string): void {
    if (!ID.test(id)) return;
    const wasCurrent = this.currentId() === id;
    this.cache.delete(id);
    rmSync(this.file(id), { force: true });
    if (wasCurrent) {
      const next = this.list()[0];
      if (next) this.setCurrent(next.id);
      else rmSync(path.join(this.dir, 'current'), { force: true });
    }
  }
}
