import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { COUNTER_Y, RACK_HIGH_Y, RACK_LOW_Y, TABLE_Y, browning, hash, keyed3, mat, pieBaking, stoveFlame } from "./anim";

const lerpColor = (a: string, b: string, t: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

const panMat = mat("#8d9298", 0.35, 0.7);
const steamMat = new THREE.MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, roughness: 1, depthWrite: false });
const potMat = mat("#7a1f1f", 0.4, 0.4);
const lidMat = mat("#a8adb2", 0.35, 0.7);
const cranberry = mat("#a0142b", 0.35);


/** Deterministic lumpy sphere: vertex noise comes from a hash of the position, never Math.random. */
const lumpy = (r: number, amp: number, seed: number) => {
  const g = new THREE.SphereGeometry(r, 40, 28);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 61 + seed) * Math.sin(y * 53 + seed * 2) * Math.sin(z * 47 + seed * 3) * 0.6 + Math.sin((x + z) * 29 + y * 17 + seed) * 0.4;
    const k = 1 + n * amp;
    p.setXYZ(i, x * k, y * k - (y < 0 ? 0 : 0), z * k);
  }
  g.computeVertexNormals();
  return g;
};
const torsoGeo = lumpy(0.15, 0.05, 1);
const breastGeo = lumpy(0.1, 0.045, 7);
const appleMat = mat("#8fb83a", 0.35);
const leafMat = new THREE.MeshStandardMaterial({ color: "#3f6b2a", roughness: 0.6, side: THREE.DoubleSide });
const apples: [number, number, number][] = [[-0.3, 0.12, 0.04], [-0.22, 0.2, 0.038], [-0.05, 0.22, 0.04], [0.12, 0.21, 0.038], [0.28, 0.14, 0.04], [0.3, -0.12, 0.038], [0.12, -0.21, 0.04], [-0.08, -0.22, 0.038], [-0.25, -0.18, 0.04], [-0.32, -0.02, 0.036]];
const leaves: [number, number, number][] = [[-0.27, 0.2, 0.5], [0.0, 0.17, 2.2], [0.2, 0.19, 1.0], [0.26, -0.2, 2.9], [-0.15, -0.2, 1.7], [-0.3, -0.12, 0.2]];
const twine = mat("#d9c9a0", 0.9);
const herbMat = mat("#4f7a32", 0.8);
const juice = new THREE.MeshStandardMaterial({ color: "#7a4a1a", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 });
const herbs: [number, number, number][] = [[-0.12, 0.03, 0.4], [-0.02, -0.04, 1.9], [0.07, 0.05, 1.1], [0.12, -0.03, 2.6], [-0.2, -0.02, 0.2], [0.0, 0.09, 0.9]];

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

/** Turkey path: counter -> lifted -> in front of the oven -> onto the lower rack -> out -> onto the table. */
export const turkeyPos = (frame: number) =>
  keyed3(frame, [
    [0, [-1.45, COUNTER_Y, 0.2]], [4300, [-1.45, COUNTER_Y, 0.2]],
    [4390, [-1.45, 0.72, 0.35]], [4490, [-0.45, -0.05, 1.0]], [4570, [0, RACK_LOW_Y + 0.012, 0.9]], [4720, [0, RACK_LOW_Y + 0.012, 0.0]],
    [7300, [0, RACK_LOW_Y + 0.012, 0.0]], [7420, [0, RACK_LOW_Y + 0.012, 0.95]], [7520, [0.9, 0.05, 1.05]],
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
    [7300, rack], [7400, [x, RACK_HIGH_Y + 0.03, 0.95]], [7500, [0.7, 0.2, 1.1]], [7620, [tbl[0], tbl[1] + 0.12, tbl[2]]], [7690, tbl],
  ]);
};

