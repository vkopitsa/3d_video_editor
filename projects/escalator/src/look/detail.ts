import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { C, PITCH, RISER, STEP_W, WHEEL_R } from "../geometry";

// Modelled close-up detail: cleats, chain links, sprocket teeth, bolts, motor fins, housings.
// All builders are pure and memoised, so geometry is identical on every frame.

const lazy = <T,>(f: () => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

/** Box-project UVs in metres (dominant normal axis), so surface maps keep one texel density on every part. */
export const worldUV = (g: THREE.BufferGeometry) => {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const [u, v] = ax >= ay && ax >= az ? [p.getZ(i), p.getY(i)] : ay >= az ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
};

/** Merge geometries of mixed indexing: everything becomes non-indexed with position/normal/uv only. */
export const mergeAny = (list: THREE.BufferGeometry[]) => {
  const prepared = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g.clone();
    for (const name of Object.keys(n.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) n.deleteAttribute(name);
    if (!n.attributes.uv) n.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
    return n;
  });
  const out = worldUV(mergeGeometries(prepared, false)!);
  prepared.forEach((g) => g.dispose());
  return out;
};

const at = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => g.translate(x, y, z);
const box = (sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => at(new THREE.BoxGeometry(sx, sy, sz), x, y, z);

/** Hex bolt head pointing along `dir` from `p`. */
const _up = new THREE.Vector3(0, 1, 0);
export const bolt = (p: [number, number, number], dir: [number, number, number], r = 0.011, h = 0.009) => {
  const g = new THREE.CylinderGeometry(r, r, h, 6);
  g.translate(0, h / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, new THREE.Vector3(...dir).normalize());
  g.applyQuaternion(q);
  return at(g, ...p);
};

// ---------- cleats (the grooved running surface of a step) ----------
export const CLEAT_PITCH = 1 / 32;
export const CLEAT_H = 0.008;
/** z of the cleat ridge k on a tread (grooves, where comb teeth enter, lie half a pitch between). */
export const ridgeZ = (k: number) => -STEP_W / 2 + k * CLEAT_PITCH;
export const grooveZ = (k: number) => -STEP_W / 2 + (k + 0.5) * CLEAT_PITCH;
export const TREAD_RIDGES = [2, 30] as const; // first/last ridge index (inside the yellow border)
export const GROOVE_FROM = 2;
export const GROOVE_TO = 29;
const FRONT_YELLOW = 0.047;
const SIDE_YELLOW = 0.045;

/** Trapezoid ridge, length along +x from x=0, centred on z=0, base on y=0. */
const ridgeX = (len: number, wBot: number, wTop: number, h: number) => {
  const s = new THREE.Shape([new THREE.Vector2(-wBot / 2, 0), new THREE.Vector2(wBot / 2, 0), new THREE.Vector2(wTop / 2, h), new THREE.Vector2(-wTop / 2, h)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  return g;
};
/** Ridge along +y from y=0, protruding toward -x, centred on z=0 (rotated so the width runs along z). */
const ridgeY = (len: number, wBot: number, wTop: number, h: number) => {
  const s = new THREE.Shape([new THREE.Vector2(-wBot / 2, 0), new THREE.Vector2(wBot / 2, 0), new THREE.Vector2(wTop / 2, h), new THREE.Vector2(-wTop / 2, h)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.rotateY(Math.PI / 2);
  return g;
};

/** Tread: die-cast plate with modelled ridges running in the travel direction. Step-local frame. */
export const treadGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [box(PITCH, 0.006, STEP_W, -PITCH / 2, C - 0.011, 0)];
  const len = PITCH - FRONT_YELLOW - 0.002;
  for (let k = TREAD_RIDGES[0]; k <= TREAD_RIDGES[1]; k++) {
    const r = ridgeX(len, 0.019, 0.013, CLEAT_H);
    parts.push(at(r, -PITCH, C - 0.008, ridgeZ(k)));
  }
  return mergeAny(parts);
});

/** Riser: plate with vertical ridges, interleaving with the tread grooves of the step below. */
export const riserGeometry = lazy(() => {
  const x0 = -PITCH - 0.003;
  const parts: THREE.BufferGeometry[] = [box(0.006, RISER - 0.012, STEP_W - 0.02, x0 - 0.003, C - RISER / 2 - 0.006, 0)];
  const y0 = C - RISER - 0.006;
  const len = RISER - 0.016 + 0.006;
  for (let k = GROOVE_FROM; k <= GROOVE_TO; k++) {
    const r = ridgeY(len, 0.019, 0.013, 0.006);
    parts.push(at(r, x0 - 0.006, y0, grooveZ(k)));
  }
  return mergeAny(parts);
});

/** Yellow demarcation frame (front edge and both sides) of the tread. */
export const yellowGeometry = lazy(() =>
  mergeAny([
    box(FRONT_YELLOW, 0.013, STEP_W, -FRONT_YELLOW / 2, C - 0.0075, 0),
    box(PITCH - FRONT_YELLOW, 0.013, SIDE_YELLOW, -(PITCH + FRONT_YELLOW) / 2, C - 0.0075, STEP_W / 2 - SIDE_YELLOW / 2),
    box(PITCH - FRONT_YELLOW, 0.013, SIDE_YELLOW, -(PITCH + FRONT_YELLOW) / 2, C - 0.0075, -STEP_W / 2 + SIDE_YELLOW / 2),
  ])
);

/** Step body profile, with a small bevel so the edges catch light. */
export const stepBodyGeometry = lazy(() => {
  const s = new THREE.Shape();
  s.moveTo(0, C - 0.017);
  s.lineTo(-PITCH, C - 0.017);
  s.lineTo(-PITCH, C - RISER);
  s.lineTo(-0.03, -0.045);
  s.lineTo(0.02, -0.02);
  s.closePath();
  const depth = STEP_W - 0.03;
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return worldUV(g);
});

// pallet (moving walk): unit-length plate, ridges along x, scaled along x per pallet
export const palletGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [box(1, 0.04, 1.0, 0, 0.01, 0)];
  for (let k = TREAD_RIDGES[0]; k <= TREAD_RIDGES[1]; k++) parts.push(at(ridgeX(0.86, 0.019, 0.013, CLEAT_H), -0.5 + 0.01, 0.03, ridgeZ(k)));
  return mergeAny(parts);
});
export const palletYellowGeometry = lazy(() =>
  mergeAny([
    box(0.12, 0.012, 1.0, 0.44, 0.036, 0),
    box(0.88, 0.012, 0.045, -0.06, 0.036, 0.4775),
    box(0.88, 0.012, 0.045, -0.06, 0.036, -0.4775),
  ])
);

// ---------- comb plate ----------
const flipX = (g: THREE.BufferGeometry, dir: number) => (dir < 0 ? g.rotateY(Math.PI) : g);
const combBase = lazy(() => box(0.08, 0.02, STEP_W, 0, 0.005, 0));
const combTeeth = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  const w = 0.0105;
  for (let k = GROOVE_FROM; k <= GROOVE_TO; k++) {
    const s = new THREE.Shape([new THREE.Vector2(0, -0.007), new THREE.Vector2(0.14, -0.007), new THREE.Vector2(0.14, -0.0015), new THREE.Vector2(0.11, 0.0015), new THREE.Vector2(0, 0.006)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    g.translate(0.03, 0, grooveZ(k) - w / 2);
    parts.push(g);
  }
  return mergeAny(parts);
});
/** Comb plate frame (origin at the plate, teeth point along +x for dir=1, -x for dir=-1). */
const combCache = new Map<string, THREE.BufferGeometry>();
const combOnce = (key: string, make: () => THREE.BufferGeometry) => {
  let g = combCache.get(key);
  if (!g) combCache.set(key, (g = make()));
  return g;
};
export const combBaseGeometry = (dir: number) => combOnce("b" + dir, () => flipX(combBase().clone(), dir));
export const combTeethGeometry = (dir: number) => combOnce("t" + dir, () => flipX(combTeeth().clone(), dir));

// ---------- wheels ----------
export const tyreGeometry = lazy(() => {
  const w = 0.0225;
  const pts = [[0.032, -w], [0.049, -w], [0.0545, -w + 0.004], [WHEEL_R, -w + 0.0075], [WHEEL_R, w - 0.0075], [0.0545, w - 0.004], [0.049, w], [0.032, w]].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, 28);
});
export const hubGeometry = lazy(() => {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.034, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const h = new THREE.Path();
    h.absarc(Math.cos(a) * 0.021, Math.sin(a) * 0.021, 0.0065, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const c = new THREE.Path();
  c.absarc(0, 0, 0.009, 0, Math.PI * 2, true);
  s.holes.push(c);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -0.02);
  g.rotateX(Math.PI / 2);
  return g;
});

