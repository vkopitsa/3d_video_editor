import { callouts, type Callout } from "./calloutData";
import { smooth } from "./anim";
import { piePos, turkeyPos } from "./Food";

/**
 * Where the camera looks and how tight it is, as pure functions of the frame.
 * The camera glides from part to part; long gaps with no callout return to the wide view.
 * Distance and fov are written into studio.json camera.keys from `cameraStops()`.
 */
const FPS = 30;
export const GLIDE = 18; // frames the camera needs to arrive at (and the ghosting needs to fade in/out for) each part
const GAP = 120; // gaps longer than this (frames) go back to the wide establishing shot
export const CLOSE_DISTANCE = 0.6;
export const WIDE_DISTANCE = 1.0;
export const WIDE_FOV = 38;

type V3 = [number, number, number];
const resolve = (c: Callout, f: number): V3 => {
  if (Array.isArray(c.at)) return c.at;
  const b = c.at.follow === "turkey" ? turkeyPos(f) : piePos(f, c.at.follow === "pie-a" ? 0 : 1);
  return [b[0] + c.at.off[0], b[1] + c.at.off[1], b[2] + c.at.off[2]];
};

type Stop = { frame: number; c?: Callout; distance: number; fov: number };
const stops: Stop[] = [{ frame: 0, distance: 1.9, fov: WIDE_FOV }];
{
  let prevEnd = 0;
  for (const c of callouts) {
    const a = Math.round(c.from * FPS) + GLIDE;
    const b = Math.round(c.to * FPS) - GLIDE;
    if (prevEnd === 0) {
      stops.push({ frame: 450, distance: 1.5, fov: WIDE_FOV }, { frame: a - 30, distance: WIDE_DISTANCE, fov: WIDE_FOV });
    } else if (a - prevEnd > GAP) {
      stops.push({ frame: prevEnd + 30, distance: WIDE_DISTANCE, fov: WIDE_FOV }, { frame: a - 30, distance: WIDE_DISTANCE, fov: WIDE_FOV });
    }
    stops.push({ frame: a, c, distance: CLOSE_DISTANCE, fov: c.fov }, { frame: b, c, distance: CLOSE_DISTANCE, fov: c.fov });
    prevEnd = b;
  }
}
// drop wide stops that would be out of order
const ordered: Stop[] = [];
for (const s of stops) if (!ordered.length || s.frame > ordered[ordered.length - 1].frame) ordered.push(s);

export const cameraStops = () => ordered.map((s) => ({ frame: s.frame, distance: s.distance, fov: s.fov }));

/** World-space (stage coordinates) point the camera looks at. */
export function focusAt(f: number): V3 {
  const s = ordered;
  if (f <= s[0].frame) return [0, 0, 0];
  const point = (st: Stop, at: number): V3 => (st.c ? resolve(st.c, at) : [0, 0, 0]);
  for (let i = 1; i < s.length; i++) {
    if (f <= s[i].frame) {
      const a = s[i - 1], b = s[i];
      if (a.c && a.c === b.c) return resolve(a.c, f);
      const t = smooth((f - a.frame) / (b.frame - a.frame));
      const p = point(a, a.frame), q = point(b, b.frame);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    }
  }
  const last = s[s.length - 1];
  return point(last, last.frame);
}

/**
 * How strongly each part is in focus at this frame. `k` is 1 while any callout is active (everything else ghosts);
 * `w[part]` is 1 for the explained part, `ctxWeight` for its context parts.
 */
export function focusState(f: number): { k: number; w: Record<string, number> } {
  let k = 0;
  const w: Record<string, number> = {};
  for (const c of callouts) {
    const a = c.from * FPS, b = c.to * FPS;
    if (f < a - 2 || f > b + 2) continue;
    const r = smooth(Math.min((f - a) / GLIDE, (b - f) / GLIDE));
    if (r <= 0) continue;
    k = Math.max(k, r);
    w[c.part] = Math.max(w[c.part] ?? 0, r);
    for (const p of c.ctx) w[p] = Math.max(w[p] ?? 0, 0.55 * r);
  }
  return { k, w };
}

