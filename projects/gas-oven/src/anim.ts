import * as THREE from "three";

/** Pure helpers: everything below is a function of the frame number only. */

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
export const smooth = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

/** Deterministic hash in [0,1). Replaces Math.random. */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export type Key = [frame: number, value: number];
export type Key3 = [frame: number, value: [number, number, number]];

/** Smoothstep between keys; held before the first and after the last. */
export function keyed(frame: number, keys: Key[]): number {
  if (frame <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (frame <= keys[i][0]) {
      const [f0, v0] = keys[i - 1];
      const [f1, v1] = keys[i];
      return v0 + (v1 - v0) * smooth((frame - f0) / (f1 - f0));
    }
  }
  return keys[keys.length - 1][1];
}

export function keyed3(frame: number, keys: Key3[]): [number, number, number] {
  return [0, 1, 2].map((a) => keyed(frame, keys.map(([f, v]) => [f, v[a]] as Key))) as [number, number, number];
}

/** World layout (units ~ metres). The oven is centred on the origin, which is the camera's look-at target. */
export const FLOOR_Y = -0.46;
export const COUNTER_Y = 0.46;
export const TABLE_Y = 0.3;
export const RACK_LOW_Y = -0.1;
export const RACK_HIGH_Y = 0.07;

/** Story timeline in frames (30 fps, 9000 frames = 5 minutes). */
export const T = {
  doorOpen1: [1800, 1890], // show the burner
  doorClose1: [4780, 4870], // turkey is in
  doorOpen2: [5700, 5790], // pies go in
  doorClose2: [6000, 6090],
  doorOpen3: [7200, 7290], // everything comes out
  doorClose3: [7800, 7890],
} as const;

/** 0 = closed, 1 = fully open. */
export const doorAmount = (f: number) =>
  keyed(f, [
    [0, 0], [T.doorOpen1[0], 0], [T.doorOpen1[1], 1],
    [T.doorClose1[0], 1], [T.doorClose1[1], 0],
    [T.doorOpen2[0], 0], [T.doorOpen2[1], 1],
    [T.doorClose2[0], 1], [T.doorClose2[1], 0],
    [T.doorOpen3[0], 0], [T.doorOpen3[1], 1],
    [T.doorClose3[0], 1], [T.doorClose3[1], 0],
  ]);

/** Oven temperature 0..1 (0 = cold, 1 = 190 C). */
export const IGNITE = 2520; // 84 s: the knob is turned, the igniter glows, the burner lights
export const temperature = (f: number) =>
  keyed(f, [[0, 0], [IGNITE, 0], [3300, 0.55], [4200, 1], [7480, 1], [7700, 0.8], [9000, 0.25]]);

/** Thermostat explainer (116-122 s): probe reading swings around the set point and the flame throttles against it. */
export const THERMO_SET = 0.6;
export const thermoWin = (f: number) => keyed(f, [[3490, 0], [3530, 1], [3630, 1], [3665, 0]]);
export const thermoReading = (f: number) => THERMO_SET + 0.25 * Math.sin((f - 3530) / 17 + 1.2);
/** 1 = full gas, lower while the probe reads above the set point. */
export const thermoThrottle = (f: number) => 1 - 0.8 * thermoWin(f) * clamp01((thermoReading(f) - THERMO_SET) / 0.2 + 0.2);

/** Oven burner flame level 0..1: ignition whoosh, full while preheating, then the thermostat cycles it. */
export function ovenFlame(f: number): number {
  if (f < IGNITE || f > 7560) return 0;
  const ignite = keyed(f, [[IGNITE, 0], [IGNITE + 12, 1.25], [IGNITE + 100, 1]]);
  const off = keyed(f, [[7480, 1], [7545, 0]]);
  const hold = keyed(f, [[4200, 0], [4300, 1]]);
  const cycle = 0.5 + 0.5 * Math.sin(f / 140);
  const cyc = 0.2 + 0.8 * smooth(cycle * 2.4 - 0.4); // on/off breathing around the set point
  return ignite * off * (1 - hold + hold * cyc) * thermoThrottle(f);
}

/** Stovetop burner under the gravy pot. */
export const stoveFlame = (f: number) =>
  keyed(f, [[0, 0], [2380, 0], [2420, 1], [2700, 1], [2740, 0], [4000, 0], [4040, 0.7], [7300, 0.7], [7340, 0]]);

/** Meat and crust browning 0..1, advancing only while the door is shut and the oven is hot. */
export const browning = (f: number) => keyed(f, [[4870, 0], [5700, 0.55], [7200, 1]]);
export const pieBaking = (f: number) => keyed(f, [[6090, 0], [7200, 1]]);

const STATIC = new Map<string, THREE.MeshStandardMaterial>();
/** Module-level shared material cache. */
export function mat(color: string, rough = 0.7, metal = 0, emissive?: string, emissiveIntensity = 1): THREE.MeshStandardMaterial {
  const key = [color, rough, metal, emissive, emissiveIntensity].join("|");
  let m = STATIC.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = emissiveIntensity; }
    STATIC.set(key, m);
  }
  return m;
}

/** Slow sway of the whole kitchen about the Y axis (radians). The camera focus is rotated by the same angle. */
export const sway = (f: number) => Math.sin(f * 0.0042) * 0.3;
