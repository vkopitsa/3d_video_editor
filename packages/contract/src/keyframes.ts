export type KeyPoint = { frame: number; value: number };

/**
 * Linear interpolation over points sorted by frame. Holds the first value before the first point and the last value
 * after the last; `fallback` when there are no points. Pure.
 */
export function valueAt(points: readonly KeyPoint[], frame: number, fallback: number): number {
  const n = points.length;
  if (n === 0) return fallback;
  if (frame <= points[0].frame) return points[0].value;
  if (frame >= points[n - 1].frame) return points[n - 1].value;
  let i = 1;
  while (points[i].frame < frame) i++;
  const a = points[i - 1];
  const b = points[i];
  return a.value + ((b.value - a.value) * (frame - a.frame)) / (b.frame - a.frame);
}

/** Errors for a keyframe list: integer frames within 0..maxFrame, strictly increasing (sorted and unique). */
export function validateFrames(frames: unknown[], maxFrame: number | undefined, what: string): string | null {
  let prev = -1;
  for (const f of frames) {
    if (typeof f !== 'number' || !Number.isInteger(f) || f < 0) return `${what}: frame must be an integer >= 0`;
    if (maxFrame !== undefined && f > maxFrame) return `${what}: frame ${f} is past the end of the video (${maxFrame})`;
    if (f <= prev) return `${what}: frames must be sorted and unique`;
    prev = f;
  }
  return null;
}
