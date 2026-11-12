import { validateFrames, valueAt, type KeyPoint } from './keyframes';

/** A keyframe: a frame plus any subset of the parameters; omitted ones fall back to the static values. */
export type CameraKey = { frame: number; distance?: number; fov?: number; heightOffset?: number };
export const CAMERA_PARAMS = ['distance', 'fov', 'heightOffset'] as const;
export type CameraParam = (typeof CAMERA_PARAMS)[number];

/** Optional camera framing in studio.json. Defaults (distance 1, no fov, offset 0) leave the video unchanged. */
export type CameraSettings = {
  distance?: number; // multiplier on each camera position's offset from its look-at target
  fov?: number; // degrees; overrides the project's field of view
  heightOffset?: number; // world units added to the camera Y
  keys?: CameraKey[]; // animation: sorted, unique by frame; linear between keys, held outside them
};

export const CAMERA_DEFAULTS = { distance: 1, heightOffset: 0 } as const;
export const CAMERA_LIMITS = { distance: [0.5, 3], fov: [10, 120], heightOffset: [-10, 10] } as const;

/** Error message for unusable camera settings, or null. */
export function validateCamera(c: unknown, durationInFrames?: number): string | null {
  if (c === undefined) return null;
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return 'camera must be an object';
  const o = c as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(k in CAMERA_LIMITS) && k !== 'keys') return `camera.${k} is not a known setting`;
  for (const k of ['distance', 'fov', 'heightOffset'] as const) {
    const v = o[k];
    if (v === undefined) continue;
    const [lo, hi] = CAMERA_LIMITS[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return `camera.${k} must be a number`;
    if (v < lo || v > hi) return `camera.${k} must be between ${lo} and ${hi}`;
  }
  if (o.keys !== undefined) {
    if (!Array.isArray(o.keys)) return 'camera.keys must be an array';
    for (const key of o.keys) {
      if (typeof key !== 'object' || key === null || Array.isArray(key)) return 'camera.keys: each key must be an object';
      for (const k of Object.keys(key)) if (k !== 'frame' && !(k in CAMERA_LIMITS)) return `camera.keys: ${k} is not a known setting`;
      for (const k of CAMERA_PARAMS) {
        const v = (key as Record<string, unknown>)[k];
        if (v === undefined) continue;
        const [lo, hi] = CAMERA_LIMITS[k];
        if (typeof v !== 'number' || !Number.isFinite(v)) return `camera.keys: ${k} must be a number`;
        if (v < lo || v > hi) return `camera.keys: ${k} must be between ${lo} and ${hi}`;
      }
    }
    const bad = validateFrames((o.keys as { frame: unknown }[]).map((k) => k.frame), durationInFrames, 'camera.keys');
    if (bad) return bad;
  }
  return null;
}

/** Points of one parameter: the keys that set it, or (for keys that omit it) the static value when there is one. */
export function cameraParamPoints(c: CameraSettings | undefined, param: CameraParam): KeyPoint[] {
  const out: KeyPoint[] = [];
  for (const k of c?.keys ?? []) {
    const v = k[param] ?? c?.[param];
    if (v !== undefined) out.push({ frame: k.frame, value: v });
  }
  return out;
}

/**
 * The settings in effect at `frame` (no `keys` field): linear between keys, held before the first and after the last,
 * static values for parameters a key omits. Without keys it returns `c` itself, so output is unchanged.
 */
export function cameraAt(c: CameraSettings | undefined, frame: number): CameraSettings | undefined {
  if (!c?.keys?.length) return c;
  const distance = valueAt(cameraParamPoints(c, 'distance'), frame, c.distance ?? CAMERA_DEFAULTS.distance);
  const heightOffset = valueAt(cameraParamPoints(c, 'heightOffset'), frame, c.heightOffset ?? CAMERA_DEFAULTS.heightOffset);
  const fovPts = cameraParamPoints(c, 'fov');
  const fov = fovPts.length ? valueAt(fovPts, frame, 0) : c.fov;
  return { distance, heightOffset, ...(fov !== undefined ? { fov } : {}) };
}

type V3 = [number, number, number];

/**
 * Pure and frame-independent: scales the position's offset from the target by `distance`, then adds `heightOffset` to Y.
 * Defaults return the inputs unchanged.
 */
export function applyCamera(p: V3, t: V3, c?: CameraSettings): { p: V3; t: V3 } {
  const d = c?.distance ?? 1;
  const h = c?.heightOffset ?? 0;
  if (d === 1 && h === 0) return { p, t };
  return { p: [t[0] + (p[0] - t[0]) * d, t[1] + (p[1] - t[1]) * d + h, t[2] + (p[2] - t[2]) * d], t };
}
