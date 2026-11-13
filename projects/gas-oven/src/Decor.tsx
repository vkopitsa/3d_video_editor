import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { COUNTER_Y, FLOOR_Y, TABLE_Y, clamp01, hash, keyed, mat } from "./anim";
import { ROOM, wallPaint } from "./Room";

const floorMat = mat("#7a5232", 0.55);
const cabinetMat = mat("#7b4a2a", 0.7);
const counterTopMat = mat("#d8d2c6", 0.4);
const clothMat = mat("#a8431d", 0.9);
const runnerMat = mat("#e8c46a", 0.9);
const leafColors = ["#c0392b", "#e67e22", "#f1c40f", "#8e4a1b"].map((c) => mat(c, 0.7));
leafColors.forEach((m) => { m.side = THREE.DoubleSide; });
const leafGeo = new THREE.CircleGeometry(0.05, 5);
const lightMat = mat("#ffe3a0", 0.4, 0, "#ffcf70", 2);

const Pumpkin: React.FC<{ id?: string; p: [number, number, number]; r?: number; color?: string }> = ({ p, r = 0.12, color = "#e8741a" }) => (
  <group position={p}>
    <mesh material={mat(color, 0.55)} position={[0, r * 0.8, 0]} scale={[1, 0.8, 1]}><sphereGeometry args={[r, 18, 14]} /></mesh>
    {[-0.5, 0, 0.5].map((a) => (
      <mesh key={a} material={mat(color, 0.55)} position={[Math.sin(a) * r * 0.45, r * 0.8, Math.cos(a) * r * 0.45]} scale={[0.5, 0.78, 0.5]}><sphereGeometry args={[r, 12, 10]} /></mesh>
    ))}
    <mesh material={mat("#4b6b2a", 0.8)} position={[0, r * 1.55, 0]} rotation={[0, 0, 0.2]}><cylinderGeometry args={[r * 0.1, r * 0.17, r * 0.35, 8]} /></mesh>
  </group>
);

/** Back wall and floor, sized to the room shell in Room.tsx. */
const RW = ROOM.xr - ROOM.xl, RX = (ROOM.xl + ROOM.xr) / 2;
const FD = ROOM.zf - ROOM.zb, FZ = (ROOM.zb + ROOM.zf) / 2;
const PLANKS = Math.ceil(RW / 0.2);

export const Room: React.FC = () => (
  <>
    <Part id="kitchen-wall">
      <mesh material={wallPaint} position={[RX, (ROOM.top + FLOOR_Y) / 2, -0.62]} userData={{ noShadow: true }}><boxGeometry args={[RW, ROOM.top - FLOOR_Y, 0.04]} /></mesh>
      <mesh material={mat("#7b4a2a", 0.7)} position={[RX, FLOOR_Y + 0.4, -0.58]}><boxGeometry args={[RW, 0.8, 0.02]} /></mesh>
    </Part>
    <Part id="kitchen-floor">
      <mesh material={floorMat} position={[RX, FLOOR_Y - 0.02, FZ]} userData={{ noShadow: true }}><boxGeometry args={[RW, 0.04, FD]} /></mesh>
      {/* 20 cm oak planks running away from the camera */}
      {Array.from({ length: PLANKS }, (_, i) => (
        <mesh key={i} material={mat("#4a2f1a", 0.7)} position={[ROOM.xl + (i + 1) * 0.2, FLOOR_Y + 0.001, FZ]}><boxGeometry args={[0.008, 0.002, FD]} /></mesh>
      ))}
    </Part>
  </>
);

export const Furniture: React.FC = () => (
  <>
    <Part id="counter-left">
      {/* base cabinet row to the left of the oven */}
      <mesh material={cabinetMat} position={[-1.65, (FLOOR_Y + COUNTER_Y) / 2 - 0.02, 0]}><boxGeometry args={[2.5, 0.88, 0.7]} /></mesh>
      <mesh material={counterTopMat} position={[-1.65, COUNTER_Y - 0.01, 0.02]}><boxGeometry args={[2.5, 0.04, 0.74]} /></mesh>
      {[-2.5, -1.9, -1.3, -0.7].map((x) => (
        <mesh key={x} material={brassKnob} position={[x + 0.05, 0.25, 0.36]}><sphereGeometry args={[0.018, 8, 8]} /></mesh>
      ))}
    </Part>
    <Part id="upper-cabinets">
      <mesh material={cabinetMat} position={[-1.65, 1.5, -0.42]}><boxGeometry args={[2.5, 0.7, 0.34]} /></mesh>
    </Part>
    <Part id="range-hood">
      <mesh material={mat("#9fa3a8", 0.4, 0.5)} position={[0, 1.25, -0.4]}><boxGeometry args={[0.85, 0.12, 0.45]} /></mesh>
      <mesh material={mat("#9fa3a8", 0.4, 0.5)} position={[0, (1.31 + ROOM.top) / 2, -0.5]}><boxGeometry args={[0.35, ROOM.top - 1.31, 0.2]} /></mesh>
    </Part>
    <Part id="dining-table">
      <mesh material={mat("#6a4126", 0.6)} position={[2.05, TABLE_Y - 0.02, 0.4]}><boxGeometry args={[2.2, 0.05, 1.1]} /></mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], k) => (
        <mesh key={k} material={mat("#6a4126", 0.6)} position={[2.05 + sx * 1.0, (FLOOR_Y + TABLE_Y) / 2 - 0.02, 0.4 + sz * 0.48]}><boxGeometry args={[0.07, 0.72, 0.07]} /></mesh>
      ))}
    </Part>
    <Part id="tablecloth">
      <mesh material={clothMat} position={[2.05, TABLE_Y + 0.005, 0.4]}><boxGeometry args={[2.3, 0.012, 1.2]} /></mesh>
      <mesh material={runnerMat} position={[2.05, TABLE_Y + 0.013, 0.4]}><boxGeometry args={[2.3, 0.004, 0.3]} /></mesh>
    </Part>
  </>
);
const brassKnob = mat("#b58a3c", 0.4, 0.8);

