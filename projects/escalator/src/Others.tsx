import React, { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildLoop, handrailPath, makeProfile, Profile } from "./geometry";
import { Part } from "@studio/contract";
import { M, treadTex, bandShape } from "./Main";
import { Inst, xf } from "./Inst";

const palletGeo = (() => { let g: THREE.BufferGeometry | undefined; return () => (g ??= new THREE.BoxGeometry(1, 0.06, 1.0)); })(); // length scaled per pallet; W = 1.0
const rollerGeo = (() => { let g: THREE.BufferGeometry | undefined; return () => (g ??= new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14)); })();
const spiralEdgeGeo = (() => { let g: THREE.BufferGeometry | undefined; return () => (g ??= new THREE.BoxGeometry(2 * 0.5 - 0.02, 0.01, 0.05)); })();
const spiralMarkGeo = (() => { let g: THREE.BufferGeometry | undefined; return () => (g ??= new THREE.BoxGeometry(0.096, 0.096, 0.035)); })();
const markGeo = (() => { let g: THREE.BufferGeometry | undefined; return () => (g ??= new THREE.BoxGeometry(0.035, 0.096, 0.096)); })();

const SPEED = 0.55;

const tubeOf = (v: THREE.Vector3[], r: number, closed: boolean) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(v, closed, "catmullrom", 0.1), Math.min(1200, v.length * 3), r, 8, closed);

