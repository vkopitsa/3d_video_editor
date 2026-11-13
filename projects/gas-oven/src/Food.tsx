import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { COUNTER_Y, RACK_HIGH_Y, RACK_LOW_Y, TABLE_Y, browning, hash, keyed, keyed3, mat, pieBaking, stoveFlame } from "./anim";

const lerpColor = (a: string, b: string, t: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

const panMat = mat("#8d9298", 0.35, 0.7);
const steamMat = new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, roughness: 1, depthWrite: false });
const potMat = mat("#7a1f1f", 0.4, 0.4);
const lidMat = mat("#a8adb2", 0.35, 0.7);
const cranberry = mat("#a0142b", 0.35);



/* ---------- realistic turkey geometry (all deterministic, built once at module level) ---------- */
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise3 = (x: number, y: number, z: number, seed: number) =>
  Math.sin(x * 7.3 + seed) * Math.sin(y * 6.1 + seed * 1.7) * Math.sin(z * 5.7 + seed * 2.3) * 0.55 +
  Math.sin((x + z) * 13.1 + y * 9.7 + seed * 0.7) * 0.3 + Math.sin(x * 23.0 - z * 19.0 + y * 17.0 + seed) * 0.15;

/** Write per-vertex shade (caramelisation / ambient occlusion) as warm-tinted vertex colours. */
const setShade = (g: THREE.BufferGeometry, shade: (i: number) => number) => {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = Math.min(1, Math.max(0.3, shade(i)));
    col[i * 3] = s; col[i * 3 + 1] = Math.pow(s, 1.18); col[i * 3 + 2] = Math.pow(s, 1.45);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
};

/** Body: broad breast dome, flat underside, tapering neck end (-x) and cavity end (+x). */
const bodyGeo = (() => {
  const g = new THREE.SphereGeometry(1, 72, 52);
  const p = g.attributes.position;
  const dirs: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    dirs.push(x, y, z);
    const lump = 1 + noise3(x, y, z, 3) * 0.018;
    let yy = y > 0 ? y * 0.15 * (1 + 0.14 * (1 - x * x)) : y * 0.15 * 0.55;
    yy *= 1 - 0.035 * Math.exp(-(z * 6) * (z * 6)) * Math.max(0, y); // faint breastbone crease
    const zz = z * 0.165 * (1 - 0.2 * smooth(0.35, 1, -x) - 0.08 * smooth(0.5, 1, x)) * (1 + 0.06 * Math.max(0, y));
    const xx = x * 0.24 + Math.max(0, y) * 0.015;
    p.setXYZ(i, xx * lump, yy * lump, zz * lump);
  }
  g.computeVertexNormals();
  setShade(g, (i) => {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
    const top = smooth(-0.55, 0.75, y);
    const edge = smooth(0.55, 1, Math.abs(z)) * 0.18 + smooth(0.6, 1, Math.abs(x)) * 0.15;
    return 0.5 + 0.5 * top - edge + noise3(x * 2.3, y * 2.3, z * 2.3, 11) * 0.06;
  });
  return g;
})();

/** Ellipsoid with lumpy surface and flattened underside, shaded darker below. */
const organic = (rx: number, ry: number, rz: number, seed: number, flatten = 0.75) => {
  const g = new THREE.SphereGeometry(1, 36, 26);
  const p = g.attributes.position;
  const ys: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    ys.push(y);
    const k = 1 + noise3(x, y, z, seed) * 0.03;
    p.setXYZ(i, x * rx * k, (y < 0 ? y * flatten : y) * ry * k, z * rz * k);
  }
  g.computeVertexNormals();
  setShade(g, (i) => 0.55 + 0.45 * smooth(-0.8, 0.6, ys[i]));
  return g;
};
const thighGeo = organic(0.125, 0.085, 0.085, 5);
const wingGeo = organic(0.095, 0.045, 0.036, 8);
const wingTipGeo = organic(0.05, 0.03, 0.03, 9);
const neckGeo = organic(0.05, 0.06, 0.08, 12);
const tailGeo = organic(0.035, 0.03, 0.04, 14);