export const Window: React.FC<{ frame: number }> = ({ frame }) => {
  // The sky goes from afternoon to dusk across the five minutes.
  const dusk = keyed(frame, [[0, 0], [9000, 1]]);
  const sky = new THREE.Color("#9fd0f0").lerp(new THREE.Color("#2a2f5a"), dusk);
  return (
    <Part id="window">
      <mesh position={[3.4, 1.4, -0.58]}><planeGeometry args={[1.5, 1.6]} /><meshBasicMaterial color={sky} /></mesh>
      {[[0, 0.82, 1.6, 0.08], [0, -0.82, 1.6, 0.08], [-0.78, 0, 0.08, 1.7], [0.78, 0, 0.08, 1.7], [0, 0, 0.05, 1.6], [0, 0, 1.5, 0.05]].map(([x, y, w, h], i) => (
        <mesh key={i} material={mat("#f4efe6", 0.6)} position={[3.4 + x, 1.4 + y, -0.55]}><boxGeometry args={[w, h, 0.05]} /></mesh>
      ))}
    </Part>
  );
};

export const Pumpkins: React.FC = () => (
  <>
    <Part id="pumpkin-counter"><Pumpkin p={[-2.3, COUNTER_Y + 0.01, 0.05]} r={0.17} /></Part>
    <Part id="pumpkin-small"><Pumpkin p={[-2.62, COUNTER_Y + 0.01, 0.15]} r={0.1} color="#f0a030" /></Part>
    <Part id="pumpkin-white"><Pumpkin p={[-1.95, COUNTER_Y + 0.01, -0.15]} r={0.1} color="#efe6d2" /></Part>
    <Part id="pumpkin-table"><Pumpkin p={[2.9, TABLE_Y + 0.012, 0.6]} r={0.13} /></Part>
    <Part id="pumpkin-floor"><Pumpkin p={[-0.85, FLOOR_Y, 0.9]} r={0.26} /></Part>
    <Part id="pumpkin-floor-2"><Pumpkin p={[-1.25, FLOOR_Y, 1.0]} r={0.16} color="#d9631a" /></Part>
  </>
);

export const Corn: React.FC = () => (
  <Part id="indian-corn">
    {[0, 1, 2].map((i) => (
      <group key={i} position={[-0.7 - i * 0.07, COUNTER_Y + 0.02, 0.2 + i * 0.03]} rotation={[Math.PI / 2 - 0.15 * i, 0.4 * i, 0.15]}>
        <mesh><cylinderGeometry args={[0.025, 0.03, 0.2, 10]} /><meshStandardMaterial color={["#e1b030", "#8e2a2a", "#4a2c6a"][i]} roughness={0.5} /></mesh>
        <mesh material={mat("#c9b27a", 0.9)} position={[0, -0.12, 0]}><coneGeometry args={[0.035, 0.1, 8]} /></mesh>
      </group>
    ))}
  </Part>
);

export const Cornucopia: React.FC = () => (
  <Part id="cornucopia">
    <group position={[2.2, TABLE_Y + 0.07, 0.35]} rotation={[0, -0.3, 0]}>
      <mesh material={mat("#b88a4a", 0.9)} rotation={[0, 0, Math.PI / 2 + 0.2]} position={[0.1, 0.02, 0]}><coneGeometry args={[0.13, 0.5, 14, 1, true]} /></mesh>
      <mesh material={mat("#b88a4a", 0.9)} position={[-0.17, 0.12, 0]} rotation={[0, 0, -0.2]}><torusGeometry args={[0.08, 0.025, 8, 14]} /></mesh>
      {[["#c0392b", 0.1, 0.07], ["#f1c40f", 0.13, 0.1], ["#e67e22", 0.18, 0.04], ["#7d3c98", 0.22, 0.12], ["#6c9a2e", 0.28, 0.06]].map(([c, x, y], i) => (
        <mesh key={i} material={mat(c as string, 0.5)} position={[(x as number) + 0.1, y as number, (i - 2) * 0.03]}><sphereGeometry args={[0.045, 12, 10]} /></mesh>
      ))}
    </group>
  </Part>
);