// ---------- gears / sprockets ----------
const gearCache = new Map<string, THREE.BufferGeometry>();
/**
 * Sprocket with real teeth: toothed outline, bore, lightening holes, hub boss and bolts.
 * `r` is the pitch-ish radius: teeth tips reach r + 0.4 th, roots sit at r - 0.6 th.
 */
export const gearGeometry = (r: number, teeth: number, w: number, th = Math.max(0.014, r * 0.14)) => {
  const key = `${r}|${teeth}|${w}|${th}`;
  let g = gearCache.get(key);
  if (g) return g;
  const tip = r + 0.4 * th;
  const root = r - 0.6 * th;
  const a = (2 * Math.PI) / teeth;
  const s = new THREE.Shape();
  const P = (rad: number, ang: number): [number, number] => [Math.cos(ang) * rad, Math.sin(ang) * rad];
  let first = true;
  const add = (p: [number, number]) => {
    if (first) s.moveTo(...p);
    else s.lineTo(...p);
    first = false;
  };
  for (let i = 0; i < teeth; i++) {
    const c = i * a;
    add(P(root, c - a * 0.46));
    add(P(root, c - a * 0.3));
    add(P(r * 0.5 + tip * 0.5, c - a * 0.19));
    add(P(tip, c - a * 0.09));
    add(P(tip, c + a * 0.09));
    add(P(r * 0.5 + tip * 0.5, c + a * 0.19));
    add(P(root, c + a * 0.3));
  }
  s.closePath();
  const bore = Math.max(0.012, r * 0.14);
  const hole = new THREE.Path();
  hole.absarc(0, 0, bore, 0, Math.PI * 2, true);
  s.holes.push(hole);
  if (r > 0.15) {
    const n = r > 0.35 ? 8 : 6;
    const hr = (root - r * 0.38) * 0.27;
    const at_ = (root + r * 0.38) / 2;
    for (let i = 0; i < n; i++) {
      const ang = ((i + 0.5) * 2 * Math.PI) / n;
      const h = new THREE.Path();
      h.absarc(Math.cos(ang) * at_, Math.sin(ang) * at_, hr, 0, Math.PI * 2, true);
      s.holes.push(h);
    }
  }
  const plate = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 10 });
  plate.translate(0, 0, -w / 2);
  const parts: THREE.BufferGeometry[] = [plate];
  const boss = new THREE.CylinderGeometry(Math.max(bore + 0.012, r * 0.3), Math.max(bore + 0.012, r * 0.3), w + 0.03, 20);
  boss.rotateX(Math.PI / 2);
  parts.push(boss);
  const hubR = Math.max(bore + 0.012, r * 0.3) * 0.72;
  const nb = r > 0.15 ? 6 : 4;
  for (let i = 0; i < nb; i++) {
    const ang = (i * 2 * Math.PI) / nb;
    parts.push(bolt([Math.cos(ang) * hubR, Math.sin(ang) * hubR, w / 2 + 0.015], [0, 0, 1], Math.max(0.004, r * 0.028), 0.006));
  }
  g = mergeAny(parts);
  gearCache.set(key, g);
  return g;
};

