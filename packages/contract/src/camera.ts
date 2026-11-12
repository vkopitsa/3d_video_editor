/** Optional camera framing in studio.json. Defaults (distance 1, no fov, offset 0) leave the video unchanged. */
export type CameraSettings = {
  distance?: number; // multiplier on each camera position's offset from its look-at target
  fov?: number; // degrees; overrides the project's field of view
  heightOffset?: number; // world units added to the camera Y
};

export const CAMERA_DEFAULTS = { distance: 1, heightOffset: 0 } as const;
export const CAMERA_LIMITS = { distance: [0.5, 3], fov: [10, 120], heightOffset: [-10, 10] } as const;

/** Error message for unusable camera settings, or null. */
export function validateCamera(c: unknown): string | null {
  if (c === undefined) return null;
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return 'camera must be an object';
  const o = c as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(k in CAMERA_LIMITS)) return `camera.${k} is not a known setting`;
  for (const k of ['distance', 'fov', 'heightOffset'] as const) {
    const v = o[k];
    if (v === undefined) continue;
    const [lo, hi] = CAMERA_LIMITS[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return `camera.${k} must be a number`;
    if (v < lo || v > hi) return `camera.${k} must be between ${lo} and ${hi}`;
  }
  return null;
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