// ============ moving walk (horizontal or inclined, pallet type) ============
export const MovingWalk: React.FC<{ prof: Profile; z: number; t: number; color?: string }> = ({ prof, z, t, color = "#c4ccd4" }) => {
  const W = 1.0;
  const W2 = W / 2;
  const r = 0.3;
  const PT = 0.09; // pallet top above chain line
  const data = useMemo(() => {
    const loop = buildLoop(prof.pts, r);
    const n = Math.round(loop.length / 0.4);
    const pitch = loop.length / n;
    const hrLoop = buildLoop(handrailPath(prof, PT + 0.9, 0.5), 0.3);
    const hrGeo = mergeGeometries(
      [-1, 1].map((sd) => tubeOf(hrLoop.pts.filter((_, i) => i % 3 === 0).map((p) => new THREE.Vector3(p.x, p.y, sd * (W2 + 0.2))), 0.045, true))
    );
    const glass = bandShape(-0.2, prof.XE + 0.2, (x) => prof.yAt(x) + PT + 0.85, (x) => prof.yAt(x) + PT + 0.06);
    const clad = bandShape(-0.9, prof.XE + 0.9, (x) => prof.yAt(x) + PT + 0.06, (x) => prof.yAt(x) - 2 * r - 0.35);
    return { loop, n, pitch, hrLoop, hrGeo, glass, clad };
  }, [prof]);
  const d = SPEED * t;
  const poses = Array.from({ length: data.n }, (_, i) => {
    const a = data.loop.sample(i * data.pitch + d);
    const b = data.loop.sample((i + 1) * data.pitch + d);
    return { a, b, ang: Math.atan2(b.y - a.y, b.x - a.x), len: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const marks: { a: { x: number; y: number }; ang: number; sd: number; red: boolean }[] = [];
  for (let k = 0; k < 24; k++) {
    const s = (k * data.hrLoop.length) / 24 + d;
    const a = data.hrLoop.sample(s);
    const b = data.hrLoop.sample(s + 0.02);
    for (const sd of [-1, 1]) marks.push({ a, ang: Math.atan2(b.y - a.y, b.x - a.x), sd, red: k % 6 === 0 });
  }
  const reds = marks.filter((m) => m.red);
  const whites = marks.filter((m) => !m.red);
  const markFill = (list: typeof marks) => (i: number, out: THREE.Matrix4) => {
    const m = list[i];
    xf(out, m.a.x, m.a.y, m.sd * (W2 + 0.2), 0, 0, m.ang);
  };
  const ends = [
    { x: 0, y: 0 },
    { x: prof.XE, y: prof.rise },
  ];
  return (
    <group position={[0, 0, z]}>
      <Part id="pallets">
        <Inst geometry={palletGeo()} count={data.n} fill={(i, out) => {
          const p = poses[i];
          const nx = -Math.sin(p.ang);
          const ny = Math.cos(p.ang);
          xf(out, (p.a.x + p.b.x) / 2 + nx * (PT - 0.03), (p.a.y + p.b.y) / 2 + ny * (PT - 0.03), 0, 0, 0, p.ang, p.len - 0.008, 1, 1);
        }}>
          <M c="#ffffff" map={treadTex()} metal={0.4} rough={0.4} />
        </Inst>
      </Part>
      <Part id="pallet-rollers">
        <Inst geometry={rollerGeo()} count={2 * data.n} fill={(j, out) => {
          const p = poses[j >> 1];
          xf(out, p.a.x, p.a.y, (j & 1 ? 1 : -1) * (W2 + 0.07), Math.PI / 2, 0, 0);
        }}>
          <M c="#1f2226" />
        </Inst>
      </Part>
      <Part id="walk-handrail">
        <mesh geometry={data.hrGeo}>
          <M c="#1d1f22" rough={0.6} />
        </mesh>
      </Part>
      <Part id="walk-handrail-markers">
        <Inst geometry={markGeo()} count={reds.length} fill={markFill(reds)}>
          <M c="#e63946" />
        </Inst>
        <Inst geometry={markGeo()} count={whites.length} fill={markFill(whites)}>
          <M c="#eeeeee" />
        </Inst>
      </Part>
      <Part id="walk-glass">
        {[-1, 1].map((sd) => (
          <mesh key={sd} geometry={data.glass} position={[0, 0, sd * (W2 + 0.2)]}>
            <meshStandardMaterial color="#9fd3ff" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        ))}
      </Part>
      <Part id="walk-cladding">
        {[-1, 1].map((sd) => (
          <mesh key={sd} geometry={data.clad} position={[0, 0, sd * (W2 + 0.3)]}>
            <M c={color} metal={0.5} rough={0.4} side={THREE.DoubleSide} opacity={0.35} />
          </mesh>
        ))}
      </Part>
      {ends.map((e, i) => (
        <group key={i}>
          <Part id="walk-sprockets">
            <group position={[e.x, e.y - r, 0]} rotation={[0, 0, -d / r]}>
              {[-1, 1].map((sd) => (
                <mesh key={sd} position={[0, 0, sd * (W2 + 0.07)]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[r - 0.05, r - 0.05, 0.035, 24]} />
                  <M c="#d9822b" />
                </mesh>
              ))}
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <boxGeometry args={[r * 1.6, 0.04, W + 0.2]} />
                <M c="#9b4f12" />
              </mesh>
            </group>
          </Part>
          <Part id="walk-landing-plates">
            <mesh position={[i === 0 ? e.x - 0.5 : e.x + 0.5, e.y + PT - 0.02, 0]}>
              <boxGeometry args={[0.86, 0.04, W + 0.6]} />
              <M c="#9aa3ab" metal={0.6} rough={0.35} />
            </mesh>
          </Part>
          <Part id="walk-comb-plates">
            <mesh position={[i === 0 ? e.x - 0.06 : e.x + 0.06, e.y + PT + 0.005, 0]}>
              <boxGeometry args={[0.1, 0.02, W]} />
              <M c="#f2c230" />
            </mesh>
          </Part>
          <Part id="walk-plinths">
            <mesh position={[i === 0 ? e.x - 1.6 : e.x + 1.6, e.y + PT - 0.25, 0]}>
              <boxGeometry args={[2.3, 0.5, 2.4]} />
              <M c={i === 0 ? "#a39e95" : "#b9b2a6"} rough={0.8} />
            </mesh>
            {e.y > 0.5 && (
              <mesh position={[e.x + 1.6, (e.y + PT - 0.5) / 2, 0]}>
                <boxGeometry args={[0.4, e.y + PT - 0.5, 0.4]} />
                <M c="#a59e92" />
              </mesh>
            )}
          </Part>
        </group>
      ))}
    </group>
  );
};

export const HORIZONTAL = makeProfile(8.0, 0, 0, 0);
export const INCLINED = makeProfile(1.5, 1.6, 1.8, 12);

// ============ spiral escalator ============
const RS = 2.6;
const SP = makeProfile(1.4, 1.0, 3.0, 30);
const SW2 = 0.5;
const SPITCH = 0.4;
const SRISER = SPITCH * Math.tan((30 * Math.PI) / 180);
const TOP = 0.15;

const sectorGeo = (ri: number, ro: number, a0: number, a1: number, depth: number) => {
  const s = new THREE.Shape();
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    if (i === 0) s.moveTo(ro * Math.cos(a), ro * Math.sin(a));
    else s.lineTo(ro * Math.cos(a), ro * Math.sin(a));
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / n;
    s.lineTo(ri * Math.cos(a), ri * Math.sin(a));
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.rotateX(Math.PI / 2); // shape plane -> XZ, extrusion goes down
  return g;
};

// vertical strip along the helix at radius r between yb(u) and yt(u)
const helixStrip = (r: number, u0: number, u1: number, yt: (u: number) => number, yb: (u: number) => number) => {
  const n = 160;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    const a = u / RS;
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    pos.push(x, yb(u), z, x, yt(u), z);
    if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};
const helixFloor = (ri: number, ro: number, u0: number, u1: number, y: (u: number) => number) => {
  const n = 160;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    const a = u / RS;
    pos.push(ri * Math.cos(a), y(u), ri * Math.sin(a), ro * Math.cos(a), y(u), ro * Math.sin(a));
    if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};

export const Spiral: React.FC<{ pos: [number, number, number]; t: number }> = ({ pos, t }) => {
  const XE = SP.XE;
  const ri = RS - SW2;
  const ro = RS + SW2;
  const g = useMemo(() => {
    const dA = SPITCH / RS;
    const step = sectorGeo(ri, ro, -dA + 0.002, 0, SRISER);
    const hrIn = ri - 0.18;
    const hrOut = ro + 0.18;
    const hr = (r: number) =>
      tubeOf(
        Array.from({ length: 121 }, (_, i) => {
          const u = -0.5 + ((XE + 1) * i) / 120;
          return new THREE.Vector3(r * Math.cos(u / RS), SP.yAt(u) + TOP + 0.9, r * Math.sin(u / RS));
        }),
        0.045,
        false
      );
    const glass = mergeGeometries([hrIn, hrOut].map((r) => helixStrip(r, -0.4, XE + 0.4, (u) => SP.yAt(u) + TOP + 0.86, (u) => SP.yAt(u) + TOP + 0.05)));
    const cladY = (u: number) => SP.yAt(u) - 0.9;
    const clad = mergeGeometries([
      helixStrip(hrIn - 0.05, -0.6, XE + 0.6, (u) => SP.yAt(u) + TOP + 0.05, cladY),
      helixStrip(hrOut + 0.05, -0.6, XE + 0.6, (u) => SP.yAt(u) + TOP + 0.05, cladY),
      helixFloor(hrIn - 0.05, hrOut + 0.05, -0.6, XE + 0.6, cladY),
    ]);
    const landLow = sectorGeo(ri - 0.5, ro + 0.8, -1.6 / RS, -0.02 / RS, 0.4);
    const landTop = sectorGeo(ri - 0.5, ro + 0.8, (XE + 0.02) / RS, (XE + 1.6) / RS, 0.4);
    return { step, hrGeo: mergeGeometries([hr(hrIn), hr(hrOut)]), glass, clad, landLow, landTop, hrIn, hrOut };
  }, []);
  const U = XE + 1.2;
  const N = Math.round(U / SPITCH);
  const sp = U / N;
  const d = SPEED * t;
  const stepPoses = Array.from({ length: N }, (_, i) => {
    const u = (((i * sp + d) % U) + U) % U - 0.6;
    const sink = Math.max(0, -u, u - XE) * 1.2;
    return { u, y: SP.yAt(u) + TOP - sink };
  });
  const base = new THREE.Matrix4();
  const stepBase = (i: number) => xf(base, 0, stepPoses[i].y, 0, 0, -stepPoses[i].u / RS, 0);
  const HL = XE + 1;
  const marks: { r: number; u: number; red: boolean }[] = [];
  for (const r of [g.hrIn, g.hrOut])
    for (let k = 0; k < 22; k++) marks.push({ r, u: (((k * HL) / 22 + d) % HL) - 0.5, red: k % 6 === 0 });
  const reds = marks.filter((m) => m.red);
  const whites = marks.filter((m) => !m.red);
  const markFill = (list: typeof marks) => (i: number, out: THREE.Matrix4) => {
    const m = list[i];
    xf(out, m.r * Math.cos(m.u / RS), SP.yAt(m.u) + TOP + 0.9, m.r * Math.sin(m.u / RS), 0, -m.u / RS, 0);
  };
  return (
    <group position={pos}>
      <Part id="spiral-steps">
        <Inst geometry={g.step} count={N} fill={(i, out) => { out.copy(stepBase(i)); }}>
          <M c="#8f99a3" metal={0.5} rough={0.45} />
        </Inst>
        <Inst geometry={spiralEdgeGeo()} count={N} fill={(i, out) => { out.multiplyMatrices(stepBase(i), xf(new THREE.Matrix4(), RS, 0.004, -0.03)); }}>
          <M c="#f2c230" />
        </Inst>
      </Part>
      <Part id="spiral-handrail">
        <mesh geometry={g.hrGeo}>
          <M c="#1d1f22" rough={0.6} />
        </mesh>
      </Part>
      <Part id="spiral-handrail-markers">
        <Inst geometry={spiralMarkGeo()} count={reds.length} fill={markFill(reds)}>
          <M c="#e63946" />
        </Inst>
        <Inst geometry={spiralMarkGeo()} count={whites.length} fill={markFill(whites)}>
          <M c="#eeeeee" />
        </Inst>
      </Part>
      <Part id="spiral-glass">
        <mesh geometry={g.glass}>
          <meshStandardMaterial color="#9fd3ff" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </Part>
      <Part id="spiral-cladding">
        <mesh geometry={g.clad}>
          <M c="#d8c9a8" metal={0.4} rough={0.4} side={THREE.DoubleSide} />
        </mesh>
      </Part>
      <Part id="spiral-landings">
        <mesh geometry={g.landLow} position={[0, TOP, 0]}>
          <M c="#a39e95" rough={0.85} />
        </mesh>
        <mesh geometry={g.landTop} position={[0, SP.rise + TOP, 0]}>
          <M c="#b9b2a6" rough={0.8} />
        </mesh>
      </Part>
      <Part id="spiral-column">
        <mesh position={[0, (SP.rise + TOP) / 2, 0]}>
          <cylinderGeometry args={[0.3, 0.3, SP.rise + TOP, 24]} />
          <M c="#cfd6dc" metal={0.5} />
        </mesh>
        {(() => {
          const a = (XE + 0.8) / RS;
          return (
            <mesh position={[RS * Math.cos(a), (SP.rise - 0.25) / 2, RS * Math.sin(a)]}>
              <cylinderGeometry args={[0.18, 0.18, SP.rise - 0.25, 16]} />
              <M c="#a59e92" />
            </mesh>
          );
        })()}
      </Part>
    </group>
  );
};