/** Drumstick: teardrop lathe along +y (length 0.25), darker crisp knuckle at the tip. */
const DRUM_LEN = 0.25;
const drumGeo = (() => {
  const prof: [number, number][] = [[0, 0], [0.04, 0.004], [0.056, 0.03], [0.06, 0.065], [0.055, 0.105], [0.04, 0.15], [0.024, 0.19], [0.018, 0.212], [0.02, 0.225], [0.027, 0.236], [0.02, 0.247], [0, 0.25]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + noise3(x * 20, y * 20, z * 20, 4) * 0.035;
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  setShade(g, (i) => { const t = p.getY(i) / DRUM_LEN; return 1 - 0.5 * smooth(0.72, 0.95, t) - 0.2 * smooth(0.6, -0.6, p.getX(i) / 0.06); });
  return g;
})();

/** Drumstick placement: from the thigh joint to the crossed, tied tips at the cavity end. */
const drumPose = (s: number) => {
  const from = new THREE.Vector3(0.08, 0.115, s * 0.115);
  const to = new THREE.Vector3(0.315, 0.165, -s * 0.012);
  const dir = to.clone().sub(from).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const scale = to.distanceTo(from) / DRUM_LEN * 1.06;
  return { pos: from.toArray() as [number, number, number], quat: q, scale };
};
const drumPoses = [drumPose(-1), drumPose(1)];

/** Tileable skin micro-texture (pores, wrinkles, caramelised spots): hash noise, no Math.random. */
const skinTex = (() => {
  const N = 256;
  const bump = new Uint8Array(N * N * 4);
  const tint = new Uint8Array(N * N * 4);
  const TAU = Math.PI * 2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / N) * TAU, v = (j / N) * TAU;
    const wrinkle = Math.sin(u * 6 + Math.sin(v * 3) * 2) * Math.sin(v * 9 + Math.sin(u * 4) * 1.5) * 0.6 + Math.sin(u * 17 + v * 5) * Math.sin(v * 15 - u * 3) * 0.4;
    const pores = hash(i * 7.13 + j * 131.7) > 0.975 ? -1 : 0;
    const mottle = Math.sin(u * 5 + v * 3) * Math.sin(v * 7 - u * 2) * 0.6 + Math.sin(u * 13 + v * 11) * 0.4;
    const b = 0.5 + wrinkle * 0.15 + pores * 0.12 + mottle * 0.12;
    const k = (j * N + i) * 4;
    bump[k] = bump[k + 1] = bump[k + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255); bump[k + 3] = 255;
    const d = Math.max(0, mottle) * 0.22 + (pores ? 0.03 : 0);
    tint[k] = Math.round((1 - d * 0.8) * 255); tint[k + 1] = Math.round((1 - d * 1.05) * 255); tint[k + 2] = Math.round((1 - d * 1.35) * 255); tint[k + 3] = 255;
  }
  const mk = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { bump: mk(bump, false), tint: mk(tint, true) };
})();

const appleMat = mat("#8fb83a", 0.35);
const leafMat = new THREE.MeshStandardMaterial({ color: "#3f6b2a", roughness: 0.6, side: THREE.DoubleSide });
const apples: [number, number, number][] = [[-0.3, 0.12, 0.04], [-0.22, 0.2, 0.038], [-0.05, 0.22, 0.04], [0.12, 0.21, 0.038], [0.28, 0.14, 0.04], [0.3, -0.12, 0.038], [0.12, -0.21, 0.04], [-0.08, -0.22, 0.038], [-0.25, -0.18, 0.04], [-0.32, -0.02, 0.036]];
const leaves: [number, number, number][] = [[-0.27, 0.2, 0.5], [0.0, 0.17, 2.2], [0.2, 0.19, 1.0], [0.26, -0.2, 2.9], [-0.15, -0.2, 1.7], [-0.3, -0.12, 0.2]];
const twine = mat("#d9c9a0", 0.9);
const juice = new THREE.MeshStandardMaterial({ color: "#7a4a1a", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 });

/** Rising steam puffs; every puff is a function of the frame (looping, fixed hash offsets). */
export const Steam: React.FC<{ frame: number; amount: number; n?: number; radius?: number; height?: number; seed?: number }> = ({ frame, amount, n = 8, radius = 0.06, height = 0.35, seed = 0 }) => {
  if (amount <= 0.02) return null;
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const life = (frame * 0.006 + hash(i + seed * 13)) % 1;
        const s = (0.02 + life * 0.05) * amount;
        const sway = Math.sin(frame * 0.03 + i * 2.1) * 0.02 * life;
        return (
          <mesh key={i} material={steamMat} scale={[s / 0.02, s / 0.02, s / 0.02]}
            position={[(hash(i + 3 + seed) - 0.5) * radius * 2 + sway, life * height, (hash(i + 7 + seed) - 0.5) * radius * 2]}>
            <sphereGeometry args={[0.02, 8, 8]} />
          </mesh>
        );
      })}
    </group>
  );
};


/** Cooking-science explainer window (232-243 s): how strongly the visible chemistry effects play, 0..1. */
export const SCI_A = 6960, SCI_B = 7290;
const sciLevel = (f: number) => keyed(f, [[SCI_A - 30, 0], [SCI_A + 30, 1], [SCI_B - 30, 1], [SCI_B, 0]]);
const aromaMat = mat("#ffb347", 0.5, 0, "#ff9a2e", 1.4);
const bubbleMat = mat("#f2c27a", 0.25);
const dripMat = mat("#a8651f", 0.15, 0.1);

