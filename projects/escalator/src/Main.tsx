import React, { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  C, PITCH, N_STEPS, R, RISE, STEP_W, W2, XE, X0, Z, WHEEL_R, TRAILER,
  chainLoop, handrailLoop, yAt, HR, locus, XY,
} from "./geometry";
import { Part, useStudio, makePickHandler } from "@studio/contract";
import { Inst, xf, xfIn } from "./Inst";
import { distAt, hl, stopPress, followIndexAt, FPS } from "./timeline";
import { M } from "./look/materials";
import {
  treadGeometry, riserGeometry, yellowGeometry, stepBodyGeometry, tyreGeometry, hubGeometry, gearGeometry,
  linkPlateGeometry, linkRollerGeometry, linkPinGeometry, LINK_P, drivePlateGeometry, driveRollerGeometry, DRIVE_P, beltLoop,
  motorFrameGeometry, motorEndsGeometry, motorBoltsGeometry, gearboxHousingGeometry, gearboxBoltsGeometry,
  brakeDiscGeometry, brakeHousingGeometry, brakeBoltsGeometry, mergeAny, bolt, combBaseGeometry, combTeethGeometry, grooveZ, GROOVE_FROM, GROOVE_TO, CLEAT_H,
} from "./look/detail";

export { M };

// ---------- a single step ----------
export type StepHL = { tread?: number; riser?: number; wheels?: number; body?: number };
export const StepModel: React.FC<{ h?: StepHL; spin?: number }> = ({ h = {}, spin = 0 }) => {
  const body = h.body ?? 0;
  const hT = Math.max(body, h.tread ?? 0);
  const hR = Math.max(body, h.riser ?? 0);
  const hW = Math.max(body, h.wheels ?? 0);
  return (
    <group>
      <mesh geometry={stepBodyGeometry()}>
        <M k="aluminiumCast" h={body} />
      </mesh>
      <mesh geometry={treadGeometry()}>
        <M k="aluminiumCast" h={hT} />
      </mesh>
      <mesh geometry={yellowGeometry()}>
        <M k="yellowEdge" h={hT} />
      </mesh>
      <mesh geometry={riserGeometry()}>
        <M k="aluminiumCast" h={hR} />
      </mesh>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <group position={[0, 0, sd * Z.chain]} rotation={[Math.PI / 2, spin, 0]}>
            <mesh geometry={tyreGeometry()}>
              <M k="rubberMatte" h={hW} />
            </mesh>
            <mesh geometry={hubGeometry()}>
              <M k="steelMachined" h={hW} />
            </mesh>
          </group>
          <group position={[TRAILER.x, TRAILER.y, sd * Z.trailer]} rotation={[Math.PI / 2, spin, 0]}>
            <mesh geometry={tyreGeometry()}>
              <M k="rubberMatte" h={hW} />
            </mesh>
            <mesh geometry={hubGeometry()}>
              <M k="steelMachined" h={hW} />
            </mesh>
          </group>
          <mesh position={[TRAILER.x, TRAILER.y, sd * (W2 + 0.005)]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.014, 0.014, 0.06, 8]} />
            <M k="steelMachined" />
          </mesh>
        </group>
      ))}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 2 * Z.chain + 0.05, 12]} />
        <M k="steelMachined" h={hW} />
      </mesh>
    </group>
  );
};


// ---------- steps and chain links (instanced: one InstancedMesh per mesh kind) ----------
const lazy = <T,>(f: () => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};
const pinGeo = lazy(() => new THREE.CylinderGeometry(0.014, 0.014, 0.06, 8));
const axleGeo = lazy(() => new THREE.CylinderGeometry(0.018, 0.018, 2 * Z.chain + 0.05, 12));