// ---------- chain ----------
const plateGeo = (p0: number, re: number, hw: number, hole: number, thick: number) => {
  const pts: THREE.Vector2[] = [];
  const arc = (cx: number, from: number, to: number) => {
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = ((from + ((to - from) * i) / n) * Math.PI) / 180;
      pts.push(new THREE.Vector2(cx + Math.cos(t) * re, Math.sin(t) * re));
    }
  };
  arc(-p0 / 2, 100, 260);
  pts.push(new THREE.Vector2(0, -hw));
  arc(p0 / 2, -80, 80);
  pts.push(new THREE.Vector2(0, hw));
  const s = new THREE.Shape(pts);
  for (const cx of [-p0 / 2, p0 / 2]) {
    const h = new THREE.Path();
    h.absarc(cx, 0, hole, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -thick / 2);
  return g;
};
export const LINK_P = PITCH / 4; // chain link pitch of the step chain
export const linkPlateGeometry = lazy(() => plateGeo(LINK_P, 0.024, 0.0175, 0.0085, 0.007));
export const linkRollerGeometry = lazy(() => {
  const g = new THREE.CylinderGeometry(0.0175, 0.0175, 0.05, 14);
  g.rotateX(Math.PI / 2);
  return g;
});
export const linkPinGeometry = lazy(() => {
  const g = new THREE.CylinderGeometry(0.0072, 0.0072, 0.1, 8);
  g.rotateX(Math.PI / 2);
  const head = (z: number) => {
    const h = new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 10);
    h.rotateX(Math.PI / 2);
    return at(h, 0, 0, z);
  };
  return mergeAny([g, head(0.052), head(-0.052)]);
});
// drive chains (pitch 0.07)
export const DRIVE_P = 0.07;
export const drivePlateGeometry = lazy(() => plateGeo(DRIVE_P, 0.0135, 0.0095, 0.0045, 0.004));
export const driveRollerGeometry = lazy(() => {
  const g = new THREE.CylinderGeometry(0.0105, 0.0105, 0.02, 12);
  g.rotateX(Math.PI / 2);
  return g;
});