/** Turkey: water leaves as steam, fat melts and drips into the pan (ripples), roasted aroma rises, juices sizzle. All loops are pure in the frame. */
const TurkeyScience: React.FC<{ frame: number }> = ({ frame }) => {
  const k = sciLevel(frame);
  if (k <= 0.02) return null;
  return (
    <group>
      <group position={[0, 0.2, 0]}><Steam frame={frame} amount={0.9 * k} n={9} radius={0.16} height={0.3} seed={11} /></group>
      {Array.from({ length: 6 }, (_, i) => {
        const x = -0.2 + hash(i + 41) * 0.4, z = (hash(i + 57) - 0.5) * 0.36;
        const t = (frame * 0.017 + hash(i + 71)) % 1;
        const fall = Math.min(1, t / 0.6);
        const ring = Math.max(0, (t - 0.6) / 0.4);
        return (
          <group key={i} position={[x, 0, z]}>
            {t < 0.6 && <mesh material={dripMat} position={[0, 0.1 - fall * fall * 0.055, 0]} scale={[1, 1.5, 1]}><sphereGeometry args={[0.007 * k, 8, 8]} /></mesh>}
            {ring > 0 && <mesh material={dripMat} position={[0, 0.0445, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[(0.3 + ring * 1.6) * k, (0.3 + ring * 1.6) * k, 1]}><ringGeometry args={[0.012, 0.016, 16]} /></mesh>}
          </group>
        );
      })}
      {Array.from({ length: 8 }, (_, i) => {
        const life = (frame * 0.008 + hash(i + 91)) % 1;
        return (
          <mesh key={i} material={aromaMat} position={[(hash(i + 5) - 0.5) * 0.5 + life * 0.05, 0.25 + life * 0.35, 0.1 - life * 0.4]} scale={Math.sin(life * Math.PI) * k}>
            <sphereGeometry args={[0.011, 8, 8]} />
          </mesh>
        );
      })}
      {Array.from({ length: 10 }, (_, i) => {
        const a = hash(i + 13) * Math.PI * 2, r = 0.08 + hash(i + 29) * 0.2;
        const pulse = Math.max(0, Math.sin(frame * 0.35 + i * 2.3));
        return <mesh key={i} material={bubbleMat} position={[Math.cos(a) * r, 0.044, Math.sin(a) * r * 0.8]} scale={pulse * k}><sphereGeometry args={[0.008, 8, 6]} /></mesh>;
      })}
    </group>
  );
};

/** Pie: the filling bubbles as water boils off while starch thickens and egg sets; a little steam and spice aroma. */
const PieScience: React.FC<{ frame: number; k0: number }> = ({ frame, k0 }) => {
  const k = sciLevel(frame);
  if (k <= 0.02) return null;
  return (
    <group>
      {Array.from({ length: 7 }, (_, i) => {
        const a = hash(i + 3 + k0 * 17) * Math.PI * 2, r = 0.01 + hash(i + 19 + k0 * 5) * 0.06;
        const pulse = Math.max(0, Math.sin(frame * 0.22 + i * 1.9 + k0 * 3));
        return <mesh key={i} material={bubbleMat} position={[Math.cos(a) * r, 0.038, Math.sin(a) * r]} scale={[pulse * k, pulse * 0.6 * k, pulse * k]}><sphereGeometry args={[0.009, 8, 6]} /></mesh>;
      })}
      <group position={[0, 0.04, 0]}><Steam frame={frame} amount={0.55 * k} n={5} radius={0.05} height={0.16} seed={21 + k0} /></group>
    </group>
  );
};

const carryCore = new THREE.MeshStandardMaterial({ color: "#ff9a3c", emissive: "#ff6a00", emissiveIntensity: 1.6, transparent: true, opacity: 0.4, depthWrite: false });
const carryArrow = new THREE.MeshStandardMaterial({ color: "#fff0a0", emissive: "#ffd24a", emissiveIntensity: 3 });

/** Turkey path: counter -> lifted -> in front of the oven -> onto the lower rack -> out -> onto the table. */
export const turkeyPos = (frame: number) =>
  keyed3(frame, [
    [0, [-1.45, COUNTER_Y, 0.2]], [4300, [-1.45, COUNTER_Y, 0.2]],
    [4390, [-1.45, 0.72, 0.35]], [4490, [-0.45, -0.05, 1.0]], [4570, [0, RACK_LOW_Y + 0.012, 0.9]], [4720, [0, RACK_LOW_Y + 0.012, 0.0]],
    [7300, [0, RACK_LOW_Y + 0.012, 0.0]], [7420, [0, RACK_LOW_Y + 0.012, 0.95]], [7470, [0.15, 0.5, 1.0]], [7560, [1.2, 0.55, 0.85]],
    [7620, [2.05, TABLE_Y + 0.1, 0.45]], [7680, [2.05, TABLE_Y + 0.012, 0.4]],
  ]);

/** Pie path for slot k (0 or 1). */
export const piePos = (frame: number, k: number) => {
  const x = k === 0 ? -0.14 : 0.14;
  const start: [number, number, number] = [-0.9 - k * 0.3, COUNTER_Y + 0.03, 0.15];
  const rack: [number, number, number] = [x, RACK_HIGH_Y + 0.03, 0.0];
  const tbl: [number, number, number] = [1.45 + k * 0.5, TABLE_Y + 0.03, 0.75 - k * 0.1];
  return keyed3(frame, [
    [0, start], [5790, start],
    [5840, [start[0], 0.7, 0.4]], [5900, [x, 0.1, 0.9]], [5960, [x, RACK_HIGH_Y + 0.03, 0.8]], [6030, rack],
    [7300, rack], [7400, [x, RACK_HIGH_Y + 0.03, 0.95]], [7470, [0.35, 0.5, 1.1]], [7550, [tbl[0] - 0.2, 0.52, tbl[2]]], [7620, [tbl[0], tbl[1] + 0.12, tbl[2]]], [7690, tbl],
  ]);
};


/** Herringbone cotton with diagonal quilting stitches (grey-violet, like a store-bought mitt). Pure function of pixel position. */
const gloveTex = (() => {
  const N = 128;
  const d = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const zig = Math.abs((j % 16) - 8);
    const dark = (i + zig) % 8 < 4;
    const stitch = (i + j) % 64 < 2;
    const base = dark ? [58, 48, 62] : [206, 200, 214];
    const k = (j * N + i) * 4;
    const f = stitch ? 0.45 : 1;
    d[k] = base[0] * f; d[k + 1] = base[1] * f; d[k + 2] = base[2] * f; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 3);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
})();
const gloveFabric = new THREE.MeshStandardMaterial({ map: gloveTex, roughness: 0.95 });
const gloveBinding = mat("#4a3e50", 0.9);