const Steps: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const ctx = useStudio();
  const d = distAt(frame);
  const follow = hl("follow", t);
  const FOLLOW_INDEX = followIndexAt(t);
  const hide = follow > 0.001 ? FOLLOW_INDEX : -1; // the followed step is drawn highlighted, outside the instances
  const spin = -d / WHEEL_R;
  const poses = Array.from({ length: N_STEPS }, (_, i) => chainLoop.sample(i * PITCH + d));
  const base = new THREE.Matrix4();
  const pose = (i: number, out: THREE.Matrix4) => {
    const p = poses[i];
    return xf(out, p.x, p.y, 0, 0, 0, p.t);
  };
  const fillPose = (i: number, out: THREE.Matrix4) => {
    if (i === hide) return false;
    pose(i, out);
  };
  const pick = makePickHandler("steps", ctx);
  const onFollowClick = pick && ((e: any) => pick(Object.assign(Object.create(e), { instanceId: FOLLOW_INDEX })));
  const fp = poses[FOLLOW_INDEX];
  const wheel = (j: number, out: THREE.Matrix4, x: number, y: number, zz: number) => {
    const i = j >> 1;
    if (i === hide) return false;
    xfIn(out, pose(i, base), x, y, (j & 1 ? 1 : -1) * zz, Math.PI / 2, spin, 0);
  };
  return (
    <>
      <Part id="steps">
        <Inst geometry={stepBodyGeometry()} count={N_STEPS} fill={fillPose}>
          <M k="aluminiumCast" />
        </Inst>
        <Inst geometry={treadGeometry()} count={N_STEPS} fill={fillPose}>
          <M k="aluminiumCast" />
        </Inst>
        <Inst geometry={yellowGeometry()} count={N_STEPS} fill={fillPose}>
          <M k="yellowEdge" />
        </Inst>
        <Inst geometry={riserGeometry()} count={N_STEPS} fill={fillPose}>
          <M k="aluminiumCast" />
        </Inst>
        {hide >= 0 && (
          <group position={[fp.x, fp.y, 0]} rotation={[0, 0, fp.t]} onClick={onFollowClick}>
            <StepModel h={{ body: follow }} spin={spin} />
          </group>
        )}
      </Part>
      <Part id="step-wheels">
        <Inst geometry={tyreGeometry()} count={2 * N_STEPS} fill={(j, out) => wheel(j, out, 0, 0, Z.chain)}>
          <M k="rubberMatte" />
        </Inst>
        <Inst geometry={hubGeometry()} count={2 * N_STEPS} fill={(j, out) => wheel(j, out, 0, 0, Z.chain)}>
          <M k="steelMachined" />
        </Inst>
        <Inst geometry={tyreGeometry()} count={2 * N_STEPS} fill={(j, out) => wheel(j, out, TRAILER.x, TRAILER.y, Z.trailer)}>
          <M k="rubberMatte" />
        </Inst>
        <Inst geometry={hubGeometry()} count={2 * N_STEPS} fill={(j, out) => wheel(j, out, TRAILER.x, TRAILER.y, Z.trailer)}>
          <M k="steelMachined" />
        </Inst>
      </Part>
      <Part id="step-axles">
        <Inst geometry={axleGeo()} count={N_STEPS} fill={(i, out) => {
          if (i === hide) return false;
          xfIn(out, pose(i, base), 0, 0, 0, Math.PI / 2, 0, 0);
        }}>
          <M k="steelMachined" />
        </Inst>
        <Inst geometry={pinGeo()} count={2 * N_STEPS} fill={(j, out) => {
          const i = j >> 1;
          if (i === hide) return false;
          xfIn(out, pose(i, base), TRAILER.x, TRAILER.y, (j & 1 ? 1 : -1) * (W2 + 0.005), Math.PI / 2, 0, 0);
        }}>
          <M k="steelMachined" />
        </Inst>
      </Part>
    </>
  );
};

// chain links: 4 links per step pitch, alternating wide and narrow plate pairs, rollers between the plates
const Chains: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const h = hl("chain", t);
  const NL = 4 * N_STEPS;
  const joints = Array.from({ length: NL + 1 }, (_, k) => chainLoop.sample(k * LINK_P + d));
  const j = (k: number) => joints[k % NL === 0 && k > 0 ? 0 : k]; // closed ring
  const TH = 0.007;
  const zIn = (odd: number) => Z.linkIn + odd * TH;
  const zOut = (odd: number) => Z.linkOut - odd * TH;
  const zsBy = [0, 1].map((odd) => [-zOut(odd), -zIn(odd), zIn(odd), zOut(odd)]);
  const zs = (odd: number) => zsBy[odd];
  const base = new THREE.Matrix4();
  return (
    <Part id="chain-links">
      <Inst geometry={linkPlateGeometry()} count={4 * NL} fill={(n, out) => {
        const k = n >> 2;
        const a = j(k);
        const b = j(k + 1);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        xf(out, (a.x + b.x) / 2, (a.y + b.y) / 2, zs(k & 1)[n & 3], 0, 0, Math.atan2(b.y - a.y, b.x - a.x), len / LINK_P, 1, 1);
      }}>
        <M k="chainSteel" h={h} />
      </Inst>
      <Inst geometry={linkRollerGeometry()} count={2 * NL} fill={(n, out) => {
        const k = n >> 1;
        if ((k & 3) === 0) return false; // step wheels ride on these joints
        const a = j(k);
        xf(base, a.x, a.y, (n & 1 ? 1 : -1) * Z.chain, 0, 0, a.t);
        out.copy(base);
      }}>
        <M k="steelMachined" h={h} />
      </Inst>
      <Inst geometry={linkPinGeometry()} count={2 * NL} fill={(n, out) => {
        const a = j(n >> 1);
        xf(out, a.x, a.y, (n & 1 ? 1 : -1) * Z.chain, 0, 0, 0);
      }}>
        <M k="steelMachined" h={h} />
      </Inst>
    </Part>
  );
};

