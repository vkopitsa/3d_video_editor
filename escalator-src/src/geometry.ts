// Kinematics for escalators / moving walks: profiles + closed chain loops.
export type XY = { x: number; y: number };
export type P = { x: number; y: number; t: number };

const smooth = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));

export type Profile = { pts: XY[]; yAt: (x: number) => number; XE: number; rise: number };

// flat - curved transition - incline - transition - flat
export const makeProfile = (flat: number, tr: number, rise: number, angDeg: number): Profile => {
  const tan = Math.tan((angDeg * Math.PI) / 180);
  const lh = rise > 0 ? rise / tan - tr : 0;
  const XE = rise > 0 ? 2 * flat + 2 * tr + lh : flat;
  const slope = (x: number) => {
    if (rise <= 0) return 0;
    if (x < flat + tr) return tan * smooth((x - flat) / tr);
    return tan * (1 - smooth((x - (flat + tr + lh)) / tr));
  };
  const dx = 0.01;
  const raw: XY[] = [];
  let y = 0;
  for (let x = 0; x <= XE + 1e-9; x += dx) {
    raw.push({ x, y });
    y += slope(x + dx / 2) * dx;
  }
  const k = rise > 0 ? rise / raw[raw.length - 1].y : 1;
  const pts = raw.map((p) => ({ x: p.x, y: p.y * k }));
  const yAt = (x: number) => {
    if (x <= 0) return 0;
    if (x >= XE) return rise;
    const i = Math.min(pts.length - 2, Math.floor(x / dx));
    const a = pts[i];
    const b = pts[i + 1];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  };
  return { pts, yAt, XE, rise };
};

export type Loop = { pts: P[]; cum: number[]; length: number; sample: (s: number) => P };

// Closed loop: upper path forward, semicircle down, same path shifted by -2r back, semicircle up.
// t = rigid rotation of a body carried by the turnaround (0 on top run, -PI on return run).
export const buildLoop = (upper: XY[], r: number): Loop => {
  const pts: P[] = [];
  upper.forEach((p) => pts.push({ x: p.x, y: p.y, t: 0 }));
  const last = upper[upper.length - 1];
  const first = upper[0];
  const n = 60;
  for (let i = 1; i < n; i++) {
    const f = (Math.PI * i) / n;
    pts.push({ x: last.x + r * Math.sin(f), y: last.y - r + r * Math.cos(f), t: -f });
  }
  for (let i = upper.length - 1; i >= 0; i--) pts.push({ x: upper[i].x, y: upper[i].y - 2 * r, t: -Math.PI });
  for (let i = 1; i < n; i++) {
    const f = (Math.PI * i) / n;
    pts.push({ x: first.x - r * Math.sin(f), y: first.y - r - r * Math.cos(f), t: -Math.PI - f });
  }
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum[cum.length - 1];
  const sample = (s0: number): P => {
    const s = ((s0 % length) + length) % length;
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[m] <= s) lo = m;
      else hi = m;
    }
    const a = pts[lo];
    const b = lo + 1 === pts.length ? { ...pts[0], t: -2 * Math.PI } : pts[lo + 1];
    const f = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, t: a.t + (b.t - a.t) * f };
  };
  return { pts, cum, length, sample };
};

export const handrailPath = (prof: Profile, h: number, ext: number): XY[] => {
  const pts: XY[] = [];
  for (let x = -ext; x <= prof.XE + ext + 1e-9; x += 0.02) pts.push({ x, y: prof.yAt(x) + h });
  return pts;
};

// ================= main escalator =================
export const ANG = (30 * Math.PI) / 180;
export const RISE = 3.0;
export const MAIN = makeProfile(1.8, 1.2, RISE, 30);
export const XE = MAIN.XE;
export const yAt = MAIN.yAt;
export const X0 = 0;
export const R = 0.5;
export const STEP_W = 1.0;
export const W2 = STEP_W / 2;
export const C = 0.15; // tread above chain pin
export const chainLoop = buildLoop(MAIN.pts, R);
export const N_STEPS = Math.round(chainLoop.length / 0.4);
export const PITCH = chainLoop.length / N_STEPS;
export const RISER = PITCH * Math.sin(ANG);

// z-layout (each side, absolute value)
export const Z = {
  trailer: W2 + 0.04,
  chain: W2 + 0.13,
  linkIn: W2 + 0.095,
  linkOut: W2 + 0.165,
  handrail: W2 + 0.25,
  truss: W2 + 0.42,
  clad: W2 + 0.46,
};

export const WHEEL_R = 0.055;
export const TRAILER = { x: -PITCH + 0.08, y: C - RISER + 0.01 }; // trailer wheel in step-local frame

const rot = (x: number, y: number, t: number) => ({ x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) });

// locus of a step-local point travelling round the loop
export const locus = (lx: number, ly: number, filter?: (p: P) => boolean): XY[][] => {
  const segs: XY[][] = [];
  let cur: XY[] = [];
  const n = 2400;
  for (let i = 0; i <= n; i++) {
    const p = chainLoop.sample((i / n) * chainLoop.length);
    if (filter && !filter(p)) {
      if (cur.length > 1) segs.push(cur);
      cur = [];
      continue;
    }
    const o = rot(lx, ly, p.t);
    cur.push({ x: p.x + o.x, y: p.y + o.y });
  }
  if (cur.length > 1) segs.push(cur);
  return segs;
};

export const HR = { H: 0.9, R: 0.32, EXT: 0.6 };
export const handrailLoop = buildLoop(handrailPath(MAIN, C + HR.H, HR.EXT), HR.R);