/** 0 = gripping the pan handles, 1 = withdrawn. Two trips: carrying the pan in, and carrying it out to the table. */
const gloveAway = (frame: number) =>
  keyed(frame, [[0, 1], [4280, 1], [4340, 0], [4600, 0], [4670, 1], [7300, 1], [7340, 0], [7690, 0], [7750, 1], [9000, 1]]);

/** One quilted oven mitt lying over a pan handle (cuff towards the cook). Origin = the handle; `s` is -1 (left) or 1 (right). */
const Glove: React.FC<{ s: number; away: number }> = ({ s, away }) => (
  <group position={[s * (0.04 + away * 0.25), 0.03 + away * 0.22, away * 0.5]} rotation={[-0.4, s * -0.12, 0]}>
    {/* long rounded mitten, a little flat like a padded pillow */}
    <group position={[0, 0.03, 0.1]} scale={[1, 0.55, 1]}>
      <mesh material={gloveFabric} rotation={[Math.PI / 2, 0, 0]}><capsuleGeometry args={[0.05, 0.3, 8, 18]} /></mesh>
      {/* bound edge around the open cuff */}
      <mesh material={gloveBinding} position={[0, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.052, 0.052, 0.014, 18]} /></mesh>
    </group>
    {/* separate thumb on the inner side, wrapping the handle */}
    <mesh material={gloveFabric} position={[-s * 0.055, 0.012, 0.0]} rotation={[Math.PI / 2 - 0.35, 0, s * 0.35]} scale={[1, 1, 0.7]}><capsuleGeometry args={[0.027, 0.06, 6, 12]} /></mesh>
    {/* hanging loop at the cuff */}
    <mesh material={gloveBinding} position={[s * 0.05, 0.03, 0.4]} rotation={[0, 0, s * 0.3]}><torusGeometry args={[0.014, 0.004, 6, 12]} /></mesh>
  </group>
);

