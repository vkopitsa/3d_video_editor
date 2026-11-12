import { CAMERA_LIMITS, cameraParamPoints, valueAt, type CameraKey, type CameraParam, type CameraSettings, type KeyPoint } from '@studio/contract';

/** Pure model for keyframed automation lines. Points are sorted by frame with unique frames. */
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (v: number) => Math.round(v * 1000) / 1000;

export type Bounds = { lo: number; hi: number; total: number };

/** Value to Y pixel (hi at the top) inside a lane of height `h` with `pad` px above and below. */
export const valueToY = (v: number, lo: number, hi: number, h: number, pad = 4) => pad + (1 - (clamp(v, lo, hi) - lo) / (hi - lo)) * (h - 2 * pad);
export const yToValue = (y: number, lo: number, hi: number, h: number, pad = 4) => round(clamp(lo + (1 - (y - pad) / (h - 2 * pad)) * (hi - lo), lo, hi));

/** Adds a point at `frame` with the curve's *current* value, so the curve does not change. Existing frame: no-op. */
export function addPoint(pts: KeyPoint[], frame: number, fallback: number, b: Bounds): { points: KeyPoint[]; index: number } {
  const f = clamp(Math.round(frame), 0, b.total);
  const at = pts.findIndex((p) => p.frame === f);
  if (at >= 0) return { points: pts, index: at };
  const point = { frame: f, value: round(clamp(valueAt(pts, f, fallback), b.lo, b.hi)) };
  const index = pts.filter((p) => p.frame < f).length;
  return { points: [...pts.slice(0, index), point, ...pts.slice(index)], index };
}

/** Moves a point: the value is clamped to the bounds, the frame strictly between its neighbours (and 0..total). */
export function movePoint(pts: KeyPoint[], index: number, frame: number, value: number, b: Bounds): KeyPoint[] {
  if (index < 0 || index >= pts.length) return pts;
  const lo = index > 0 ? pts[index - 1].frame + 1 : 0;
  const hi = index < pts.length - 1 ? pts[index + 1].frame - 1 : b.total;
  const next = { frame: clamp(Math.round(frame), lo, Math.max(lo, hi)), value: round(clamp(value, b.lo, b.hi)) };
  return pts.map((p, i) => (i === index ? next : p));
}

export const deletePoint = (pts: KeyPoint[], index: number): KeyPoint[] => pts.filter((_, i) => i !== index);

/**
 * "Range" helper: inserts boundary points at the range start and end holding the current values there, so the curve
 * is unchanged and points dragged between them only affect that range. Order of the two frames does not matter.
 */
export function addRange(pts: KeyPoint[], a: number, c: number, fallback: number, b: Bounds): KeyPoint[] {
  const [s, e] = [a, c].map((f) => clamp(Math.round(f), 0, b.total)).sort((x, y) => x - y);
  const first = addPoint(pts, s, fallback, b).points;
  // The second insertion samples the original curve (the first one did not change it).
  return addPoint(first, e, fallback, b).points;
}

/** Camera lane edit: converts the edited points of one parameter back into keys (see docs on the data format). */
export function setCameraParamPoints(c: CameraSettings | undefined, param: CameraParam, pts: KeyPoint[]): CameraKey[] {
  const keys = (c?.keys ?? []).map((k) => ({ ...k }));
  const shown = keys.filter((k) => (k[param] ?? c?.[param]) !== undefined); // same set as cameraParamPoints
  const explicit = (k: CameraKey) => (['distance', 'fov', 'heightOffset'] as const).filter((p) => k[p] !== undefined).length;
  let out: CameraKey[];
  if (pts.length === shown.length) {
    shown.forEach((k, i) => {
      const old = k[param] ?? c?.[param];
      if (pts[i].value !== old) k[param] = pts[i].value;
      k.frame = pts[i].frame;
    });
    out = keys;
  } else {
    const frames = new Set(pts.map((p) => p.frame));
    const had = new Set(shown.map((k) => k.frame));
    out = keys.filter((k) => {
      if (!had.has(k.frame) || frames.has(k.frame)) return true;
      if (k[param] === undefined && explicit(k) > 0) return true; // pinned only by the static fallback: nothing to remove
      delete k[param];
      return explicit(k) > 0;
    });
    for (const p of pts) {
      const k = out.find((x) => x.frame === p.frame);
      if (!k) out.push({ frame: p.frame, [param]: p.value });
      else if (!had.has(p.frame) || p.value !== (k[param] ?? c?.[param])) k[param] = p.value;
    }
  }
  // Sorted and unique by frame (a drag across a key of another parameter merges the two).
  const byFrame = new Map<number, CameraKey>();
  for (const k of [...out].sort((x, y) => x.frame - y.frame)) byFrame.set(k.frame, { ...byFrame.get(k.frame), ...k });
  return [...byFrame.values()].filter((k) => explicit(k) > 0);
}

export const CAMERA_LANES: { param: CameraParam; label: string; unit: string; lo: number; hi: number; fallback: number }[] = [
  { param: 'distance', label: 'Distance', unit: '×', lo: CAMERA_LIMITS.distance[0], hi: CAMERA_LIMITS.distance[1], fallback: 1 },
  { param: 'fov', label: 'Field of view', unit: '°', lo: CAMERA_LIMITS.fov[0], hi: CAMERA_LIMITS.fov[1], fallback: 38 },
  { param: 'heightOffset', label: 'Height', unit: '', lo: CAMERA_LIMITS.heightOffset[0], hi: CAMERA_LIMITS.heightOffset[1], fallback: 0 },
];
export { cameraParamPoints };