// ---------- tubes ----------
const tube = (pts: XY[], z: number, r: number, closed: boolean, every = 6) => {
  const v = pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map((p) => new THREE.Vector3(p.x, p.y, z));
  const curve = new THREE.CatmullRomCurve3(v, closed, "catmullrom", 0.1);
  return new THREE.TubeGeometry(curve, Math.min(1200, v.length * 3), r, 8, closed);
};


const Tracks: React.FC<{ t: number }> = ({ t }) => {
  const geo = useMemo(() => {
    const off = WHEEL_R + 0.014;
    const main = locus(0, -off, (p) => Math.abs(Math.sin(p.t)) < 0.02).flatMap((seg) =>
      [-1, 1].map((sd) => tube(seg, sd * Z.chain, 0.012, false, 4))
    );
    const [trail] = locus(TRAILER.x, TRAILER.y - off);
    const trailer = [-1, 1].map((sd) => tube(trail, sd * Z.trailer, 0.012, true, 4));
    return { main: mergeGeometries(main), trailer: mergeGeometries(trailer) };
  }, []);
  return (
    <>
      <Part id="main-track">
        <mesh geometry={geo.main}>
          <M k="trackBlue" h={hl("mainTrack", t)} glow="#7fb4ff" />
        </mesh>
      </Part>
      <Part id="trailer-track">
        <mesh geometry={geo.trailer}>
          <M k="trackGreen" h={hl("trailerTrack", t)} glow="#8dffa8" />
        </mesh>
      </Part>
    </>
  );
};

// ---------- truss + shell ----------
const Truss: React.FC<{ t: number }> = ({ t }) => {
  const geo = useMemo(() => {
    const far: THREE.BufferGeometry[] = [];
    const near: THREE.BufferGeometry[] = [];
    const cross: THREE.BufferGeometry[] = [];
    const beam = (into: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3, s = 0.05) => {
      const len = a.distanceTo(b);
      const g = new THREE.BoxGeometry(len, s, s);
      const m = new THREE.Matrix4();
      const dir = b.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      into.push(g);
    };
    const top = (x: number) => yAt(x) + 0.0;
    const bot = (x: number) => yAt(x) - 1.5;
    const xs: number[] = [];
    for (let x = -1.1; x <= XE + 1.1 + 1e-6; x += (XE + 2.2) / 16) xs.push(x);
    for (const sd of [-1, 1]) {
      const into = sd === 1 ? near : far;
      const z = sd * Z.truss;
      for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i];
        const b = xs[i + 1];
        beam(into, new THREE.Vector3(a, top(a), z), new THREE.Vector3(b, top(b), z), 0.07);
        beam(into, new THREE.Vector3(a, bot(a), z), new THREE.Vector3(b, bot(b), z), 0.07);
        beam(into, new THREE.Vector3(a, bot(a), z), new THREE.Vector3(b, top(b), z), 0.04);
      }
      xs.forEach((x) => beam(into, new THREE.Vector3(x, bot(x), z), new THREE.Vector3(x, top(x), z), 0.05));
    }
    xs.forEach((x) => beam(cross, new THREE.Vector3(x, bot(x), -Z.truss), new THREE.Vector3(x, bot(x), Z.truss), 0.05));
    return { far: mergeGeometries(far), near: mergeGeometries(near), cross: mergeGeometries(cross) };
  }, []);
  const h = hl("truss", t);
  const nearOp = Math.min(1, Math.max(0.0, Math.max((44 - t) / 4, (t - 286) / 4)));
  return (
    <>
      <Part id="truss-far">
        <mesh geometry={geo.far}>
          <M k="paintedTruss" h={h} />
        </mesh>
      </Part>
      <Part id="truss-crossbeams">
        <mesh geometry={geo.cross}>
          <M k="paintedTruss" h={h} />
        </mesh>
      </Part>
      <Part id="truss-near">
        {nearOp > 0.02 && (
          <mesh geometry={geo.near}>
            <M k="paintedTruss" h={h} opacity={nearOp} />
          </mesh>
        )}
      </Part>
    </>
  );
};