/** Turkey on a roasting pan. Origin = bottom of the pan. Colour follows `browning`. */
export const Turkey: React.FC<{ frame: number }> = ({ frame }) => {
  const b = browning(frame);
  // raw pink-cream skin -> deep golden mahogany (vertex shading darkens edges and underside)
  const skin = lerpColor(lerpColor("#efd2bd", "#d99a5e", Math.min(1, b * 1.8)), "#a85a22", Math.max(0, b * 1.8 - 0.8));
  const knuckle = lerpColor("#e6c2a6", "#5e260b", b);
  const skinMat = React.useMemo(() => new THREE.MeshPhysicalMaterial({ vertexColors: true, map: skinTex.tint, bumpMap: skinTex.bump, sheen: 0.4, sheenRoughness: 0.5, clearcoatRoughness: 0.22 }), []);
  React.useEffect(() => () => skinMat.dispose(), [skinMat]);
  // pure function of the frame: every property is set from `b` on every render
  skinMat.color.set(skin);
  skinMat.roughness = 0.58 - 0.3 * b;
  skinMat.clearcoat = 0.15 + 0.85 * b;
  skinMat.bumpScale = 0.35 + 1.1 * b;
  skinMat.sheenColor.set(lerpColor("#ffe7d6", "#ffb060", b));
  const pos = turkeyPos(frame);
  const onTable = frame > 7650;
  const cw = keyed(frame, [[7700, 0], [7730, 1], [7840, 1], [7880, 0]]);
  const cp = keyed(frame, [[7700, 0], [7840, 1]]);
  return (
    <group position={pos} scale={0.65}>
      <Part id="roasting-pan">
        <mesh material={panMat} position={[0, 0.02, 0]}><boxGeometry args={[0.7, 0.04, 0.5]} /></mesh>
        {[[0, 0.25], [0, -0.25]].map(([x, z], k) => <mesh key={k} material={panMat} position={[x, 0.045, z]}><boxGeometry args={[0.72, 0.03, 0.02]} /></mesh>)}
        {[-0.35, 0.35].map((x) => <mesh key={x} material={panMat} position={[x, 0.045, 0]}><boxGeometry args={[0.02, 0.03, 0.5]} /></mesh>)}
        {apples.map(([x, z, r], i) => (
          <mesh key={i} material={appleMat} position={[x, 0.045 + r * 0.4, z]} scale={[1, 0.92, 1]}><sphereGeometry args={[r, 14, 10]} /></mesh>
        ))}
        {leaves.map(([x, z, a], i) => (
          <mesh key={i} material={leafMat} position={[x, 0.04, z]} rotation={[-Math.PI / 2, 0, a]} scale={[1.8, 1, 1]}><circleGeometry args={[0.025, 8]} /></mesh>
        ))}
      </Part>
      <Part id="oven-gloves">
        {gloveAway(frame) < 0.98 && [-1, 1].map((sd) => <group key={sd} position={[sd * 0.37, 0.045, 0]}><Glove s={sd} away={gloveAway(frame)} /></group>)}
      </Part>
      <Part id="turkey">
        {/* body: one broad breast dome with a flat underside */}
        <mesh geometry={bodyGeo} material={skinMat} position={[0, 0.125, 0]} />
        {/* neck skin flap and the tail ("parson's nose") */}
        <mesh geometry={neckGeo} material={skinMat} position={[-0.215, 0.105, 0]} rotation={[0, 0, 0.35]} />
        <mesh geometry={tailGeo} material={skinMat} position={[0.235, 0.1, 0]} rotation={[0, 0, -0.3]} />
        {/* wings tucked along the front sides, tips folded under */}
        {[-1, 1].map((s) => (
          <group key={s} position={[-0.09, 0.115, s * 0.152]} rotation={[s * -0.35, s * 0.12, -0.12]}>
            <mesh geometry={wingGeo} material={skinMat} />
            <mesh geometry={wingTipGeo} material={skinMat} position={[-0.085, -0.02, s * -0.012]} rotation={[0, s * 0.5, 0.25]} />
          </group>
        ))}
        {/* plump thighs merging into the body */}
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={thighGeo} material={skinMat} position={[0.075, 0.115, s * 0.118]} rotation={[s * -0.25, s * 0.35, -0.12]} />
        ))}
        {/* drumsticks crossed over the cavity, crisp knuckles tied with twine */}
        {drumPoses.map(({ pos: p, quat, scale }, k) => (
          <group key={k} position={p} quaternion={quat} scale={scale}>
            <mesh geometry={drumGeo} material={skinMat} />
            <mesh position={[0, DRUM_LEN * 0.94, 0]} scale={[1, 0.8, 1]}><sphereGeometry args={[0.024, 14, 10]} /><meshPhysicalMaterial color={knuckle} roughness={0.45} clearcoat={0.6 * b} /></mesh>
          </group>
        ))}
        <group position={[0.305, 0.163, 0]} rotation={[0, 0, 0.2]}>
          {[-0.008, 0.006].map((x) => (
            <mesh key={x} material={twine} position={[x, 0, 0]} rotation={[0, Math.PI / 2, 0]} scale={[1, 0.75, 1]}><torusGeometry args={[0.03, 0.0035, 6, 28]} /></mesh>
          ))}
          {[-1, 1].map((s) => (
            <mesh key={s} material={twine} position={[0.03, 0.02, s * 0.012]} rotation={[s * 0.4, 0, -0.9]}><cylinderGeometry args={[0.0028, 0.0028, 0.05, 5]} /></mesh>
          ))}
        </group>
        <TurkeyScience frame={frame} />
        {/* carryover cooking (about 257-262 s): the hot surface keeps pushing heat inward, so the glowing core grows after the oven is off */}
        {cw > 0.02 && (
          <group position={[0, 0.14, 0]}>
            <mesh material={carryCore} scale={[cw * (0.5 + 0.9 * cp), cw * (0.5 + 0.9 * cp), cw * (0.5 + 0.9 * cp)]}><sphereGeometry args={[0.1, 20, 14]} /></mesh>
            {Array.from({ length: 8 }, (_, k) => {
              const a = (k / 8) * Math.PI * 2, u = (frame * 0.015 + k / 8) % 1, r = 0.26 * (1 - u) + 0.05;
              return <mesh key={k} material={carryArrow} position={[Math.cos(a) * r, 0.04 + 0.05 * Math.sin(k * 2.1), Math.sin(a) * r * 0.7]} scale={[cw, cw, cw]}><sphereGeometry args={[0.014, 8, 8]} /></mesh>;
            })}
          </group>
        )}
        {/* pan juices pooling around the bird */}
        <mesh material={juice} position={[0, 0.042, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.3, 28]} /></mesh>
      </Part>
      <Part id="meat-thermometer">
        <mesh material={mat("#c9ccd0", 0.3, 0.8)} position={[0.0, 0.3, 0.0]} rotation={[0, 0, 0.3]}><cylinderGeometry args={[0.004, 0.004, 0.12, 6]} /></mesh>
        <mesh material={mat("#f3efe4", 0.4)} position={[-0.03, 0.365, 0]} rotation={[Math.PI / 2, 0, 0.3]}><cylinderGeometry args={[0.025, 0.025, 0.01, 16]} /></mesh>
      </Part>
      {onTable && <group position={[0, 0.2, 0]}><Steam frame={frame} amount={0.9} n={7} radius={0.12} height={0.35} seed={2} /></group>}
    </group>
  );
};

