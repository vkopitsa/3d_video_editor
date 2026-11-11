import { camera } from "../timeline";

/** Per-frame post-processing parameters. A pure function of the time `t`: no state, no history. */
export interface PostParams {
  /** Distance from the camera to the camera target, world units. */
  focusDistance: number;
  /** Depth range (world units) around the focus distance that stays sharp. */
  focusRange: number;
  /** Bokeh blur scale. */
  bokehScale: number;
  /** AO radius (world units) and strength: wide shots get a larger, stronger AO so contact darkening reads from far away. */
  aoRadius: number;
  aoIntensity: number;
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Distances (camera to target) at which DOF is fully on (close-up) and at its wide-shot minimum. */
export const CLOSE_DIST = 5.5;
export const WIDE_DIST = 13;
export const BOKEH_CLOSE = 2.4;
export const BOKEH_WIDE = 0.35;

export const postParams = (t: number): PostParams => {
  const { p, t: tg } = camera(t);
  const focusDistance = Math.hypot(p[0] - tg[0], p[1] - tg[1], p[2] - tg[2]);
  const close = 1 - smooth(CLOSE_DIST, WIDE_DIST, focusDistance);
  return {
    focusDistance,
    // Depth of the sharp zone scales with distance; close-ups get a thin slice, wide shots a deep one.
    focusRange: focusDistance * (0.55 - 0.3 * close),
    bokehScale: BOKEH_WIDE + (BOKEH_CLOSE - BOKEH_WIDE) * close,
    aoRadius: Math.min(2.2, Math.max(0.6, focusDistance * 0.1 + 0.3)),
    aoIntensity: 2.2 + 1.8 * (1 - close),
  };
};
