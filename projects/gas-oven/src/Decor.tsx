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

const tableGlass = new THREE.MeshStandardMaterial({ color: "#e8f4ff", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
const tableWater = new THREE.MeshStandardMaterial({ color: "#bfe3f7", roughness: 0.05, transparent: true, opacity: 0.4, depthWrite: false });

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

/** Wicker horn of plenty: a tapering woven tube curling up at the tip, spilling fruit, grapes, a mini pumpkin, corn and leaves. */
const HORN: { p: [number, number]; r: number }[] = Array.from({ length: 13 }, (_, i) => {
  const t = i / 12;
  return { p: [0.26 - 0.5 * t, 0.075 + 0.04 * t + 0.2 * t * t * t] as [number, number], r: 0.125 * (1 - t) + 0.014 };
});
const wickerA = new THREE.MeshStandardMaterial({ color: "#b98a4b", roughness: 0.95, side: THREE.DoubleSide });
const wickerB = new THREE.MeshStandardMaterial({ color: "#8f6532", roughness: 0.95, side: THREE.DoubleSide });
const GRAPES: [number, number, number][] = Array.from({ length: 11 }, (_, i) => [0.3 + (i % 4) * 0.026 - (i > 6 ? 0.013 : 0), 0.02 + Math.floor(i / 4) * -0.004 + (i % 3) * 0.004, 0.02 + (i % 3) * 0.024 + Math.floor(i / 4) * 0.02]);

export const Cornucopia: React.FC = () => (
  <Part id="cornucopia">
    <group position={[2.48, TABLE_Y + 0.012, 0.42]} rotation={[0, -0.35, 0]} scale={0.55}>
      <group position={[0, 0.0, 0]}>
        {HORN.slice(0, -1).map((h, i) => {
          const n = HORN[i + 1];
          const dx = n.p[0] - h.p[0], dy = n.p[1] - h.p[1], L = Math.hypot(dx, dy);
          const ang = Math.atan2(-dx, dy);
          return (
            <group key={i}>
              <mesh material={i % 2 ? wickerA : wickerB} position={[(h.p[0] + n.p[0]) / 2, (h.p[1] + n.p[1]) / 2, 0]} rotation={[0, 0, ang]}>
                <cylinderGeometry args={[n.r, h.r, L, 20, 1, true]} />
              </mesh>
              {/* woven band at each joint */}
              <group position={[h.p[0], h.p[1], 0]} rotation={[0, 0, ang]}>
                <mesh material={i % 2 ? wickerB : wickerA} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[h.r, 0.006, 6, 20]} /></mesh>
              </group>
            </group>
          );
        })}
        {/* rim of the mouth */}
        <group position={[HORN[0].p[0], HORN[0].p[1], 0]} rotation={[0, 0, Math.atan2(-(HORN[1].p[0] - HORN[0].p[0]), HORN[1].p[1] - HORN[0].p[1])]}>
          <mesh material={wickerA} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.125, 0.011, 8, 24]} /></mesh>
        </group>
        {/* dark inside, so the horn reads as hollow */}
        <mesh material={mat("#3a2810", 1)} position={[0.22, 0.078, 0]} rotation={[0, Math.PI / 2, 0]}><circleGeometry args={[0.11, 20]} /></mesh>
      </group>
      {/* harvest spilling out of the mouth */}
      <mesh material={mat("#c0392b", 0.35, 0.05)} position={[0.25, 0.1, 0.05]}><sphereGeometry args={[0.05, 16, 12]} /></mesh>
      <mesh material={mat("#d63d2e", 0.35, 0.05)} position={[0.33, 0.045, -0.07]}><sphereGeometry args={[0.045, 16, 12]} /></mesh>
      <mesh material={mat("#e58a1f", 0.55)} position={[0.3, 0.115, -0.04]}><sphereGeometry args={[0.044, 16, 12]} /></mesh>
      <mesh material={mat("#c8d24a", 0.45)} position={[0.4, 0.04, 0.05]} scale={[1, 1.25, 1]}><sphereGeometry args={[0.035, 14, 12]} /></mesh>
      <mesh material={mat("#c8d24a", 0.45)} position={[0.4, 0.075, 0.05]}><sphereGeometry args={[0.022, 12, 10]} /></mesh>
      <mesh material={mat("#d9631a", 0.6)} position={[0.22, 0.06, -0.09]} scale={[1, 0.8, 1]}><sphereGeometry args={[0.04, 14, 10]} /></mesh>
      <mesh material={mat("#6c9a2e", 0.6)} position={[0.22, 0.095, -0.09]}><cylinderGeometry args={[0.005, 0.007, 0.018, 6]} /></mesh>
      {/* grape cluster */}
      {GRAPES.map(([x, y, z], i) => (
        <mesh key={i} material={mat("#5a2a7a", 0.3, 0.05)} position={[x + 0.12, y + 0.02, z]}><sphereGeometry args={[0.013, 10, 8]} /></mesh>
      ))}
      {/* corn cob and autumn leaves */}
      <mesh material={mat("#e1b030", 0.5)} position={[0.45, 0.018, -0.02]} rotation={[0, 0.5, Math.PI / 2]}><cylinderGeometry args={[0.018, 0.016, 0.12, 10]} /></mesh>
      {[["#b5471d", 0.5, 0.012, 0.1, 0.4], ["#d9a21b", 0.52, 0.008, -0.12, -0.5], ["#8c3b17", 0.36, 0.01, 0.13, 1.1]].map(([c, x, y, z, a], i) => (
        <mesh key={i} material={mat(c as string, 0.8)} position={[x as number, y as number, z as number]} rotation={[-Math.PI / 2, 0, a as number]} scale={[1.6, 1, 1]}><circleGeometry args={[0.03, 6]} /></mesh>
      ))}
    </group>
  </Part>
);

