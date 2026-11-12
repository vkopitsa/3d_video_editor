import { describe, expect, it, vi } from 'vitest';
import { isIgnoredPath, watchProject } from './projectWatcher';

describe('isIgnoredPath', () => {
  it('ignores deps, git, outputs, chats', () => {
    for (const p of ['node_modules/a/b.js', '.git/HEAD', 'renders/x.mp4', 'out/x.png', '.studio/chats/1.json', '.studio/mcp.json', 'a/node_modules/x', '']) expect(isIgnoredPath(p)).toBe(true);
  });
  it('keeps project files and skills', () => {
    for (const p of ['studio.json', 'src/Main.tsx', 'public/captions/uk.srt', 'audio-tracks.json', '.studio/skills/a/SKILL.md', '.studio/skills.json']) expect(isIgnoredPath(p)).toBe(false);
  });
});

describe('watchProject', () => {
  const setup = () => {
    vi.useFakeTimers();
    let cb!: (e: string, f: string | null) => void;
    const close = vi.fn();
    const onChange = vi.fn();
    const w = watchProject({ dir: '/p', onChange, debounceMs: 200, watchFn: (_d, c) => { cb = c; return { close }; } });
    return { cb: (f: string | null) => cb('change', f), close, onChange, w };
  };
  it('debounces, dedupes and filters', () => {
    const s = setup();
    s.cb('studio.json'); s.cb('studio.json'); s.cb('node_modules/x'); s.cb('src/A.tsx'); s.cb(null);
    vi.advanceTimersByTime(199);
    expect(s.onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(s.onChange).toHaveBeenCalledOnce();
    expect(s.onChange).toHaveBeenCalledWith(['src/A.tsx', 'studio.json']);
    vi.useRealTimers();
  });
  it('emits nothing for ignored-only changes and nothing after close', () => {
    const s = setup();
    s.cb('.git/index');
    vi.advanceTimersByTime(500);
    expect(s.onChange).not.toHaveBeenCalled();
    s.cb('studio.json');
    s.w.close();
    vi.advanceTimersByTime(500);
    expect(s.onChange).not.toHaveBeenCalled();
    expect(s.close).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