export const Plates: React.FC = () => (
  <Part id="dinner-plates">
    {[0, 1, 2, 3].map((i) => (
      <group key={i} position={[1.4 + i * 0.5, TABLE_Y + 0.016, 0.1 + (i % 2) * 0.05]}>
        <mesh material={mat("#f4efe6", 0.3)}><cylinderGeometry args={[0.11, 0.09, 0.015, 24]} /></mesh>
        <mesh material={mat("#c8a050", 0.4, 0.7)} position={[0.15, 0, 0.0]}><boxGeometry args={[0.01, 0.006, 0.12]} /></mesh>
      </group>
    ))}
  </Part>
);

export const Candles: React.FC<{ frame: number }> = ({ frame }) => (
  <Part id="candles">
    {[1.75, 2.55].map((x, i) => {
      const flick = 0.8 + 0.2 * Math.sin(frame * 0.7 + i * 2) * Math.cos(frame * 0.31 + i);
      return (
        <group key={x} position={[x, TABLE_Y + 0.012, 0.8]}>
          <mesh material={mat("#f5e9cf", 0.7)} position={[0, 0.09, 0]}><cylinderGeometry args={[0.02, 0.02, 0.18, 12]} /></mesh>
          <mesh position={[0, 0.2, 0]} scale={[1, flick * 1.4, 1]} material={mat("#ffcf5a", 0.5, 0, "#ffb02a", 3)}><sphereGeometry args={[0.013, 8, 8]} /></mesh>
          <pointLight position={[0, 0.25, 0]} color="#ffb870" intensity={0.5 * flick} distance={1.4} />
        </group>
      );
    })}
  </Part>
);

export const Wreath: React.FC = () => (
  <Part id="autumn-wreath">
    <group position={[0.0, 1.0, -0.58]}>
      <mesh material={mat("#6b4a22", 0.9)}><torusGeometry args={[0.22, 0.04, 8, 28]} /></mesh>
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        return <mesh key={i} material={leafColors[i % 4]} position={[Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.04]}><sphereGeometry args={[0.04, 8, 8]} /></mesh>;
      })}
      <mesh material={mat("#8a1f1f", 0.7)} position={[0, -0.22, 0.05]} scale={[1, 0.6, 0.4]}><sphereGeometry args={[0.07, 10, 8]} /></mesh>
    </group>
  </Part>
);

/** Bunting of felt pennants strung across the wall, swaying gently. */
export const Garland: React.FC<{ frame: number }> = ({ frame }) => (
  <Part id="leaf-garland">
    {Array.from({ length: 24 }, (_, i) => {
      const x = -3.4 + i * 0.22;
      const y = 2.0 - Math.sin((i / 23) * Math.PI) * -0.2 - 0.0;
      const sway = Math.sin(frame * 0.04 + i * 0.7) * 0.05;
      return (
        <mesh key={i} material={leafColors[i % 4]} position={[x, y - 0.1, -0.56]} rotation={[0, 0, Math.PI + sway]}>
          <coneGeometry args={[0.08, 0.2, 3]} />
        </mesh>
      );
    })}
    <mesh material={mat("#5a3a22", 0.9)} position={[0, 2.0 + 0.03, -0.57]}><boxGeometry args={[5.4, 0.012, 0.012]} /></mesh>
  </Part>
);

/** String lights along the top shelf; they twinkle harder in the finale. */
export const FairyLights: React.FC<{ frame: number }> = ({ frame }) => {
  const finale = clamp01((frame - 8300) / 300);
  return (
    <Part id="fairy-lights">
      {Array.from({ length: 28 }, (_, i) => {
        const tw = 0.6 + 0.4 * Math.sin(frame * (0.05 + finale * 0.1) + hash(i) * 6);
        return (
          <mesh key={i} position={[-3.6 + i * 0.27, 2.55 - Math.sin((i % 7) / 6 * Math.PI) * 0.12, -0.56]}
            material={i % 2 ? lightMat : mat("#ff9a5a", 0.4, 0, "#ff7a2a", 1.2 + 1.8 * tw)} scale={0.6 + 0.4 * tw}>
            <sphereGeometry args={[0.025, 8, 8]} />
          </mesh>
        );
      })}
    </Part>
  );
};

/** Leaves drifting down in front of the scene: deterministic from the frame. */
export const FallingLeaves: React.FC<{ frame: number }> = ({ frame }) => (
  <Part id="falling-leaves">
    {Array.from({ length: 36 }, (_, i) => {
      const speed = 0.0035 + hash(i + 40) * 0.003;
      const life = (frame * speed + hash(i)) % 1;
      const y = 3.2 - life * 3.7;
      const x = -3 + hash(i + 10) * 6 + Math.sin(frame * 0.03 + i) * 0.35;
      const z = 0.6 + hash(i + 20) * 1.4;
      return (
        <mesh key={i} geometry={leafGeo} material={leafColors[i % 4]} position={[x, y, z]}
          rotation={[frame * 0.02 + i, frame * 0.025 + i * 2, frame * 0.015]} />
      );
    })}
  </Part>
);