/** Two pumpkin pies: on the counter, baking on the upper rack, then on the table. */
export const Pies: React.FC<{ frame: number }> = ({ frame }) => {
  const bake = pieBaking(frame);
  const crust = lerpColor("#e3b877", "#a9672a", bake);
  const filling = lerpColor("#d9822b", "#b5601d", bake);
  const slots: { x: number; id: string }[] = [{ x: -0.14, id: "pie-a" }, { x: 0.14, id: "pie-b" }];
  return (
    <>
      {slots.map(({ x, id }, k) => {
        const pos = piePos(frame, k);
        return (
          <Part key={id} id={id}>
            <group position={pos}>
              <mesh material={mat("#c9ccd0", 0.35, 0.7)} position={[0, -0.005, 0]}><cylinderGeometry args={[0.1, 0.085, 0.02, 24]} /></mesh>
              <mesh position={[0, 0.015, 0]}><cylinderGeometry args={[0.1, 0.085, 0.03, 24]} /><meshStandardMaterial color={crust} roughness={0.7} /></mesh>
              <mesh position={[0, 0.032, 0]}><cylinderGeometry args={[0.083, 0.083, 0.006, 24]} /><meshStandardMaterial color={filling} roughness={0.5} /></mesh>
              <mesh material={mat("#fff5e0", 0.7)} position={[0, 0.045, 0]}><sphereGeometry args={[0.02, 10, 8]} /></mesh>
              {frame > 7690 && <Steam frame={frame} amount={0.5} n={4} radius={0.05} height={0.2} seed={5 + k} />}
              <PieScience frame={frame} k0={k} />
            </group>
          </Part>
        );
      })}
    </>
  );
};

/** Red enamel with white polka dots (staggered rows, 16 dots around). Pure function of pixel position. */
const potDotTex = (() => {
  const W = 512, H = 128, C = 32;
  const d = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const row = Math.floor(j / C);
    const cx = ((i + (row % 2) * (C / 2)) % C) - C / 2 + 0.5;
    const cy = (j % C) - C / 2 + 0.5;
    const t = Math.min(1, Math.max(0, (5.2 - Math.hypot(cx, cy)) / 1.2));
    const k = (j * W + i) * 4;
    d[k] = 200 + 50 * t; d[k + 1] = 34 + 207 * t; d[k + 2] = 28 + 204 * t; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
})();
const potDots = new THREE.MeshStandardMaterial({ map: potDotTex, roughness: 0.25, metalness: 0.1 });
const potRed = mat("#c8221c", 0.25, 0.1);
const heatMat = mat("#ff9a3a", 0.4, 0, "#ff7a1f", 1.8);
const potCream = mat("#efe6cf", 0.3);