export const bandShape = (x0: number, x1: number, top: (x: number) => number, bottom: (x: number) => number) => {
  const s = new THREE.Shape();
  const n = 120;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    if (i === 0) s.moveTo(x, top(x));
    else s.lineTo(x, top(x));
  }
  for (let i = n; i >= 0; i--) {
    const x = x0 + ((x1 - x0) * i) / n;
    s.lineTo(x, bottom(x));
  }
  return new THREE.ShapeGeometry(s);
};


/** Cladding as separate panels (~1.2 m) with thin seams between them. */
export const panelBand = (x0: number, x1: number, top: (x: number) => number, bottom: (x: number) => number, pitch = 1.2, gap = 0.006) => {
  const n = Math.max(1, Math.round((x1 - x0) / pitch));
  const w = (x1 - x0) / n;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const g = bandShape(x0 + i * w + (i ? gap / 2 : 0), x0 + (i + 1) * w - (i < n - 1 ? gap / 2 : 0), top, bottom);
    // seeded per-sheet brightness jitter (+-7%) and a soft vertical gradient: brighter toward the lights, darker toward the floor
    const jit = 0.93 + 0.14 * (Math.abs(Math.sin(i * 12.9898 + 78.233) * 43758.5453) % 1);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v);
      const t = Math.min(1, Math.max(0, (p.getY(v) - bottom(x)) / (top(x) - bottom(x) || 1)));
      const k = jit * (0.72 + 0.4 * t);
      col.set([k, k, k], v * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeAny(parts);
};

const Shell: React.FC<{ clad: number }> = ({ clad }) => {
  const glass = useMemo(() => bandShape(-0.3, XE + 0.3, (x) => yAt(x) + C + HR.H - 0.05, (x) => yAt(x) + C + 0.08), []);
  const cladding = useMemo(() => panelBand(-1.15, XE + 1.15, (x) => yAt(x) + C + 0.08, (x) => yAt(x) - 1.55), []);
  const glassMesh = (sd: number) => (
    <mesh geometry={glass} position={[0, 0, sd * Z.handrail]}>
      <M k="glass" />
    </mesh>
  );
  const cladMesh = (sd: number) =>
    clad > 0.01 && (
      <mesh geometry={cladding} position={[0, 0, sd * Z.clad]}>
        <M k="claddingSteel" opacity={clad} />
      </mesh>
    );
  return (
    <>
      <Part id="glass-far">{glassMesh(-1)}</Part>
      <Part id="cladding-far">{cladMesh(-1)}</Part>
      <Part id="glass-near">{glassMesh(1)}</Part>
      <Part id="cladding-near">{cladMesh(1)}</Part>
    </>
  );
};

// ---------- drive ----------
export const Gear: React.FC<{ r: number; teeth: number; w?: number; h?: number; th?: number; k?: "steelMachined" | "chainSteel" }> = ({ r, teeth, w = 0.04, h = 0, th, k = "steelMachined" }) => (
  <mesh geometry={gearGeometry(r, teeth, w, th)}>
    <M k={k} h={h} />
  </mesh>
);

const wheelHubGeo = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  const c = new THREE.CylinderGeometry(0.082, 0.082, 0.096, 28);
  c.rotateX(Math.PI / 2);
  parts.push(c);
  for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) {
    const a = (i * 2 * Math.PI) / 6;
    parts.push(bolt([Math.cos(a) * 0.055, Math.sin(a) * 0.055, sd * 0.048], [0, 0, sd], 0.009, 0.008));
  }
  return mergeAny(parts);
});
const rollerHubGeo = lazy(() => {
  const parts: THREE.BufferGeometry[] = [];
  const c = new THREE.CylinderGeometry(0.04, 0.04, 0.098, 20);
  c.rotateX(Math.PI / 2);
  parts.push(c);
  for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = (i * 2 * Math.PI) / 4;
    parts.push(bolt([Math.cos(a) * 0.024, Math.sin(a) * 0.024, sd * 0.049], [0, 0, sd], 0.006, 0.006));
  }
  return mergeAny(parts);
});

