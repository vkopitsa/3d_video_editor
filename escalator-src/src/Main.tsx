import React, { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  C, PITCH, RISER, N_STEPS, R, RISE, STEP_W, W2, XE, X0, Z, WHEEL_R, TRAILER,
  chainLoop, handrailLoop, yAt, HR, locus, XY,
} from "./geometry";
import { distAt, hl, FOLLOW_INDEX, FPS } from "./timeline";

const GLOW = "#ffb03b";

// material with highlight glow
export const M: React.FC<{ c: string; h?: number; metal?: number; rough?: number; opacity?: number; map?: THREE.Texture; side?: THREE.Side; glow?: string }> = ({
  c, h = 0, metal = 0.3, rough = 0.5, opacity = 1, map, side, glow = GLOW,
}) => (
  <meshStandardMaterial
    color={c} metalness={metal} roughness={rough} emissive={glow} emissiveIntensity={h * 0.85}
    transparent={opacity < 1} opacity={opacity} depthWrite={opacity > 0.95} map={map ?? null} side={side ?? THREE.FrontSide}
  />
);

// ---------- textures ----------
const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 4;
  return tx;
};
let _tread: THREE.Texture | null = null;
let _riser: THREE.Texture | null = null;
export const treadTex = () =>
  (_tread ??= canvasTex(256, 512, (g) => {
    g.fillStyle = "#a3acb5";
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = "#4d555d";
    for (let v = 0; v < 512; v += 16) g.fillRect(0, v + 5, 256, 6);
    g.fillStyle = "#f2c230";
    g.fillRect(0, 0, 256, 22);
    g.fillRect(0, 490, 256, 22);
    g.fillRect(226, 0, 30, 512);
  }));
export const riserTex = () =>
  (_riser ??= canvasTex(512, 128, (g) => {
    g.fillStyle = "#8d969f";
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#5a626a";
    for (let u = 0; u < 512; u += 16) g.fillRect(u + 5, 0, 6, 128);
  }));

// ---------- a single step ----------
const stepBodyGeo = (() => {
  let g: THREE.BufferGeometry | null = null;
  return () => {
    if (g) return g;
    const s = new THREE.Shape();
    s.moveTo(0, C - 0.012);
    s.lineTo(-PITCH, C - 0.012);
    s.lineTo(-PITCH, C - RISER);
    s.lineTo(-0.03, -0.045);
    s.lineTo(0.02, -0.02);
    s.closePath();
    g = new THREE.ExtrudeGeometry(s, { depth: STEP_W - 0.02, bevelEnabled: false });
    g.translate(0, 0, -(STEP_W - 0.02) / 2);
    return g;
  };
})();

export type StepHL = { tread?: number; riser?: number; wheels?: number; body?: number };
export const StepModel: React.FC<{ h?: StepHL; spin?: number }> = ({ h = {}, spin = 0 }) => {
  const body = h.body ?? 0;
  return (
    <group>
      <mesh geometry={stepBodyGeo()}>
        <M c="#6f7882" h={body} metal={0.5} rough={0.45} />
      </mesh>
      <mesh position={[-PITCH / 2, C - 0.006, 0]}>
        <boxGeometry args={[PITCH, 0.012, STEP_W]} />
        <M c="#ffffff" map={treadTex()} h={Math.max(body, h.tread ?? 0)} metal={0.4} rough={0.4} />
      </mesh>
      <mesh position={[-PITCH - 0.003, C - RISER / 2, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[STEP_W - 0.02, RISER - 0.012]} />
        <M c="#ffffff" map={riserTex()} h={Math.max(body, h.riser ?? 0)} metal={0.4} />
      </mesh>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[0, 0, sd * Z.chain]} rotation={[Math.PI / 2, spin, 0]}>
            <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.045, 18]} />
            <M c="#1f2226" h={Math.max(body, h.wheels ?? 0)} rough={0.7} />
          </mesh>
          <mesh position={[TRAILER.x, TRAILER.y, sd * Z.trailer]} rotation={[Math.PI / 2, spin, 0]}>
            <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.04, 18]} />
            <M c="#1f2226" h={Math.max(body, h.wheels ?? 0)} rough={0.7} />
          </mesh>
          <mesh position={[TRAILER.x, TRAILER.y, sd * (W2 + 0.005)]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.014, 0.014, 0.06, 8]} />
            <M c="#888" />
          </mesh>
        </group>
      ))}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 2 * Z.chain + 0.05, 8]} />
        <M c="#c9772b" metal={0.6} rough={0.3} h={Math.max(body, h.wheels ?? 0)} />
      </mesh>
    </group>
  );
};