/** Four timed steps (each 2.5 s from 180 s): 1 conduction, 2 convection, 3 simmer, 4 thickening. Heat streaks sit under the pot; a cutaway slice beside it shows the liquid. */
const sliceMat = new THREE.MeshStandardMaterial({ color: "#6b3f1a", transparent: true, opacity: 0.55, roughness: 0.4, depthWrite: false });
const starchMat = mat("#f6ecd0", 0.5);
const GravySteps: React.FC<{ frame: number; k: number }> = ({ frame, k }) => {
  const ph = (a: number, b: number) => keyed(frame, [[a - 10, 0], [a, 1], [b, 1], [b + 10, 0]]);
  const p1 = ph(5401, 5472), p2 = ph(5476, 5547), p3 = ph(5551, 5622), p4 = ph(5626, 5697);
  const thick = keyed(frame, [[5626, 0], [5697, 1]]);
  const warm = Math.max(p1, p2, p3, p4);
  return (
    <group>
      {/* 1 conduction: heat streaks rise from the flame into the pot base */}
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2, t = (frame * 0.02 + hash(i + 61)) % 1;
        return <mesh key={i} material={heatMat} position={[Math.cos(a) * 0.055, -0.07 + t * 0.07, Math.sin(a) * 0.055]} scale={[1, Math.sin(t * Math.PI) * Math.max(warm, p1), 1]}><boxGeometry args={[0.004, 0.03, 0.004]} /></mesh>;
      })}
      {/* cutaway slice of the gravy, beside the pot */}
      <group position={[0.17, 0.07, 0.02]} scale={k}>
        <mesh material={sliceMat}><boxGeometry args={[0.13, 0.12, 0.004]} /></mesh>
        <mesh material={heatMat} position={[0, -0.062, 0.003]} scale={[1, Math.max(p1, 0.15), 1]}><boxGeometry args={[0.13, 0.004, 0.004]} /></mesh>
        {/* 2 convection: beads rise in the middle (warm) and sink at the walls (cool) */}
        {Array.from({ length: 8 }, (_, i) => {
          const th = -frame * 0.07 + (i / 8) * Math.PI * 2;
          return <mesh key={i} material={heatMat} position={[Math.cos(th) * 0.045, Math.sin(th) * 0.04, 0.006]} scale={p2}><sphereGeometry args={[0.006, 8, 8]} /></mesh>;
        })}
        {/* 3 simmer: vapor bubbles rise from the bottom and pop at the surface */}
        {Array.from({ length: 7 }, (_, i) => {
          const t = (frame * 0.018 + hash(i + 83)) % 1;
          return <mesh key={i} material={bubbleMat} position={[(hash(i + 7) - 0.5) * 0.11, -0.055 + t * 0.11, 0.008]} scale={p3 * (1 - t * 0.3)}><sphereGeometry args={[0.006, 8, 8]} /></mesh>;
        })}
        {/* 4 thickening: starch granules swell, burst and the liquid gets thicker (darker, denser) */}
        {Array.from({ length: 9 }, (_, i) => {
          const sw = 0.5 + thick * 1.6 * (0.7 + 0.3 * hash(i + 31));
          return <mesh key={i} material={starchMat} position={[(hash(i + 2) - 0.5) * 0.1, (hash(i + 9) - 0.5) * 0.09, 0.01]} scale={p4 * sw}><sphereGeometry args={[0.005, 8, 8]} /></mesh>;
        })}
      </group>
    </group>
  );
};