// roller chain between two sprockets on the same z-plane: link plates and rollers travel round the closed loop
const BeltChain: React.FC<{ c1: XY; r1: number; c2: XY; r2: number; z: number; revs: number; teeth: number; h: number }> = ({ c1, r1, c2, r2, z, revs, teeth, h }) => {
  const loop = useMemo(() => beltLoop(c1, r1, c2, r2), [c1.x, c1.y, r1, c2.x, c2.y, r2]);
  const n = Math.round(loop.length / DRIVE_P);
  const sp = loop.length / n;
  const travel = revs * teeth * sp; // one tooth passes per link, so the chain never slips on its sprocket
  const joint = (k: number) => loop.sample(k * sp + travel);
  return (
    <>
      <Inst geometry={drivePlateGeometry()} count={2 * n} fill={(i, out) => {
        const k = i >> 1;
        const a = joint(k);
        const b = joint(k + 1);
        xf(out, (a.x + b.x) / 2, (a.y + b.y) / 2, z + (i & 1 ? 0.0125 : -0.0125), 0, 0, Math.atan2(b.y - a.y, b.x - a.x), Math.hypot(b.x - a.x, b.y - a.y) / DRIVE_P, 1, 1);
      }}>
        <M k="chainSteel" h={h} />
      </Inst>
      <Inst geometry={driveRollerGeometry()} count={n} fill={(k, out) => {
        const a = joint(k);
        xf(out, a.x, a.y, z, 0, 0, 0);
      }}>
        <M k="steelMachined" h={h} />
      </Inst>
    </>
  );
};

const STEP_TEETH = Math.round((2 * Math.PI * R) / LINK_P);
const STEP_SPROCKET_R = R - 0.04;

const DriveUnit: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const ay = RISE - R;
  const aMain = -d / R; // main shaft angle (clockwise)
  const zDC = Z.truss - 0.09;
  const zHR = Z.handrail - 0.06;
  const gx = 8.62;
  const rSmall = 0.11;
  const rBig = 0.26;
  const turns = -aMain / (2 * Math.PI); // main shaft revolutions
  const aGear = aMain * (22 / 10); // pinion: 10 teeth driven from the 22-tooth sprocket
  const aMotor = aGear * 12; // worm gear reduction
  const aHrGear = aMain * (9 / 8);
  const hMotor = hl("motor", t);
  const hBrake = hl("brake", t);
  const hGear = hl("gearbox", t);
  const hDC = hl("driveChain", t);
  const hSp = hl("sprocket", t);
  const hHR = hl("hrDrive", t);
  const wheelX = XE - 0.6;
  const hrRet = yAt(wheelX) + C + HR.H - 2 * HR.R;
  const wheelY = hrRet - 0.045 - 0.12;
  return (
    <group>
      <Part id="motor">
        <group position={[8.0, ay, 0]}>
          <mesh geometry={motorFrameGeometry()}>
            <M k="motorPaint" h={hMotor} />
          </mesh>
          <mesh geometry={motorEndsGeometry()}>
            <M k="motorPaint" h={hMotor} />
          </mesh>
          <mesh geometry={motorBoltsGeometry()}>
            <M k="steelMachined" h={hMotor} />
          </mesh>
        </group>
      </Part>
      <Part id="brake">
        <group position={[7.6, ay, 0]}>
          <mesh rotation={[aMotor, 0, 0]} geometry={brakeDiscGeometry()}>
            <M k="steelMachined" h={hBrake} />
          </mesh>
          <mesh position={[0.05, 0, 0]} rotation={[aMotor, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.03, 0.03, 0.1, 18]} />
            <M k="steelMachined" h={hBrake} />
          </mesh>
          <mesh geometry={brakeHousingGeometry()}>
            <M k="brakeRed" h={hBrake} />
          </mesh>
          <mesh geometry={brakeBoltsGeometry()}>
            <M k="steelMachined" h={hBrake} />
          </mesh>
        </group>
      </Part>
      <Part id="gearbox">
        <group position={[gx, ay, 0]}>
          <mesh geometry={gearboxHousingGeometry()}>
            <M k="gearboxPaint" h={hGear} />
          </mesh>
          <mesh geometry={gearboxBoltsGeometry()}>
            <M k="steelMachined" h={hGear} />
          </mesh>
        </group>
        <mesh position={[gx, ay, zDC / 2 + 0.12]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.03, 0.03, zDC - 0.24, 16]} />
          <M k="steelMachined" h={hGear} />
        </mesh>
      </Part>
      <Part id="drive-pinion">
        <group position={[gx, ay, zDC]} rotation={[0, 0, aGear]}>
          <Gear r={rSmall} teeth={10} h={Math.max(hDC, hGear)} />
        </group>
      </Part>
      {/* main shaft with drive sprocket, step sprockets, handrail sprocket */}
      <group position={[XE, ay, 0]}>
        <Part id="main-shaft">
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.06, 0.06, 2 * Z.truss - 0.05, 24]} />
            <M k="steelMachined" h={hSp} />
          </mesh>
        </Part>
        <group rotation={[0, 0, aMain]}>
          <Part id="main-drive-sprocket">
            <group position={[0, 0, zDC]}>
              <Gear r={rBig} teeth={22} h={Math.max(hDC, hSp)} />
            </group>
          </Part>
          <Part id="handrail-drive-sprocket">
            <group position={[0, 0, zHR]}>
              <Gear r={0.1} teeth={9} h={hHR} />
            </group>
          </Part>
          <Part id="step-sprockets">
            {[-1, 1].map((sd) => (
              <group key={sd} position={[0, 0, sd * Z.chain]}>
                <Gear r={STEP_SPROCKET_R} teeth={STEP_TEETH} w={0.035} th={0.03} h={hSp} />
              </group>
            ))}
          </Part>
        </group>
      </group>
      <Part id="drive-chain">
        <BeltChain c1={{ x: gx, y: ay }} r1={rSmall + 0.008} c2={{ x: XE, y: ay }} r2={rBig + 0.008} z={zDC} revs={turns} teeth={22} h={hDC} />
      </Part>
      {/* handrail drive: chain from main shaft up to friction wheel */}
      <Part id="handrail-drive-chain">
        <BeltChain c1={{ x: XE, y: ay }} r1={0.108} c2={{ x: wheelX, y: wheelY }} r2={0.078} z={zHR} revs={turns} teeth={9} h={hHR} />
      </Part>
      <group position={[wheelX, wheelY, 0]}>
        <Part id="handrail-drive-gear">
          <group position={[0, 0, zHR]} rotation={[0, 0, aHrGear]}>
            <Gear r={0.07} teeth={8} h={hHR} />
          </group>
          <mesh position={[0, 0, (zHR + Z.handrail) / 2]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.02, 0.02, Z.handrail - zHR + 0.06, 12]} />
            <M k="steelMachined" />
          </mesh>
        </Part>
        <Part id="handrail-drive-wheels">
          {[-1, 1].map((sd) => (
            <group key={sd} position={[0, 0, sd * Z.handrail]} rotation={[0, 0, d / 0.12]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.12, 0.12, 0.09, 40]} />
                <M k="rubberMatte" h={hHR} />
              </mesh>
              <mesh geometry={wheelHubGeo()}>
                <M k="steelMachined" h={hHR} />
              </mesh>
            </group>
          ))}
        </Part>
        <Part id="handrail-pressure-rollers">
          {[-1, 1].map((sd) => (
            <group key={sd} position={[0, 0.12 + 0.09 + 0.06, sd * Z.handrail]} rotation={[0, 0, -d / 0.06]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.06, 0.06, 0.09, 28]} />
                <M k="rubberMatte" h={hHR} />
              </mesh>
              <mesh geometry={rollerHubGeo()}>
                <M k="steelMachined" h={hHR} />
              </mesh>
            </group>
          ))}
        </Part>
      </group>
    </group>
  );
};