// ---------- motor ----------
/** Everything in the motor frame: axis along +x, 0.6 long (x -0.3..0.3), radius 0.2. */
export const motorFrameGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  const cyl = (r: number, len: number, x: number, seg = 40) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateZ(Math.PI / 2);
    return at(g, x);
  };
  parts.push(cyl(0.188, 0.47, 0));
  for (let i = 0; i < 36; i++) {
    const t = (i * 2 * Math.PI) / 36;
    const f = box(0.45, 0.046, 0.011, 0, 0.2, 0);
    f.rotateX(t);
    parts.push(f);
  }
  return mergeAny(parts);
});
export const motorEndsGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  const cyl = (r: number, len: number, x: number) => {
    const g = new THREE.CylinderGeometry(r, r, len, 40);
    g.rotateZ(Math.PI / 2);
    return at(g, x);
  };
  parts.push(cyl(0.205, 0.05, 0.255)); // drive-end flange
  parts.push(cyl(0.17, 0.04, 0.29));
  parts.push(cyl(0.2, 0.04, -0.255)); // non-drive-end bell
  const dome = new THREE.SphereGeometry(0.19, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.rotateZ(Math.PI / 2); // apex toward -x
  dome.scale(0.45, 1, 1); // flattened into a fan cowl
  at(dome, -0.275);
  parts.push(dome);
  parts.push(box(0.3, 0.025, 0.4, 0, -0.205, 0)); // feet rail
  parts.push(box(0.16, 0.09, 0.14, -0.02, 0.272, 0)); // terminal box
  const gland = new THREE.CylinderGeometry(0.017, 0.017, 0.05, 12);
  gland.rotateX(Math.PI / 2);
  parts.push(at(gland, -0.02, 0.272, 0.095));
  const eye = new THREE.TorusGeometry(0.025, 0.007, 8, 18);
  parts.push(at(eye, 0.14, 0.245, 0));
  return mergeAny(parts);
});
export const motorBoltsGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const t = (i * 2 * Math.PI) / 8 + Math.PI / 8;
    parts.push(bolt([0.28, Math.cos(t) * 0.193, Math.sin(t) * 0.193], [1, 0, 0], 0.009, 0.01));
  }
  for (const [y, z] of [[0.317, 0.052], [0.317, -0.052]] as [number, number][]) parts.push(bolt([-0.02 + 0.055, y, z], [0, 1, 0], 0.009, 0.007), bolt([-0.02 - 0.055, y, z], [0, 1, 0], 0.009, 0.007));
  for (const z of [-0.17, 0.17]) for (const x of [-0.1, 0.1]) parts.push(bolt([x, -0.1925, z], [0, 1, 0], 0.011, 0.008));
  const shaft = new THREE.CylinderGeometry(0.032, 0.032, 0.12, 20);
  shaft.rotateZ(Math.PI / 2);
  parts.push(at(shaft, 0.35));
  const key = box(0.06, 0.01, 0.01, 0.35, 0.034, 0);
  parts.push(key);
  return mergeAny(parts);
});