/** Turkey on a roasting pan. Origin = bottom of the pan. Colour follows `browning`. */
export const Turkey: React.FC<{ frame: number }> = ({ frame }) => {
  const b = browning(frame);
  const skin = lerpColor("#e8c3a0", "#c9741f", b);
  const dark = lerpColor("#dcae88", "#a9501a", b);
  const crisp = lerpColor("#d09a72", "#6e2d0c", b);
  const rough = 0.62 - 0.32 * b;
  const pos = turkeyPos(frame);
  const onTable = frame > 7650;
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
      <Part id="turkey">
        {/* torso: lumpy, slightly sagging body */}
        <mesh geometry={torsoGeo} position={[0, 0.125, 0]} scale={[1.5, 0.92, 1.05]}><meshPhysicalMaterial color={skin} roughness={rough} clearcoat={0.3 + 0.65 * b} clearcoatRoughness={0.45} /></mesh>
        {/* breast lobes either side of the keel */}
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={breastGeo} position={[-0.04, 0.21, s * 0.07]} scale={[1.35, 0.8, 0.85]} rotation={[s * 0.12, 0, -0.1]}>
            <meshPhysicalMaterial color={dark} roughness={rough} clearcoat={0.3 + 0.65 * b} clearcoatRoughness={0.5} />
          </mesh>
        ))}
        {/* crisp, darker ridge along the keel */}
        <mesh position={[-0.04, 0.262, 0]} scale={[1.9, 0.18, 0.28]}><sphereGeometry args={[0.1, 16, 10]} /><meshStandardMaterial color={crisp} roughness={0.7} /></mesh>
        {/* wings tucked against the sides, with folded tips */}
        {[-1, 1].map((s) => (
          <group key={s} position={[-0.03, 0.17, s * 0.165]} rotation={[s * 0.25, s * 0.15, -0.1]}>
            <mesh geometry={breastGeo} scale={[0.85, 0.36, 0.34]}><meshStandardMaterial color={crisp} roughness={0.6} /></mesh>
            <mesh position={[0.1, -0.015, s * 0.02]} scale={[0.6, 0.28, 0.3]} rotation={[0, s * 0.4, 0.2]}><sphereGeometry args={[0.07, 12, 8]} /><meshStandardMaterial color={crisp} roughness={0.65} /></mesh>
          </group>
        ))}
        {/* trussed drumsticks: meaty thigh, tapering shank, bone with foil cap */}
        {[-1, 1].map((s) => (
          <group key={s} position={[0.15, 0.1, s * 0.12]} rotation={[0, s * -0.55, 0.3]} scale={1.15}>
            <mesh position={[0.05, 0, 0]} scale={[1.45, 0.95, 0.95]}><sphereGeometry args={[0.062, 16, 12]} /><meshPhysicalMaterial color={dark} roughness={rough} clearcoat={0.7 * b + 0.2} /></mesh>
            <mesh position={[0.16, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><cylinderGeometry args={[0.016, 0.034, 0.15, 12]} /><meshStandardMaterial color={skin} roughness={0.55} /></mesh>
            <mesh position={[0.235, 0, 0]} scale={[1, 0.9, 0.9]}><sphereGeometry args={[0.021, 10, 8]} /><meshStandardMaterial color="#f1e6cf" roughness={0.5} /></mesh>
            <mesh position={[0.255, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><cylinderGeometry args={[0.02, 0.016, 0.03, 10]} /><meshStandardMaterial color="#d7dade" roughness={0.25} metalness={0.8} /></mesh>
          </group>
        ))}
        {/* butcher's twine over the legs */}
        <mesh material={twine} position={[0.2, 0.065, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.1, 0.004, 6, 24, Math.PI]} /></mesh>
        {/* neck end / cavity */}
        <mesh position={[-0.235, 0.12, 0]} scale={[0.55, 0.9, 1]}><sphereGeometry args={[0.075, 14, 10]} /><meshStandardMaterial color={dark} roughness={0.6} /></mesh>
        {/* herb sprigs and butter melting on top */}
        {herbs.map(([x, z, r], i) => (
          <mesh key={i} material={herbMat} position={[x, 0.268 - Math.abs(z) * 0.1, z]} rotation={[0.3, r, 0.2]} scale={[1, 0.18, 0.45]}><sphereGeometry args={[0.014, 8, 6]} /></mesh>
        ))}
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
            </group>
          </Part>
        );
      })}
    </>
  );
};

/** Cranberry sauce / gravy pot simmering on the back-right burner. */
export const GravyPot: React.FC<{ frame: number }> = ({ frame }) => {
  const heat = stoveFlame(frame);
  const lidLift = heat > 0.1 ? Math.sin(frame * 0.4) * 0.002 * heat : 0;
  return (
    <Part id="gravy-pot">
      <group position={[0.19, COUNTER_Y + 0.085, -0.15]}>
        <mesh material={potMat} position={[0, 0.05, 0]}><cylinderGeometry args={[0.085, 0.08, 0.1, 24]} /></mesh>
        <mesh material={lidMat} position={[0, 0.105 + lidLift, 0]}><cylinderGeometry args={[0.088, 0.088, 0.008, 24]} /></mesh>
        <mesh material={black2} position={[0, 0.118 + lidLift, 0]}><sphereGeometry args={[0.012, 8, 8]} /></mesh>
        <mesh material={black2} position={[-0.115, 0.07, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.06, 8]} /></mesh>
        <mesh material={black2} position={[0.115, 0.07, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.06, 8]} /></mesh>
        <group position={[0, 0.11, 0]}><Steam frame={frame} amount={heat} n={6} radius={0.04} height={0.3} seed={9} /></group>
      </group>
    </Part>
  );
};
const black2 = mat("#1e1e1f", 0.5);

/** Bowl of cranberry sauce for the table. */
export const CranberryBowl: React.FC = () => (
  <Part id="cranberry-bowl">
    <group position={[2.55, TABLE_Y + 0.045, 0.1]}>
      <mesh material={mat("#f1eadb", 0.4)} position={[0, 0, 0]}><cylinderGeometry args={[0.1, 0.06, 0.07, 20]} /></mesh>
      <mesh material={cranberry} position={[0, 0.036, 0]}><cylinderGeometry args={[0.09, 0.09, 0.006, 20]} /></mesh>
    </group>
  </Part>
);