/** Polka-dot enamel stock pot with a rolled-rim lid, cream knob and loop handles, simmering on the back-right burner. */
export const GravyPot: React.FC<{ frame: number }> = ({ frame }) => {
  const heat = stoveFlame(frame);
  // explainer window (180-185 s): flame heat conducts into the pot, the liquid circulates and simmers, the lid hops on the vapor
  const sci = keyed(frame, [[5400, 0], [5430, 1], [5670, 1], [5700, 0]]);
  const lidLift = heat > 0.1 ? Math.sin(frame * 0.4) * (0.002 + 0.004 * sci) * heat : 0;
  return (
    <Part id="gravy-pot">
      <group position={[0.19, COUNTER_Y + 0.085, -0.15]}>
        {/* body: side carries the dots, top and bottom are plain red; rolled bead at the rim and a rounded foot */}
        <mesh material={[potDots, potRed, potRed]} position={[0, 0.065, 0]}><cylinderGeometry args={[0.08, 0.08, 0.13, 32]} /></mesh>
        <mesh material={potRed} position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.08, 0.004, 8, 32]} /></mesh>
        <mesh material={potRed} position={[0, 0.004, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.076, 0.005, 8, 32]} /></mesh>
        {/* loop handles */}
        {[-1, 1].map((sd) => (
          <mesh key={sd} material={potRed} position={[sd * 0.1, 0.105, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1.3, 1, 1]}><torusGeometry args={[0.019, 0.005, 8, 18]} /></mesh>
        ))}
        {/* lid: shallow dome with a wide rolled edge and a cream knob */}
        <mesh material={potRed} position={[0, 0.132 + lidLift, 0]} scale={[1, 0.3, 1]}><sphereGeometry args={[0.092, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <mesh material={potRed} position={[0, 0.132 + lidLift, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.088, 0.005, 8, 32]} /></mesh>
        <mesh material={potCream} position={[0, 0.162 + lidLift, 0]}><cylinderGeometry args={[0.02, 0.022, 0.006, 20]} /></mesh>
        <mesh material={potCream} position={[0, 0.17 + lidLift, 0]} scale={[1, 0.6, 1]}><sphereGeometry args={[0.019, 18, 12]} /></mesh>
        <group position={[0, 0.16, 0]}><Steam frame={frame} amount={heat * (1 + 0.5 * sci)} n={6 + Math.round(4 * sci)} radius={0.04} height={0.3} seed={9} /></group>
        {sci > 0.02 && heat > 0.1 && <GravySteps frame={frame} k={sci} />}
      </group>
    </Part>
  );
};
const black2 = mat("#1e1e1f", 0.5);

/** Cranberry sauce for the table: a ceramic bowl on a saucer, glossy berries heaped in a dome, a serving spoon and an orange-peel garnish. */
const BERRIES: [number, number, number, number][] = Array.from({ length: 46 }, (_, i) => {
  const a = hash(i + 3) * Math.PI * 2, rr = Math.sqrt(hash(i + 40)) * 0.078;
  return [Math.cos(a) * rr, 0.03 + 0.032 * (1 - (rr / 0.078) ** 2) + hash(i + 80) * 0.006, Math.sin(a) * rr, 0.012 + hash(i + 120) * 0.004];
});
const berryMat = mat("#a3122b", 0.22, 0.05);
const berryDark = mat("#7a0c1f", 0.3, 0.05);
export const CranberryBowl: React.FC = () => (
  <Part id="cranberry-bowl">
    <group position={[2.55, TABLE_Y + 0.012, 0.1]}>
      <mesh material={mat("#f6f2ea", 0.25)} position={[0, 0.004, 0]}><cylinderGeometry args={[0.15, 0.13, 0.008, 28]} /></mesh>
      <mesh material={mat("#f1eadb", 0.3)} position={[0, 0.045, 0]}><cylinderGeometry args={[0.1, 0.055, 0.07, 28, 1, true]} /></mesh>
      <mesh material={mat("#f1eadb", 0.3)} position={[0, 0.01, 0]}><cylinderGeometry args={[0.055, 0.055, 0.006, 24]} /></mesh>
      <mesh material={mat("#f6f2ea", 0.25)} position={[0, 0.08, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.1, 0.004, 8, 32]} /></mesh>
      <mesh material={berryDark} position={[0, 0.05, 0]}><cylinderGeometry args={[0.085, 0.07, 0.02, 24]} /></mesh>
      {BERRIES.map(([x, y, z, r], i) => (
        <mesh key={i} material={i % 5 === 0 ? berryDark : berryMat} position={[x, y + 0.045, z]}><sphereGeometry args={[r, 10, 8]} /></mesh>
      ))}
      {/* orange-peel curl garnish */}
      <mesh material={mat("#e58a1f", 0.5)} position={[0.02, 0.1, -0.01]} rotation={[Math.PI / 2, 0.3, 0.4]}><torusGeometry args={[0.012, 0.0025, 6, 12, Math.PI * 1.5]} /></mesh>
      {/* serving spoon resting on the rim */}
      <group position={[0.02, 0.09, 0.0]} rotation={[0, 0.5, -0.45]}>
        <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[0.09, 0, 0]}><boxGeometry args={[0.2, 0.004, 0.008]} /></mesh>
        <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[-0.02, 0, 0]} scale={[1.3, 0.35, 1]}><sphereGeometry args={[0.02, 12, 8]} /></mesh>
      </group>
    </group>
  </Part>
);