/** A full place setting: gold charger, plate with a rim and a well, folded napkin, fork, knife, spoon and a glass. */
export const Plates: React.FC = () => (
  <Part id="dinner-plates">
    {[0, 1, 2, 3].map((i) => (
      <group key={i} position={[1.4 + i * 0.5, TABLE_Y + 0.013, 0.1 + (i % 2) * 0.05]}>
        {/* charger plate + dinner plate (rim ring and darker well) */}
        <mesh material={mat("#c8a050", 0.3, 0.7)} position={[0, 0.002, 0]}><cylinderGeometry args={[0.135, 0.125, 0.006, 32]} /></mesh>
        <mesh material={mat("#f6f2ea", 0.2)} position={[0, 0.01, 0]}><cylinderGeometry args={[0.11, 0.085, 0.012, 32]} /></mesh>
        <mesh material={mat("#fbf8f1", 0.15)} position={[0, 0.0165, 0]}><cylinderGeometry args={[0.072, 0.072, 0.002, 32]} /></mesh>
        <mesh material={mat("#c8a050", 0.35, 0.7)} position={[0, 0.0175, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.1, 0.0016, 6, 40]} /></mesh>
        {/* napkin folded in a rectangle under the fork, with a ribbon band */}
        <mesh material={mat(["#b5471d", "#6c7a3a", "#b5471d", "#6c7a3a"][i], 0.9)} position={[-0.2, 0.004, 0.0]} rotation={[0, 0.06, 0]}><boxGeometry args={[0.075, 0.006, 0.15]} /></mesh>
        <mesh material={mat("#e8d9b0", 0.8)} position={[-0.2, 0.0085, 0.0]} rotation={[0, 0.06, 0]}><boxGeometry args={[0.077, 0.002, 0.016]} /></mesh>
        {/* fork on the napkin: handle plus four tines */}
        <group position={[-0.2, 0.0105, 0]}>
          <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[0, 0, 0.015]}><boxGeometry args={[0.008, 0.002, 0.1]} /></mesh>
          {[-0.009, -0.003, 0.003, 0.009].map((x) => <mesh key={x} material={mat("#cfd3d8", 0.25, 0.9)} position={[x, 0, -0.05]}><boxGeometry args={[0.0018, 0.002, 0.03]} /></mesh>)}
        </group>
        {/* knife (blade towards the plate) and spoon on the right */}
        <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[0.17, 0.0065, 0.01]}><boxGeometry args={[0.009, 0.002, 0.16]} /></mesh>
        <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[0.195, 0.0065, 0.01]}><boxGeometry args={[0.007, 0.002, 0.11]} /></mesh>
        <mesh material={mat("#cfd3d8", 0.25, 0.9)} position={[0.195, 0.0065, -0.075]} scale={[1, 0.3, 1.4]}><sphereGeometry args={[0.014, 12, 8]} /></mesh>
        {/* water glass: thin transparent tumbler with a little water */}
        <group position={[0.1, 0.0, -0.19]}>
          <mesh material={tableGlass} position={[0, 0.045, 0]}><cylinderGeometry args={[0.032, 0.026, 0.09, 20, 1, true]} /></mesh>
          <mesh material={tableWater} position={[0, 0.026, 0]}><cylinderGeometry args={[0.029, 0.026, 0.05, 20]} /></mesh>
        </group>
      </group>
    ))}
  </Part>
);