// ---------- lower tension station ----------
const Helix: React.FC<{ len: number; r: number; coils: number }> = ({ len, r, coils }) => {
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const n = coils * 24;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * coils * 2 * Math.PI;
      pts.push(new THREE.Vector3((i / n) * len, Math.cos(a) * r, Math.sin(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.013, 6, false);
  }, [len, r, coils]);
  return <primitive object={geo} attach="geometry" />;
};
const TensionStation: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const h = hl("tension", t);
  const sx = 1;
  const side = (sd: number, children: React.ReactNode) => (
    <group key={sd} position={[0, 0, sd * (Z.truss - 0.07)]}>
      {children}
    </group>
  );
  return (
    <group position={[X0, -R, 0]}>
      <Part id="tension-shaft">
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 2 * Z.truss - 0.05, 16]} />
          <M k="steelMachined" h={h} />
        </mesh>
      </Part>
      <Part id="tension-sprockets">
        <group rotation={[0, 0, -d / R]}>
          {[-1, 1].map((sd) => (
            <group key={sd} position={[0, 0, sd * Z.chain]}>
              <Gear r={STEP_SPROCKET_R} teeth={STEP_TEETH} w={0.035} th={0.03} h={h * 0.5} />
            </group>
          ))}
        </group>
      </Part>
      <Part id="tension-brackets">
        {[-1, 1].map((sd) =>
          side(
            sd,
            <>
              <mesh>
                <boxGeometry args={[0.22, 0.22, 0.1]} />
                <M k="gearboxPaint" h={h} />
              </mesh>
              {[0.13, -0.13].map((y) => (
                <mesh key={y} position={[-0.45, y, 0]}>
                  <boxGeometry args={[1.0, 0.03, 0.08]} />
                  <M k="paintedTruss" />
                </mesh>
              ))}
            </>
          )
        )}
      </Part>
      <Part id="tension-springs">
        {[-1, 1].map((sd) =>
          side(
            sd,
            <mesh position={[-0.12, 0, 0]} scale={[sx, 1, 1]}>
              <Helix len={-0.78} r={0.06} coils={8} />
              <M k="brakeRed" h={h} />
            </mesh>
          )
        )}
      </Part>
      <Part id="tension-rods">
        {[-1, 1].map((sd) =>
          side(
            sd,
            <>
              <mesh position={[-0.12 - (0.78 * sx) / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.015, 0.015, 0.78 * sx + 0.1, 8]} />
                <M k="steelMachined" />
              </mesh>
              <mesh position={[-0.95, 0, 0]}>
                <boxGeometry args={[0.06, 0.32, 0.14]} />
                <M k="blackPaint" h={h} />
              </mesh>
            </>
          )
        )}
      </Part>
    </group>
  );
};

