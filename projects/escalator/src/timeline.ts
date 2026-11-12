import { Easing } from "remotion";
import { chainLoop, PITCH, N_STEPS } from "./geometry";

export const FPS = 30;
export const DURATION_S = 300;
export const DURATION = FPS * DURATION_S;

const ramp = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const pulse = (t: number, a: number, b: number, e = 0.8) => Math.min(ramp(t, a, a + e), 1 - ramp(t, b - e, b));

// ---------- main escalator chain speed (units / s) ----------
const BASE = 0.55;
// emergency stop demo: button pressed at 218.0 s, escalator decelerates, rests, restarts at 221.0 s
export const STOP_PRESS = 218;
export const STOP_RESTART = 221;
const smooth = (x: number) => x * x * (3 - 2 * x);
// 1 = running, 0 = stopped
export const runFactor = (t: number) =>
  1 - smooth(ramp(t, STOP_PRESS, STOP_PRESS + 1.4)) + smooth(ramp(t, STOP_RESTART, STOP_RESTART + 1.6));
// 0..1 button depression (stop press, then restart press)
export const stopPress = (t: number) =>
  Math.max(pulse(t, STOP_PRESS, STOP_PRESS + 0.5, 0.2), pulse(t, STOP_RESTART, STOP_RESTART + 0.5, 0.2));
export const speedAt = (t: number) => (BASE + (1.15 - BASE) * pulse(t, 232, 256, 1.5)) * runFactor(t);
const DIST: number[] = [];
{
  let d = 0;
  for (let f = 0; f <= DURATION + 1; f++) {
    DIST.push(d);
    d += speedAt(f / FPS) / FPS;
  }
}
export const distAt = (frame: number) => DIST[Math.max(0, Math.min(DIST.length - 1, Math.round(frame)))];

// the step the camera follows in the full-loop shot
const FOLLOW_START = 232;
// index of the step that sits on the lower landing at second `startS`
const stepAtLanding = (startS: number) => {
  const d = distAt(startS * FPS);
  const target = 0.6; // on the lower landing
  let i = Math.round((target - d) / PITCH) % N_STEPS;
  if (i < 0) i += N_STEPS;
  return i;
};
export const FOLLOW_INDEX = stepAtLanding(FOLLOW_START);
// hook tease (5.2-9.6 s): a different step is shown riding up from the landing
export const TEASE_START = 5.2;
export const TEASE_END = 9.6;
export const TEASE_INDEX = stepAtLanding(TEASE_START);
export const followIndexAt = (t: number) => (t < 100 ? TEASE_INDEX : FOLLOW_INDEX);

// ---------- highlights ----------
const H: Record<string, [number, number][]> = {
  truss: [[21, 38]],
  tread: [[45, 50]],
  riser: [[50, 54]],
  wheels: [[54, 60]],
  yellow: [[60, 65]],
  chain: [[70, 90]],
  mainTrack: [[95, 108], [114, 122]],
  trailerTrack: [[104, 122]],
  motor: [[127, 134]],
  brake: [[134, 139]],
  gearbox: [[139, 145]],
  driveChain: [[145, 151]],
  sprocket: [[151, 158]],
  tension: [[162, 176]],
  handrail: [[180, 188]],
  hrDrive: [[188, 198]],
  comb: [[202, 214]],
  stop: [[217, 223]],
  brushes: [[223, 231]],
  follow: [[TEASE_START, TEASE_END], [232, 256]],
};
export const hl = (key: string, t: number) => {
  const r = H[key];
  if (!r) return 0;
  let v = 0;
  for (const [a, b] of r) v = Math.max(v, pulse(t, a, b, 0.6));
  return v * (0.65 + 0.35 * Math.sin(t * 5));
};