// ---------- gearbox ----------
export const gearboxHousingGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [new RoundedBoxGeometry(0.46, 0.5, 0.5, 3, 0.022) as THREE.BufferGeometry];
  parts.push(new RoundedBoxGeometry(0.49, 0.026, 0.53, 2, 0.01) as THREE.BufferGeometry); // parting-line flange
  parts.push(new RoundedBoxGeometry(0.3, 0.03, 0.3, 2, 0.008).translate(0, 0.265, 0)); // inspection cover
  const cap = (r: number, len: number, x: number, y: number, z: number, axis: "x" | "y" | "z") => {
    const g = new THREE.CylinderGeometry(r, r, len, 28);
    if (axis === "x") g.rotateZ(Math.PI / 2);
    else if (axis === "z") g.rotateX(Math.PI / 2);
    return at(g, x, y, z);
  };
  parts.push(cap(0.105, 0.04, 0, 0, 0.27, "z"), cap(0.105, 0.04, 0, 0, -0.27, "z"), cap(0.1, 0.04, -0.24, 0, 0, "x"));
  parts.push(cap(0.025, 0.05, 0.1, 0.3, 0.05, "y")); // breather
  parts.push(cap(0.032, 0.02, 0.24, -0.1, 0, "x")); // oil sight boss
  parts.push(cap(0.018, 0.04, 0.0, -0.265, 0.12, "y")); // drain plug
  return mergeAny(parts);
});
export const gearboxBoltsGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const t = (i * 2 * Math.PI) / 6;
      parts.push(bolt([Math.cos(t) * 0.078, Math.sin(t) * 0.078, sd * 0.29], [0, 0, sd], 0.01, 0.01));
    }
  }
  for (let i = 0; i < 6; i++) {
    const t = (i * 2 * Math.PI) / 6;
    parts.push(bolt([-0.26, Math.cos(t) * 0.075, Math.sin(t) * 0.075], [-1, 0, 0], 0.01, 0.01));
  }
  for (const x of [-0.13, 0, 0.13]) for (const sd of [-1, 1]) parts.push(bolt([x, 0.014, sd * 0.255], [0, 1, 0], 0.011, 0.009));
  for (const [x, z] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]] as [number, number][]) parts.push(bolt([x, 0.28, z], [0, 1, 0], 0.011, 0.01));
  return mergeAny(parts);
});

// ---------- brake ----------
export const brakeDiscGeometry = lazy(() => {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.17, 0, Math.PI * 2, false);
  const c = new THREE.Path();
  c.absarc(0, 0, 0.03, 0, Math.PI * 2, true);
  s.holes.push(c);
  for (let i = 0; i < 14; i++) {
    const a = (i * 2 * Math.PI) / 14;
    const h = new THREE.Path();
    h.absarc(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.0135, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -0.015);
  g.rotateY(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.06, 0.06, 0.06, 24);
  hub.rotateZ(Math.PI / 2);
  return mergeAny([g, hub]);
});
export const brakeHousingGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [
    new RoundedBoxGeometry(0.1, 0.045, 0.15, 2, 0.01).translate(0, 0.205, 0),
    new RoundedBoxGeometry(0.03, 0.1, 0.15, 2, 0.008).translate(-0.04, 0.155, 0),
    new RoundedBoxGeometry(0.03, 0.1, 0.15, 2, 0.008).translate(0.04, 0.155, 0),
  ];
  const spring = new THREE.CylinderGeometry(0.038, 0.038, 0.1, 22);
  parts.push(at(spring, 0, 0.29, 0));
  const cap = new THREE.CylinderGeometry(0.044, 0.044, 0.018, 22);
  parts.push(at(cap, 0, 0.35, 0));
  return mergeAny(parts);
});
export const brakeBoltsGeometry = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.03, 0.03]) for (const z of [-0.05, 0.05]) parts.push(bolt([x, 0.2275, z], [0, 1, 0], 0.0095, 0.008));
  for (const z of [-0.05, 0.05]) {
    parts.push(bolt([0.055, 0.17, z], [1, 0, 0], 0.009, 0.008), bolt([-0.055, 0.17, z], [-1, 0, 0], 0.009, 0.008));
  }
  parts.push(bolt([0, 0.359, 0], [0, 1, 0], 0.016, 0.014));
  return mergeAny(parts);
});