const Steps: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const follow = hl("follow", t);
  const items = [];
  for (let i = 0; i < N_STEPS; i++) {
    const p = chainLoop.sample(i * PITCH + d);
    items.push(
      <group key={i} position={[p.x, p.y, 0]} rotation={[0, 0, p.t]}>
        <StepModel h={i === FOLLOW_INDEX ? { body: follow } : undefined} spin={-d / WHEEL_R} />
      </group>
    );
  }
  return <>{items}</>;
};

const Chains: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const h = hl("chain", t);
  const links = [];
  for (let i = 0; i < N_STEPS; i++) {
    const a = chainLoop.sample(i * PITCH + d);
    const b = chainLoop.sample((i + 1) * PITCH + d);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    for (const sd of [-1, 1]) {
      for (const z of [Z.linkIn, Z.linkOut]) {
        links.push(
          <mesh key={`${i}_${sd}_${z}`} position={[(a.x + b.x) / 2, (a.y + b.y) / 2, sd * z]} rotation={[0, 0, ang]}>
            <boxGeometry args={[len + 0.07, 0.075, 0.014]} />
            <M c="#b9c1c9" h={h} metal={0.6} rough={0.35} />
          </mesh>
        );
      }
    }
  }
  return <>{links}</>;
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
      <mesh geometry={geo.main}>
        <M c="#3a6db5" h={hl("mainTrack", t)} glow="#5aa0ff" metal={0.4} />
      </mesh>
      <mesh geometry={geo.trailer}>
        <M c="#3d9558" h={hl("trailerTrack", t)} glow="#6dff8e" metal={0.4} />
      </mesh>
    </>
  );
};

// ---------- truss + shell ----------
const Truss: React.FC<{ t: number }> = ({ t }) => {
  const geo = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const beam = (a: THREE.Vector3, b: THREE.Vector3, s = 0.05) => {
      const len = a.distanceTo(b);
      const g = new THREE.BoxGeometry(len, s, s);
      const m = new THREE.Matrix4();
      const dir = b.clone().sub(a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      parts.push(g);
    };
    const top = (x: number) => yAt(x) + 0.0;
    const bot = (x: number) => yAt(x) - 1.5;
    const xs: number[] = [];
    for (let x = -1.1; x <= XE + 1.1 + 1e-6; x += (XE + 2.2) / 16) xs.push(x);
    const near: THREE.BufferGeometry[] = [];
    for (const sd of [-1, 1]) {
      if (sd === 1) { /* collect far side first, then near side separately */ }
      const z = sd * Z.truss;
      const before = parts.length;
      for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i];
        const b = xs[i + 1];
        beam(new THREE.Vector3(a, top(a), z), new THREE.Vector3(b, top(b), z), 0.07);
        beam(new THREE.Vector3(a, bot(a), z), new THREE.Vector3(b, bot(b), z), 0.07);
        beam(new THREE.Vector3(a, bot(a), z), new THREE.Vector3(b, top(b), z), 0.04);
      }
      xs.forEach((x) => beam(new THREE.Vector3(x, bot(x), z), new THREE.Vector3(x, top(x), z), 0.05));
      if (sd === 1) near.push(...parts.splice(before));
    }
    xs.forEach((x) => beam(new THREE.Vector3(x, bot(x), -Z.truss), new THREE.Vector3(x, bot(x), Z.truss), 0.05));
    return { far: mergeGeometries(parts), near: mergeGeometries(near) };
  }, []);
  const h = hl("truss", t);
  const nearOp = Math.min(1, Math.max(0.0, Math.max((44 - t) / 4, (t - 286) / 4)));
  return (
    <>
      <mesh geometry={geo.far}>
        <M c="#5f7d95" h={h} metal={0.5} rough={0.45} />
      </mesh>
      {nearOp > 0.02 && (
        <mesh geometry={geo.near}>
          <M c="#5f7d95" h={h} metal={0.5} rough={0.45} opacity={nearOp} />
        </mesh>
      )}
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

const Shell: React.FC<{ clad: number }> = ({ clad }) => {
  const glass = useMemo(() => bandShape(-0.3, XE + 0.3, (x) => yAt(x) + C + HR.H - 0.05, (x) => yAt(x) + C + 0.08), []);
  const cladding = useMemo(() => bandShape(-1.15, XE + 1.15, (x) => yAt(x) + C + 0.08, (x) => yAt(x) - 1.55), []);
  return (
    <>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh geometry={glass} position={[0, 0, sd * Z.handrail]}>
            <meshStandardMaterial color="#9fd3ff" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          {clad > 0.01 && (
            <mesh geometry={cladding} position={[0, 0, sd * Z.clad]}>
              <M c="#c4ccd4" metal={0.5} rough={0.4} side={THREE.DoubleSide} opacity={clad} />
            </mesh>
          )}
        </group>
      ))}
    </>
  );
};