// ---------- camera ----------
type V3 = [number, number, number];
type Key = { s: number; p: V3; t: V3 };
const KEYS: Key[] = [
  { s: 0, p: [-4, 5, 11], t: [4.5, 1.5, 0] },
  { s: 9, p: [3, 6.5, 13], t: [5, 1.5, 0] },
  { s: 18, p: [14, 5, 10], t: [5, 1.5, 0] },
  { s: 26, p: [6, 2.5, 12], t: [5, 1.2, 0] },
  { s: 34, p: [2, -1, 8], t: [4, 1, 0] },
  { s: 40, p: [-1, 2.5, 5.8], t: [-3, 1.3, 1.8] },
  { s: 47, p: [-1.7, 1.9, 3.4], t: [-3, 1.3, 1.8] },
  { s: 55, p: [-4.5, 1.8, 3.4], t: [-3, 1.25, 1.8] },
  { s: 62, p: [-4.4, 2.3, 0.4], t: [-3, 1.3, 1.8] },
  { s: 68, p: [2.4, 1.7, 2.8], t: [3.6, 1.0, 0.6] },
  { s: 77, p: [4.6, 1.8, 2.3], t: [4.9, 1.4, 0.6] },
  { s: 86, p: [6.3, 2.8, 2.3], t: [6.2, 2.2, 0.6] },
  { s: 93, p: [2.6, 1.4, 3.2], t: [2.4, 0.2, 0.6] },
  { s: 103, p: [1.9, 0.7, 2.6], t: [2.3, 0.1, 0.6] },
  { s: 113, p: [8.4, 3.7, 3.3], t: [8.0, 2.7, 0.6] },
  { s: 125, p: [11.6, 3.4, 4.4], t: [9.4, 2.5, 0.3] },
  { s: 135, p: [8.0, 3.0, 3.0], t: [8.0, 2.5, 0] },
  { s: 145, p: [10.2, 2.7, 3.0], t: [9.3, 2.5, 0.6] },
  { s: 152, p: [11.6, 2.0, 3.4], t: [10, 2.5, 0] },
  { s: 160, p: [-1.8, 0.6, 3.6], t: [-0.2, -0.4, 0.3] },
  { s: 169, p: [1.2, 0.1, 3.2], t: [-0.3, -0.5, 0.3] },
  { s: 178, p: [8.0, 4.5, 4.0], t: [9.5, 3.4, 0.75] },
  { s: 188, p: [10.8, 4.1, 3.2], t: [9.7, 3.35, 0.75] },
  { s: 200, p: [9.0, 3.85, 0.2], t: [10.1, 3.15, 0] },
  { s: 208, p: [9.3, 3.75, -0.1], t: [10.1, 3.15, 0] },
  { s: 216, p: [-0.9, 0.95, 2.1], t: [-0.4, 0.47, 0.78] },
  // emergency stop: stay on the button for the press, cut over to the motor brake while stopped, hold until restart
  { s: 217.8, p: [-0.9, 0.95, 2.1], t: [-0.4, 0.47, 0.78] },
  { s: 219.4, p: [7.6, 2.9, 2.6], t: [7.8, 2.5, 0] },
  { s: 221, p: [7.6, 2.9, 2.6], t: [7.8, 2.5, 0] },
  { s: 224, p: [1.2, 1.5, 2.2], t: [1.9, 0.45, 0.5] },
  { s: 232, p: [0.2, 1.8, 3.6], t: [0.6, 0.3, 0] },
  { s: 256, p: [2, 2.8, -1.2], t: [4.5, 0.2, -6] },
  { s: 262, p: [7, 1.6, -3.3], t: [5.5, 0, -6] },
  { s: 268, p: [0.5, 3.4, -7.0], t: [5, 0.9, -12] },
  { s: 275, p: [10.5, 2.6, -8.6], t: [7.5, 1.0, -12] },
  { s: 281, p: [5, 7.5, -12], t: [5, 1.5, -20] },
  { s: 287, p: [11.5, 4.0, -15.5], t: [5, 1.5, -20] },
  { s: 293, p: [17, 9, 10], t: [5, 0.5, -9] },
  { s: 300, p: [3.2, 6.4, 1.4], t: [5, 1.0, 0] }, // look down onto the steps
];
const ease = Easing.inOut(Easing.cubic);
// Dolly arcs: for the long moves (keyed by segment start second) the camera position bows by this
// offset mid-move (sin curve), so the path curves instead of running in a straight line.
// Zero at both ends, so every key and every timing is unchanged.
const ARC: Record<number, V3> = {
  9: [0, 1.2, 2.5],
  18: [0, 0.8, 2],
  86: [0.5, 0.6, 1.5],
  93: [0, 0.5, 1.2],
  103: [0, 0.6, 1.5],
  113: [0.5, 0.5, 1.5],
  125: [0, 0.4, 1.5],
  135: [0.5, 0.3, 1.2],
  160: [0, 0.3, 1.2],
  169: [0, 0.3, 1.2],
  178: [0.5, 0.5, 1.5],
  188: [0, 0.5, 2],
  256: [0, 0.8, -0.8],
  262: [0, 1.2, 0.6],
  268: [0, 0.8, 0.5],
};
export const cameraKey = (t: number) => {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].s) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const u = ease(ramp(t, a.s, b.s));
  const mix = (x: V3, y: V3) => x.map((v, k) => v + (y[k] - v) * u) as V3;
  const arc = ARC[a.s];
  const bow = arc ? Math.sin(Math.PI * u) : 0;
  const p = mix(a.p, b.p);
  if (arc) for (let j = 0; j < 3; j++) p[j] += arc[j] * bow;
  return { p, t: mix(a.t, b.t) };
};

export const camera = (t: number) => {
  const k = cameraKey(t);
  const tease = t < 100;
  const w = tease ? ease(pulse(t, TEASE_START, TEASE_END, 1.2)) : ease(pulse(t, 232, 256, 2.5));
  if (w <= 0) return k;
  const s = followIndexAt(t) * PITCH + distAt(t * FPS);
  const q = chainLoop.sample(s);
  // the tease looks down over the balustrade (cladding is still closed); the finale rides beside the step
  const tgt: V3 = tease ? [q.x + 0.6, q.y, 0] : [q.x - 0.2, q.y + 0.1, 0];
  const pos: V3 = tease ? [q.x - 1.6, q.y + 4.4, 1.0] : [q.x + 0.6, q.y + 1.5, 3.4];
  const mix = (x: V3, y: V3) => x.map((v, j) => v + (y[j] - v) * w) as V3;
  return { p: mix(k.p, pos), t: mix(k.t, tgt) };
};

export const vis = (t: number, a: number, b: number, e = 1) => pulse(t, a, b, e);
