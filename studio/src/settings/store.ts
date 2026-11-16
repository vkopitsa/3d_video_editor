import { useSyncExternalStore } from 'react';

/** Per-user editor settings, kept in this browser's localStorage. */
export type Settings = {
  /** Clock and timeline ruler: 03:23 or 203s. */
  timeFormat: 'mmss' | 'sec';
  /** Playback speed when a project opens. */
  defaultRate: number;
  /** Loop playback when a project opens. */
  loopByDefault: boolean;
  /** Seconds moved by the jump back / forward shortcuts. */
  jumpSeconds: number;
  /** Shortcut overrides: action id → key combo ('' = unbound). Missing ids use the default. */
  shortcuts: Record<string, string>;
};

export const DEFAULT_SETTINGS: Settings = { timeFormat: 'mmss', defaultRate: 1, loopByDefault: false, jumpSeconds: 1, shortcuts: {} };
export const RATES = [0.5, 1, 2];
const KEY = 'studio.settings';
const subs = new Set<() => void>();

/** Keeps only known, valid fields, so a stale or hand-edited value never breaks the editor. */
export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  const shortcuts: Record<string, string> = {};
  if (r.shortcuts && typeof r.shortcuts === 'object') {
    for (const [k, v] of Object.entries(r.shortcuts as object)) if (typeof v === 'string') shortcuts[k] = v;
  }
  return {
    timeFormat: r.timeFormat === 'sec' ? 'sec' : 'mmss',
    defaultRate: RATES.includes(r.defaultRate as number) ? (r.defaultRate as number) : d.defaultRate,
    loopByDefault: typeof r.loopByDefault === 'boolean' ? r.loopByDefault : d.loopByDefault,
    jumpSeconds: typeof r.jumpSeconds === 'number' && r.jumpSeconds >= 0.1 && r.jumpSeconds <= 60 ? r.jumpSeconds : d.jumpSeconds,
    shortcuts,
  };
}

let cur: Settings = (() => {
  try { return sanitize(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return DEFAULT_SETTINGS; }
})();

export const getSettings = () => cur;
export function setSettings(patch: Partial<Settings>) {
  cur = sanitize({ ...cur, ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* private mode: keep in memory */ }
  subs.forEach((f) => f());
}
export const useSettings = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, getSettings);