// ---------- closed belt loop around two sprockets (for the drive chains) ----------
export type BeltLoop = { length: number; sample: (s: number) => { x: number; y: number } };
export const beltLoop = (c1: { x: number; y: number }, r1: number, c2: { x: number; y: number }, r2: number): BeltLoop => {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const L = Math.hypot(dx, dy);
  const ux = dx / L;
  const uy = dy / L;
  const sl = (r2 - r1) / L;
  const cl = Math.sqrt(1 - sl * sl);
  const nrm = (sg: number) => ({ x: -sl * ux - sg * cl * uy, y: -sl * uy + sg * cl * ux });
  const nP = nrm(1);
  const nM = nrm(-1);
  const aP = Math.atan2(nP.y, nP.x);
  const aM = Math.atan2(nM.y, nM.x);
  const mod = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const sweep2 = mod(aP - aM); // clockwise at c2: aP -> aM
  const sweep1 = mod(aM - aP); // clockwise at c1: aM -> aP
  const strand = Math.sqrt(L * L - (r1 - r2) * (r1 - r2));
  const l1 = strand;
  const l2 = r2 * sweep2;
  const l3 = strand;
  const l4 = r1 * sweep1;
  const length = l1 + l2 + l3 + l4;
  const sample = (s0: number) => {
    let s = ((s0 % length) + length) % length;
    if (s < l1) {
      const f = s / l1;
      return { x: c1.x + r1 * nP.x + (c2.x + r2 * nP.x - c1.x - r1 * nP.x) * f, y: c1.y + r1 * nP.y + (c2.y + r2 * nP.y - c1.y - r1 * nP.y) * f };
    }
    s -= l1;
    if (s < l2) {
      const a = aP - s / r2;
      return { x: c2.x + r2 * Math.cos(a), y: c2.y + r2 * Math.sin(a) };
    }
    s -= l2;
    if (s < l3) {
      const f = s / l3;
      return { x: c2.x + r2 * nM.x + (c1.x + r1 * nM.x - c2.x - r2 * nM.x) * f, y: c2.y + r2 * nM.y + (c1.y + r1 * nM.y - c2.y - r2 * nM.y) * f };
    }
    s -= l3;
    const a = aM - s / r1;
    return { x: c1.x + r1 * Math.cos(a), y: c1.y + r1 * Math.sin(a) };
  };
  return { length, sample };
};

// ---------- spiral step cleats (concentric ridges) ----------
export const sectorRidges = (ri: number, ro: number, a0: number, a1: number, topY: number) => {
  const parts: THREE.BufferGeometry[] = [];
  const n = Math.floor((ro - ri - 0.06) / CLEAT_PITCH);
  for (let k = 0; k <= n; k++) {
    const r = ri + 0.03 + k * CLEAT_PITCH + CLEAT_PITCH / 2;
    const s = new THREE.Shape();
    const seg = 10;
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      const p: [number, number] = [(r + 0.0075) * Math.cos(a), (r + 0.0075) * Math.sin(a)];
      if (i === 0) s.moveTo(...p);
      else s.lineTo(...p);
    }
    for (let i = seg; i >= 0; i--) {
      const a = a0 + ((a1 - a0) * i) / seg;
      s.lineTo((r - 0.0075) * Math.cos(a), (r - 0.0075) * Math.sin(a));
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: CLEAT_H, bevelEnabled: false });
    g.rotateX(Math.PI / 2);
    g.translate(0, topY + CLEAT_H, 0);
    parts.push(g);
  }
  return mergeAny(parts);
};
