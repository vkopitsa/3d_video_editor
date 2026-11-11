/** The current frame survives reloads per tab; it is keyed by project so a switch never carries a frame over. */
export type FrameStorage = { getItem(k: string): string | null; setItem(k: string, v: string): void };

const FRAME_KEY = 'studio.frame';

export function saveFrame(s: FrameStorage, project: string, frame: number): void {
  try { s.setItem(FRAME_KEY, JSON.stringify({ project, frame })); } catch { /* ignore */ }
}

/** The frame saved for `project`, clamped to 0..max; 0 for another project or anything unreadable. */
export function loadFrame(s: FrameStorage, project: string, max: number): number {
  try {
    const v = JSON.parse(s.getItem(FRAME_KEY) ?? 'null');
    if (!v || typeof v !== 'object' || v.project !== project || typeof v.frame !== 'number' || !Number.isFinite(v.frame)) return 0;
    return Math.min(Math.max(0, Math.round(v.frame)), Math.max(0, max));
  } catch { return 0; }
}