// ---------- handrail ----------
const markGeo = lazy(() => new THREE.BoxGeometry(0.035, 0.096, 0.096));
const Handrail: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const geo = useMemo(() => [-1, 1].map((sd) => tube(handrailLoop.pts, sd * Z.handrail, 0.045, true, 3)), []);
  const h = hl("handrail", t);
  const K = 30;
  const marks: { a: XY; ang: number; sd: number; red: boolean }[] = [];
  for (let k = 0; k < K; k++) {
    const s = (k * handrailLoop.length) / K + d;
    const a = handrailLoop.sample(s);
    const b = handrailLoop.sample(s + 0.02);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    for (const sd of [-1, 1]) marks.push({ a, ang, sd, red: k % 6 === 0 });
  }
  const reds = marks.filter((m) => m.red);
  const whites = marks.filter((m) => !m.red);
  const fill = (list: typeof marks) => (i: number, out: THREE.Matrix4) => {
    const m = list[i];
    xf(out, m.a.x, m.a.y, m.sd * Z.handrail, 0, 0, m.ang);
  };
  return (
    <>
      <Part id="handrail-belt-far">
        <mesh geometry={geo[0]}>
          <M k="handrailRubber" h={h} />
        </mesh>
      </Part>
      <Part id="handrail-belt-near">
        <mesh geometry={geo[1]}>
          <M k="handrailRubber" h={h} />
        </mesh>
      </Part>
      <Part id="handrail-markers">
        <Inst geometry={markGeo()} count={reds.length} fill={fill(reds)}>
          <M k="plasticRed" h={h} />
        </Inst>
        <Inst geometry={markGeo()} count={whites.length} fill={fill(whites)}>
          <M k="plasticWhite" h={h} />
        </Inst>
      </Part>
    </>
  );
};