// ---------- drive ----------
const Gear: React.FC<{ r: number; teeth: number; w?: number; c?: string; h?: number }> = ({ r, teeth, w = 0.04, c = "#d9822b", h = 0 }) => (
  <group>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[r, r, w, 32]} />
      <M c={c} h={h} metal={0.45} rough={0.4} />
    </mesh>
    {Array.from({ length: teeth }).map((_, k) => {
      const a = (k * 2 * Math.PI) / teeth;
      return (
        <mesh key={k} position={[Math.cos(a) * r, Math.sin(a) * r, 0]} rotation={[0, 0, a]}>
          <boxGeometry args={[Math.max(0.03, r * 0.25), Math.max(0.025, (Math.PI * r) / teeth), w]} />
          <M c={c} h={h} metal={0.45} rough={0.4} />
        </mesh>
      );
    })}
    {[0, 1, 2].map((k) => (
      <mesh key={"s" + k} rotation={[0, 0, (k * Math.PI) / 3]} position={[0, 0, w / 2 + 0.003]}>
        <boxGeometry args={[r * 1.7, Math.max(0.02, r * 0.15), 0.006]} />
        <M c="#7a3d10" h={h} />
      </mesh>
    ))}
  </group>
);

// chain between two pulleys on the same z-plane, with rollers moving along it
const BeltChain: React.FC<{ c1: XY; r1: number; c2: XY; r2: number; z: number; d: number; h: number }> = ({ c1, r1, c2, r2, z, d, h }) => {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const L = Math.hypot(dx, dy);
  const ux = dx / L;
  const uy = dy / L;
  const s = (r2 - r1) / L;
  const c = Math.sqrt(1 - s * s);
  const strands = [1, -1].map((sg) => {
    const nx = -s * ux - sg * c * uy;
    const ny = -s * uy + sg * c * ux;
    return { a: { x: c1.x + r1 * nx, y: c1.y + r1 * ny }, b: { x: c2.x + r2 * nx, y: c2.y + r2 * ny }, sg };
  });
  return (
    <group>
      {strands.map(({ a, b, sg }) => {
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const sp = 0.07;
        const n = Math.floor(len / sp);
        const off = ((sg > 0 ? -d : d) % sp + sp) % sp;
        return (
          <group key={sg}>
            <mesh position={[(a.x + b.x) / 2, (a.y + b.y) / 2, z]} rotation={[0, 0, ang]}>
              <boxGeometry args={[len, 0.03, 0.035]} />
              <M c="#2a2d31" h={h} />
            </mesh>
            {Array.from({ length: n }).map((_, k) => {
              const f = (k * sp + off) / len;
              return (
                <mesh key={k} position={[a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, z + 0.02]}>
                  <boxGeometry args={[0.025, 0.035, 0.01]} />
                  <M c="#d0d6dc" h={h} />
                </mesh>
              );
            })}
          </group>
        );
      })}
    </group>
  );
};

