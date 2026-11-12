import { watch, type FSWatcher } from 'node:fs';

const IGNORED_DIRS = new Set(['node_modules', '.git', 'renders', 'out', '.vite']);

/** True for paths (relative to the project dir) whose changes the UI never needs: deps, git, outputs, chats, locks. */
export function isIgnoredPath(rel: string): boolean {
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return true;
  if (parts.some((p) => IGNORED_DIRS.has(p))) return true;
  if (parts[0] === '.studio' && parts[1] !== 'skills' && parts[1] !== 'skills.json') return true;
  return false;
}

export type ProjectWatcher = { close(): void };

type Opts = {
  dir: string;
  onChange(paths: string[]): void;
  debounceMs?: number;
  /** Injected for tests. */
  watchFn?: (dir: string, cb: (event: string, file: string | null) => void) => { close(): void };
};

/** Watches the project dir recursively; reports the changed relative paths, debounced and filtered. */
export function watchProject({ dir, onChange, debounceMs = 200, watchFn }: Opts): ProjectWatcher {
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const cb = (_event: string, file: string | null) => {
    if (closed || !file) return;
    const rel = String(file).split('\\').join('/');
    if (isIgnoredPath(rel)) return;
    pending.add(rel);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const paths = [...pending].sort();
      pending.clear();
      if (!closed && paths.length) onChange(paths);
    }, debounceMs);
  };
  let w: { close(): void } | null = null;
  try {
    w = watchFn ? watchFn(dir, cb) : (watch(dir, { recursive: true }, cb as never) as FSWatcher);
    (w as FSWatcher).on?.('error', () => {});
  } catch (e) {
    console.warn('Project watcher could not start:', e instanceof Error ? e.message : e);
  }
  return {
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      pending.clear();
      w?.close();
    },
  };
}