export const Candles: React.FC<{ frame: number }> = ({ frame }) => (
  <Part id="candles">
    {[1.75, 2.35].map((x, i) => {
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

const wrMoss = mat("#56622a", 0.95);
const wrPetal = [mat("#e4661a", 0.7), mat("#d4541a", 0.7), mat("#f07f2a", 0.7)].map((m) => { m.side = THREE.DoubleSide; return m; });
const wrOlive = mat("#8c8c3e", 0.8);
const wrOliveLeaf = mat("#7d8038", 0.8);
wrOliveLeaf.side = THREE.DoubleSide;
const wrCone = [mat("#6e4a30", 0.9), mat("#573a22", 0.9)];
const wrBerry = mat("#d4301f", 0.3);
const wrBlue = mat("#1c2438", 0.3);
const wrStraw = mat("#f6eed8", 0.9);
const wrPink = mat("#a24570", 0.75);
const wrStem = mat("#4b3a22", 0.9);
const wrPetalGeo = new THREE.SphereGeometry(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
const wrConeGeo = new THREE.IcosahedronGeometry(0.05, 1);

/** Autumn wreath (like the reference photo): dense ring with an open centre of moss, curled orange
 *  petals, olive leaves, pine cones, four small pumpkins, straw flowers and berries. */
export const Wreath: React.FC = () => {
  const RC = 0.19; // ring centre radius
  const HW = 0.1; // ring half width
  const deg = (d: number) => (d * Math.PI) / 180;
  // position on the ring: angle, radial offset (-1..1), returns x,y,z with a rounded cross-section
  const pos = (a: number, o: number, lift = 0): [number, number, number] => {
    const r = RC + o * HW;
    return [Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(Math.max(0, 1 - o * o)) * 0.06 + lift];
  };
  const special: { a: number; kind: "pink" | "olive" | "straw" | "cone"; o: number }[] = [
    { a: deg(85), kind: "pink", o: 0.1 }, { a: deg(-12), kind: "olive", o: 0.05 },
    { a: deg(-95), kind: "pink", o: 0.0 }, { a: deg(172), kind: "olive", o: 0.1 },
    { a: deg(62), kind: "straw", o: 0.2 }, { a: deg(-28), kind: "straw", o: -0.5 },
    { a: deg(-135), kind: "straw", o: -0.3 }, { a: deg(150), kind: "straw", o: 0.45 }, { a: deg(205), kind: "straw", o: -0.2 },
    { a: deg(120), kind: "cone", o: 0.0 }, { a: deg(40), kind: "cone", o: 0.2 }, { a: deg(190), kind: "cone", o: -0.1 },
    { a: deg(228), kind: "cone", o: 0.3 }, { a: deg(-55), kind: "cone", o: -0.1 }, { a: deg(8), kind: "cone", o: 0.5 },
    { a: deg(-80), kind: "cone", o: -0.45 }, { a: deg(100), kind: "cone", o: -0.6 },
  ];
  return (
    <Part id="autumn-wreath">
      {/* wall piece beside the range hood so the hood does not hide it */}
      <group position={[0.78, 1.0, -0.56]} scale={1.0}>
        <mesh material={wrMoss}><torusGeometry args={[RC, HW * 0.8, 10, 40]} /></mesh>
        {/* hanging string */}
        <mesh material={wrStem} position={[0, RC + HW + 0.04, 0.02]}><cylinderGeometry args={[0.003, 0.003, 0.08, 4]} /></mesh>
        {/* olive curled leaves */}
        {Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2 + 0.2;
          const o = (hash(i + 5) - 0.5) * 1.6;
          return <mesh key={`o${i}`} geometry={wrPetalGeo} material={wrOliveLeaf} position={pos(a, o, 0.01)}
            rotation={[-Math.PI / 2 + (hash(i) - 0.5) * 1.4, 0, a + hash(i + 9) * 3]} scale={0.8} />;
        })}
        {/* orange curled petals */}
        {Array.from({ length: 52 }, (_, i) => {
          const a = (i / 52) * Math.PI * 2 + hash(i + 2) * 0.1;
          const o = (hash(i + 50) - 0.5) * 1.8;
          return <mesh key={`p${i}`} geometry={wrPetalGeo} material={wrPetal[i % 3]} position={pos(a, o, 0.015 + hash(i + 3) * 0.02)}
            rotation={[-Math.PI / 2 + (hash(i + 7) - 0.5) * 1.6, (hash(i + 11) - 0.5) * 1.0, a + hash(i + 13) * 6]}
            scale={0.85 + hash(i + 17) * 0.4} />;
        })}
        {/* moss tufts filling the gaps */}
        {Array.from({ length: 22 }, (_, i) => (
          <mesh key={`m${i}`} material={wrMoss} position={pos((i / 22) * Math.PI * 2 + 0.1, (hash(i + 90) - 0.5) * 2, 0.045)}>
            <sphereGeometry args={[0.02, 6, 6]} />
          </mesh>
        ))}
        {/* pumpkins, straw flowers, cones */}
        {special.map((sp, i) => {
          if (sp.kind === "pink" || sp.kind === "olive") {
            return (
              <group key={`s${i}`} position={pos(sp.a, sp.o, 0.035)}>
                <mesh material={sp.kind === "pink" ? wrPink : wrOlive} scale={[1, 0.85, 0.65]}><sphereGeometry args={[0.052, 14, 10]} /></mesh>
                <mesh material={wrStem} position={[0, 0, 0.032]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.007, 0.01, 0.02, 6]} /></mesh>
              </group>
            );
          }
          if (sp.kind === "straw") {
            return (
              <group key={`s${i}`} position={pos(sp.a, sp.o, 0.05)}>
                <mesh material={wrStraw} scale={[1, 1, 0.55]}><sphereGeometry args={[0.025, 10, 8]} /></mesh>
                {Array.from({ length: 10 }, (_, k) => {
                  const t = (k / 10) * Math.PI * 2;
                  return <mesh key={k} material={wrStraw} position={[Math.cos(t) * 0.03, Math.sin(t) * 0.03, 0]} rotation={[0, 0, t - Math.PI / 2]}><boxGeometry args={[0.006, 0.022, 0.004]} /></mesh>;
                })}
              </group>
            );
          }
          return <mesh key={`s${i}`} geometry={wrConeGeo} material={wrCone[i % 2]} position={pos(sp.a, sp.o, 0.045)}
            rotation={[0, 0, sp.a]} scale={[1.0, 0.75, 0.7]} />;
        })}
        {/* berries: red clusters, a few dark blue */}
        {Array.from({ length: 22 }, (_, i) => {
          const a = (i / 22) * Math.PI * 2 + 0.3;
          return <mesh key={`b${i}`} material={i % 5 === 4 ? wrBlue : wrBerry} position={pos(a, (hash(i + 70) - 0.5) * 1.8, 0.075)}>
            <sphereGeometry args={[0.013, 8, 8]} />
          </mesh>;
        })}
      </group>
    </Part>
  );
};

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
      const z = 1.02 + hash(i + 20) * 1.0;
      return (
        <mesh key={i} geometry={leafGeo} material={leafColors[i % 4]} position={[x, y, z]}
          rotation={[frame * 0.02 + i, frame * 0.025 + i * 2, frame * 0.015]} />
      );
    })}
  </Part>
);