// ---------- landings, comb, safety ----------
const brushGeo = lazy(() => new THREE.BoxGeometry(0.25, 0.03, 0.07));
type Landing = { x0: number; x1: number; y: number; dir: number; xc: number };
const LANDINGS: Landing[] = [
  { x0: -1.15, x1: -0.1, y: C, dir: 1, xc: -0.1 },
  { x0: XE + 0.1, x1: XE + 1.15, y: RISE + C, dir: -1, xc: XE + 0.1 },
];
const Landings: React.FC<{ t: number; plate: number }> = ({ t, plate }) => {
  const hComb = hl("comb", t);
  const hStop = hl("stop", t);
  const press = stopPress(t);
  const hBr = hl("brushes", t);
  const brushes: { x: number; y: number; ang: number; sd: number }[] = [];
  for (let x = 0.3; x < XE - 0.3; x += 0.25) {
    const y = (yAt(x) + yAt(x + 0.25)) / 2 + C + 0.13;
    const ang = Math.atan2(yAt(x + 0.25) - yAt(x), 0.25);
    for (const sd of [-1, 1]) brushes.push({ x, y, ang, sd });
  }
  const plateMesh = (L: Landing) => (
    <mesh position={[(L.x0 + L.x1) / 2, L.y - 0.02, 0]}>
      <boxGeometry args={[L.x1 - L.x0, 0.04, 2 * Z.handrail + 0.1]} />
      <M k="steelBrushed" opacity={plate} />
    </mesh>
  );
  const combMesh = (L: Landing) => (
    <group position={[L.xc, L.y, 0]}>
      <mesh geometry={combBaseGeometry(L.dir)}>
        <M k="yellowEdge" h={hComb} />
      </mesh>
      <mesh geometry={combTeethGeometry(L.dir)}>
        <M k="aluminiumCast" h={hComb} />
      </mesh>
    </group>
  );
  // emergency stop at the newel
  const stopMesh = (L: Landing, i: number) => (
    <group position={[i === 0 ? -0.4 : XE + 0.4, L.y + 0.32, Z.handrail + 0.03]}>
      <mesh>
        <boxGeometry args={[0.16, 0.16, 0.05]} />
        <M k="yellowEdge" h={hStop} />
      </mesh>
      <mesh position={[0, 0, 0.04 - 0.025 * press]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 0.04, 20]} />
        <M k="plasticRed" h={hStop} glow="#ff6a5a" />
      </mesh>
    </group>
  );
  // newel cladding under the handrail loop
  const newelMesh = (L: Landing, i: number) =>
    [-1, 1].map((sd) => (
      <mesh key={sd} position={[i === 0 ? -0.7 : XE + 0.7, L.y + 0.12, sd * Z.handrail]}>
        <boxGeometry args={[0.5, 0.24, 0.04]} />
        <M k="steelBrushed" />
      </mesh>
    ));
  const [lo, up] = LANDINGS;
  return (
    <>
      <Part id="lower-floor">
        <mesh position={[-1.15 - 4.5, C - 0.05, 0]}>
          <boxGeometry args={[9, 0.1, 5]} />
          <M k="slab" />
        </mesh>
      </Part>
      <Part id="upper-floor">
        <mesh position={[XE + 1.15 + 4.5, RISE + C - 0.3, 0]}>
          <boxGeometry args={[9, 0.6, 5]} />
          <M k="slab" />
        </mesh>
      </Part>
      <Part id="lower-landing-plate">{plateMesh(lo)}</Part>
      <Part id="upper-landing-plate">{plateMesh(up)}</Part>
      <Part id="lower-comb-plate">{combMesh(lo)}</Part>
      <Part id="upper-comb-plate">{combMesh(up)}</Part>
      <Part id="lower-emergency-stop">{stopMesh(lo, 0)}</Part>
      <Part id="upper-emergency-stop">{stopMesh(up, 1)}</Part>
      <Part id="lower-newel-cladding">{newelMesh(lo, 0)}</Part>
      <Part id="upper-newel-cladding">{newelMesh(up, 1)}</Part>
      <Part id="skirt-brushes">
        <Inst geometry={brushGeo()} count={brushes.length} fill={(i, out) => {
          const b = brushes[i];
          xf(out, b.x + 0.125, b.y, b.sd * (W2 + 0.04), 0, 0, b.ang);
        }}>
          <M k="bristle" h={hBr} />
        </Inst>
      </Part>
    </>
  );
};

// ---------- showcase step on a pedestal ----------
export const SHOW = { x: -3, y: 1.25, z: 1.8 };
const Showcase: React.FC<{ t: number }> = ({ t }) => {
  const s = Math.min(1, Math.max(0, (t - 40) / 1.5)) * Math.min(1, Math.max(0, (68 - t) / 1.5));
  if (s <= 0) return null;
  const e = 1 - Math.pow(1 - s, 3);
  return (
    <group position={[SHOW.x, 0, SHOW.z]}>
      <Part id="showcase-pedestal">
        <mesh position={[0, C + 0.25 * e, 0]} scale={[1, e, 1]}>
          <cylinderGeometry args={[0.65, 0.7, 0.5, 40]} />
          <M k="pedestal" />
        </mesh>
      </Part>
      <group position={[0, SHOW.y - 0.6 + 0.6 * e, 0]} rotation={[0, (t - 40) * 0.32, 0]} scale={[e, e, e]}>
        <Part id="showcase-step">
          <group position={[PITCH / 2, -0.05, 0]}>
            <StepModel h={{ tread: hl("tread", t), riser: hl("riser", t), wheels: hl("wheels", t), body: hl("yellow", t) * 0.3 }} spin={t * 3} />
          </group>
        </Part>
      </group>
    </group>
  );
};

export const MainEscalator: React.FC<{ t: number; frame: number; clad: number; plate: number }> = ({ t, frame, clad, plate }) => (
  <group>
    <Steps t={t} frame={frame} />
    <Chains t={t} frame={frame} />
    <Tracks t={t} />
    <Truss t={t} />
    <DriveUnit t={t} frame={frame} />
    <TensionStation t={t} frame={frame} />
    <Handrail t={t} frame={frame} />
    <Landings t={t} plate={plate} />
    <Shell clad={clad} />
    <Showcase t={t} />
  </group>
);

export { FPS };