const DriveUnit: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const ay = RISE - R;
  const aMain = -d / R; // main shaft angle (clockwise)
  const zDC = Z.truss - 0.09;
  const zHR = Z.handrail - 0.06;
  const gx = 8.62;
  const rSmall = 0.11;
  const rBig = 0.26;
  const aGear = (aMain * rBig) / rSmall;
  const aMotor = aGear * 12; // worm gear reduction
  const hMotor = hl("motor", t);
  const hBrake = hl("brake", t);
  const hGear = hl("gearbox", t);
  const hDC = hl("driveChain", t);
  const hSp = hl("sprocket", t);
  const hHR = hl("hrDrive", t);
  const teeth = Math.round((2 * Math.PI * R) / PITCH);
  const wheelX = XE - 0.6;
  const hrRet = yAt(wheelX) + C + HR.H - 2 * HR.R;
  const wheelY = hrRet - 0.045 - 0.12;
  return (
    <group>
      {/* motor */}
      <group position={[8.0, ay, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.2, 0.2, 0.6, 28]} />
          <M c="#2f6fb3" h={hMotor} />
        </mesh>
        {Array.from({ length: 8 }).map((_, k) => (
          <mesh key={k} rotation={[(k * Math.PI) / 4, 0, 0]} position={[0, 0, 0]}>
            <boxGeometry args={[0.56, 0.44, 0.03]} />
            <M c="#285f9c" h={hMotor} />
          </mesh>
        ))}
        <mesh position={[0, -0.24, 0]}>
          <boxGeometry args={[0.5, 0.06, 0.4]} />
          <M c="#333" />
        </mesh>
      </group>
      {/* brake on motor rear shaft */}
      <group position={[7.6, ay, 0]}>
        <mesh rotation={[aMotor, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.17, 0.17, 0.03, 28]} />
          <M c="#c0392b" h={hBrake} metal={0.6} rough={0.3} />
        </mesh>
        <mesh rotation={[aMotor, 0, 0]}>
          <boxGeometry args={[0.035, 0.3, 0.04]} />
          <M c="#7b241c" h={hBrake} />
        </mesh>
        <mesh position={[0, 0.16, 0]}>
          <boxGeometry args={[0.09, 0.1, 0.12]} />
          <M c="#f0c419" h={hBrake} />
        </mesh>
      </group>
      {/* gearbox */}
      <mesh position={[gx, ay, 0]}>
        <boxGeometry args={[0.46, 0.5, 0.5]} />
        <M c="#7d8791" h={hGear} metal={0.5} rough={0.4} />
      </mesh>
      <mesh position={[gx, ay + 0.27, 0]}>
        <boxGeometry args={[0.3, 0.05, 0.3]} />
        <M c="#5f6870" h={hGear} />
      </mesh>
      <mesh position={[gx, ay, zDC / 2 + 0.12]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.03, 0.03, zDC - 0.24, 10]} />
        <M c="#999" h={hGear} />
      </mesh>
      <group position={[gx, ay, zDC]} rotation={[0, 0, aGear]}>
        <Gear r={rSmall} teeth={10} h={Math.max(hDC, hGear)} />
      </group>
      {/* main shaft with drive sprocket, step sprockets, handrail sprocket */}
      <group position={[XE, ay, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 2 * Z.truss - 0.05, 16]} />
          <M c="#8a8f95" h={hSp} metal={0.7} rough={0.3} />
        </mesh>
        <group rotation={[0, 0, aMain]}>
          <group position={[0, 0, zDC]}>
            <Gear r={rBig} teeth={22} h={Math.max(hDC, hSp)} />
          </group>
          <group position={[0, 0, zHR]}>
            <Gear r={0.1} teeth={9} c="#9b59b6" h={hHR} />
          </group>
          {[-1, 1].map((sd) => (
            <group key={sd} position={[0, 0, sd * Z.chain]}>
              <Gear r={R - 0.07} teeth={teeth} w={0.035} h={hSp} />
            </group>
          ))}
        </group>
      </group>
      <BeltChain c1={{ x: gx, y: ay }} r1={rSmall + 0.02} c2={{ x: XE, y: ay }} r2={rBig + 0.02} z={zDC} d={d * (rBig / R)} h={hDC} />
      {/* handrail drive: chain from main shaft up to friction wheel */}
      <BeltChain c1={{ x: XE, y: ay }} r1={0.12} c2={{ x: wheelX, y: wheelY }} r2={0.09} z={zHR} d={d * (0.1 / R)} h={hHR} />
      <group position={[wheelX, wheelY, 0]}>
        <group position={[0, 0, zHR]} rotation={[0, 0, -aMain * (0.1 / 0.07)]}>
          <Gear r={0.07} teeth={8} c="#9b59b6" h={hHR} />
        </group>
        <mesh position={[0, 0, (zHR + Z.handrail) / 2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.02, 0.02, Z.handrail - zHR + 0.06, 8]} />
          <M c="#999" />
        </mesh>
        {[-1, 1].map((sd) => (
          <group key={sd}>
            <group position={[0, 0, sd * Z.handrail]} rotation={[0, 0, d / 0.12]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.12, 0.12, 0.09, 28]} />
                <M c="#e67e22" h={hHR} />
              </mesh>
              <mesh position={[0, 0, sd * 0.047]}>
                <boxGeometry args={[0.2, 0.03, 0.005]} />
                <M c="#7a3d10" />
              </mesh>
            </group>
            <group position={[0, 0.12 + 0.09 + 0.06, sd * Z.handrail]} rotation={[0, 0, -d / 0.06]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.06, 0.06, 0.09, 20]} />
                <M c="#bdc3c7" h={hHR} />
              </mesh>
              <mesh position={[0, 0, sd * 0.047]}>
                <boxGeometry args={[0.1, 0.02, 0.005]} />
                <M c="#555" />
              </mesh>
            </group>
          </group>
        ))}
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
  const teeth = Math.round((2 * Math.PI * R) / PITCH);
  const sx = 1;
  return (
    <group position={[X0, -R, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.06, 0.06, 2 * Z.truss - 0.05, 16]} />
        <M c="#8a8f95" metal={0.7} rough={0.3} h={h} />
      </mesh>
      <group rotation={[0, 0, -d / R]}>
        {[-1, 1].map((sd) => (
          <group key={sd} position={[0, 0, sd * Z.chain]}>
            <Gear r={R - 0.07} teeth={teeth} w={0.035} h={h * 0.5} />
          </group>
        ))}
      </group>
      {[-1, 1].map((sd) => (
        <group key={sd} position={[0, 0, sd * (Z.truss - 0.07)]}>
          <mesh>
            <boxGeometry args={[0.22, 0.22, 0.1]} />
            <M c="#566573" h={h} />
          </mesh>
          {[0.13, -0.13].map((y) => (
            <mesh key={y} position={[-0.45, y, 0]}>
              <boxGeometry args={[1.0, 0.03, 0.08]} />
              <M c="#7f8c8d" />
            </mesh>
          ))}
          <mesh position={[-0.12, 0, 0]} scale={[sx, 1, 1]}>
            <Helix len={-0.78} r={0.06} coils={8} />
            <M c="#e74c3c" h={h} metal={0.6} rough={0.3} />
          </mesh>
          <mesh position={[-0.12 - 0.78 * sx / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.015, 0.015, 0.78 * sx + 0.1, 8]} />
            <M c="#aaa" />
          </mesh>
          <mesh position={[-0.95, 0, 0]}>
            <boxGeometry args={[0.06, 0.32, 0.14]} />
            <M c="#34495e" h={h} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// ---------- handrail ----------
const Handrail: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const d = distAt(frame);
  const geo = useMemo(() => mergeGeometries([-1, 1].map((sd) => tube(handrailLoop.pts, sd * Z.handrail, 0.045, true, 3))), []);
  const h = hl("handrail", t);
  const K = 30;
  const marks = [];
  for (let k = 0; k < K; k++) {
    const s = (k * handrailLoop.length) / K + d;
    const a = handrailLoop.sample(s);
    const b = handrailLoop.sample(s + 0.02);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    for (const sd of [-1, 1]) {
      marks.push(
        <mesh key={k + "_" + sd} position={[a.x, a.y, sd * Z.handrail]} rotation={[0, 0, ang]}>
          <boxGeometry args={[0.035, 0.096, 0.096]} />
          <M c={k % 6 === 0 ? "#e63946" : "#eeeeee"} h={h} />
        </mesh>
      );
    }
  }
  return (
    <>
      <mesh geometry={geo}>
        <M c="#1d1f22" rough={0.6} h={h} />
      </mesh>
      {marks}
    </>
  );
};

// ---------- landings, comb, safety ----------
const Landings: React.FC<{ t: number; plate: number }> = ({ t, plate }) => {
  const hComb = hl("comb", t);
  const hStop = hl("stop", t);
  const hBr = hl("brushes", t);
  const teethZ: number[] = [];
  for (let k = 2; k < 30; k++) teethZ.push(-STEP_W / 2 + (16 * k + 8) / 512);
  const brushes = [];
  for (let x = 0.3; x < XE - 0.3; x += 0.25) {
    const y = (yAt(x) + yAt(x + 0.25)) / 2 + C + 0.13;
    const ang = Math.atan2(yAt(x + 0.25) - yAt(x), 0.25);
    for (const sd of [-1, 1])
      brushes.push(
        <mesh key={x + "_" + sd} position={[x + 0.125, y, sd * (W2 + 0.04)]} rotation={[0, 0, ang]}>
          <boxGeometry args={[0.25, 0.03, 0.07]} />
          <M c="#2c2c2c" h={hBr} rough={0.9} />
        </mesh>
      );
  }
  return (
    <>
      <mesh position={[-1.15 - 4.5, C - 0.05, 0]}>
        <boxGeometry args={[9, 0.1, 5]} />
        <M c="#e2ddd3" rough={0.8} />
      </mesh>
      <mesh position={[XE + 1.15 + 4.5, RISE + C - 0.3, 0]}>
        <boxGeometry args={[9, 0.6, 5]} />
        <M c="#b9b2a6" rough={0.8} />
      </mesh>
      {[
        { x0: -1.15, x1: -0.1, y: C, dir: 1, xc: -0.1 },
        { x0: XE + 0.1, x1: XE + 1.15, y: RISE + C, dir: -1, xc: XE + 0.1 },
      ].map((L, i) => (
        <group key={i}>
          <mesh position={[(L.x0 + L.x1) / 2, L.y - 0.02, 0]}>
            <boxGeometry args={[L.x1 - L.x0, 0.04, 2 * Z.handrail + 0.1]} />
            <M c="#9aa3ab" metal={0.6} rough={0.35} opacity={plate} />
          </mesh>
          <mesh position={[L.xc + (i === 0 ? 0 : 0), L.y + 0.005, 0]}>
            <boxGeometry args={[0.08, 0.02, STEP_W]} />
            <M c="#f2c230" h={hComb} />
          </mesh>
          {teethZ.map((z) => (
            <mesh key={z} position={[L.xc + L.dir * 0.08, L.y + 0.002, z]} rotation={[0, 0, L.dir * -0.12]}>
              <boxGeometry args={[0.12, 0.012, 0.012]} />
              <M c="#f2c230" h={hComb} />
            </mesh>
          ))}
          {/* emergency stop at the newel */}
          <group position={[i === 0 ? -0.4 : XE + 0.4, L.y + 0.32, Z.handrail + 0.03]}>
            <mesh>
              <boxGeometry args={[0.16, 0.16, 0.05]} />
              <M c="#f2c230" h={hStop} />
            </mesh>
            <mesh position={[0, 0, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.05, 0.05, 0.04, 20]} />
              <M c="#d62828" h={hStop} glow="#ff4040" />
            </mesh>
          </group>
          {/* newel cladding under the handrail loop */}
          {[-1, 1].map((sd) => (
            <mesh key={sd} position={[i === 0 ? -0.7 : XE + 0.7, L.y + 0.12, sd * Z.handrail]}>
              <boxGeometry args={[0.5, 0.24, 0.04]} />
              <M c="#cfd6dc" metal={0.5} />
            </mesh>
          ))}
        </group>
      ))}
      {brushes}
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
      <mesh position={[0, C + 0.25 * e, 0]} scale={[1, e, 1]}>
        <cylinderGeometry args={[0.65, 0.7, 0.5, 40]} />
        <M c="#d5d9de" rough={0.7} />
      </mesh>
      <group position={[0, SHOW.y - 0.6 + 0.6 * e, 0]} rotation={[0, (t - 40) * 0.32, 0]} scale={[e, e, e]}>
        <group position={[PITCH / 2, -0.05, 0]}>
          <StepModel h={{ tread: hl("tread", t), riser: hl("riser", t), wheels: hl("wheels", t), body: hl("yellow", t) * 0.3 }} spin={t * 3} />
        </group>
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
