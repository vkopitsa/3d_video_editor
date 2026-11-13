import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { COUNTER_Y, FLOOR_Y, TABLE_Y, mat } from "./anim";

type V3 = [number, number, number];

const tile = mat("#f1ede4", 0.25);
const grout = mat("#b9b2a2", 0.9);
const steelM = mat("#b9bdc2", 0.3, 0.8);
const darkM = mat("#2b2d30", 0.5, 0.3);
const doorM = mat("#8a5632", 0.6);
const seamM = mat("#3e2412", 0.9);
const panelM = mat("#7b4a2a", 0.7);
const brass = mat("#b58a3c", 0.4, 0.8);
const woodM = mat("#a9743f", 0.6);
const fridgeM = mat("#d9dcdf", 0.25, 0.6);
const rugM = mat("#7a2e22", 0.95);
const rugStripe = mat("#e8c46a", 0.95);
const potM = mat("#2a2a2c", 0.4, 0.6);
const copperM = mat("#b8693a", 0.35, 0.85);
const glassM = mat("#cfe3e8", 0.15);
const lampM = mat("#fff0c8", 0.4, 0, "#ffd890", 1.6);

const Box: React.FC<{ p: V3; s: V3; m: THREE.Material }> = ({ p, s, m }) => (
  <mesh material={m} position={p}><boxGeometry args={s} /></mesh>
);

/** Subway-tile backsplash between the counters and the wall cabinets. */
export const Backsplash: React.FC = () => {
  const x0 = -2.9, x1 = 1.0, y0 = COUNTER_Y, y1 = 1.15, z = -0.595;
  const w = x1 - x0, h = y1 - y0;
  const rows = Math.round(h / 0.075);
  const cols = Math.round(w / 0.15);
  return (
    <Part id="backsplash">
      <Box p={[(x0 + x1) / 2, (y0 + y1) / 2, z]} s={[w, h, 0.012]} m={tile} />
      {Array.from({ length: rows + 1 }, (_, i) => (
        <Box key={`r${i}`} p={[(x0 + x1) / 2, y0 + (i * h) / rows, z + 0.007]} s={[w, 0.004, 0.002]} m={grout} />
      ))}
      {Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols + 1 }, (_, c) => (
          <Box key={`c${r}-${c}`} p={[x0 + (c + (r % 2 ? 0.5 : 0)) * (w / cols), y0 + ((r + 0.5) * h) / rows, z + 0.007]} s={[0.004, h / rows, 0.002]} m={grout} />
        )),
      )}
    </Part>
  );
};

/** Cabinet doors, drawers and handles on the existing base and wall cabinets. */
export const CabinetDoors: React.FC = () => (
  <Part id="cabinet-doors">
    {/* base cabinets: 4 bays, fitted between the floor and the countertop */}
    {[-2.58, -1.96, -1.34, -0.72].map((x) => (
      <group key={x}>
        <Box p={[x, -0.02, 0.356]} s={[0.56, 0.8, 0.012]} m={doorM} />
        <Box p={[x, -0.02, 0.364]} s={[0.46, 0.7, 0.006]} m={panelM} />
        <Box p={[x, 0.3, 0.366]} s={[0.1, 0.012, 0.014]} m={brass} />
      </group>
    ))}
    {/* wall cabinets: glass-free doors with handles */}
    {[-2.4, -1.65, -0.9].map((x) => (
      <group key={`u${x}`}>
        <Box p={[x, 1.5, -0.245]} s={[0.72, 0.64, 0.012]} m={doorM} />
        <Box p={[x, 1.5, -0.238]} s={[0.6, 0.52, 0.006]} m={panelM} />
        <Box p={[x + 0.27, 1.32, -0.225]} s={[0.012, 0.1, 0.02]} m={brass} />
      </group>
    ))}
  </Part>
);

export const Sink: React.FC = () => (
  <Part id="sink">
    <Box p={[-1.5, COUNTER_Y + 0.012, 0.02]} s={[0.66, 0.012, 0.46]} m={steelM} />
    <Box p={[-1.5, COUNTER_Y + 0.019, 0.04]} s={[0.54, 0.004, 0.34]} m={darkM} />
    {/* faucet */}
    <mesh material={steelM} position={[-1.5, COUNTER_Y + 0.14, -0.2]}><cylinderGeometry args={[0.014, 0.018, 0.26, 10]} /></mesh>
    <mesh material={steelM} position={[-1.5, COUNTER_Y + 0.27, -0.12]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.012, 0.012, 0.18, 10]} /></mesh>
    <mesh material={steelM} position={[-1.5, COUNTER_Y + 0.25, -0.03]}><cylinderGeometry args={[0.012, 0.01, 0.04, 10]} /></mesh>
    <Box p={[-1.57, COUNTER_Y + 0.05, -0.2]} s={[0.012, 0.09, 0.012]} m={steelM} />
    <Box p={[-1.43, COUNTER_Y + 0.05, -0.2]} s={[0.012, 0.09, 0.012]} m={steelM} />
  </Part>
);

export const Fridge: React.FC = () => (
  <Part id="fridge">
    <Box p={[-3.35, FLOOR_Y + 0.95, 0]} s={[0.8, 1.9, 0.7]} m={fridgeM} />
    <Box p={[-3.35, FLOOR_Y + 1.15, 0.356]} s={[0.8, 0.012, 0.012]} m={darkM} />
    <Box p={[-3.0, FLOOR_Y + 1.5, 0.38]} s={[0.025, 0.4, 0.04]} m={steelM} />
    <Box p={[-3.0, FLOOR_Y + 0.8, 0.38]} s={[0.025, 0.4, 0.04]} m={steelM} />
    {/* magnets and a drawing */}
    <Box p={[-3.45, FLOOR_Y + 1.5, 0.357]} s={[0.2, 0.26, 0.004]} m={mat("#f7f1de", 0.8)} />
    <Box p={[-3.45, FLOOR_Y + 1.55, 0.361]} s={[0.12, 0.08, 0.002]} m={mat("#e67e22", 0.8)} />
    {[[-3.55, 1.63, "#c0392b"], [-3.35, 1.4, "#2e86c1"]].map(([x, y, c], i) => (
      <mesh key={i} material={mat(c as string, 0.5)} position={[x as number, FLOOR_Y + (y as number) - 0.05, 0.36]}><sphereGeometry args={[0.018, 8, 8]} /></mesh>
    ))}
  </Part>
);

/** Open shelf above the dining side with jars and mugs. */
export const Shelf: React.FC = () => (
  <Part id="spice-shelf">
    <Box p={[1.6, 1.4, -0.5]} s={[1.5, 0.04, 0.2]} m={woodM} />
    {[0.95, 2.25].map((x) => <Box key={x} p={[x, 1.34, -0.52]} s={[0.03, 0.1, 0.12]} m={woodM} />)}
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <group key={i} position={[1.0 + i * 0.1, 1.42, -0.5]}>
        <mesh material={glassM}><cylinderGeometry args={[0.032, 0.032, 0.11, 12]} /></mesh>
        <mesh material={mat(["#c0392b", "#e67e22", "#8e4a1b", "#6c9a2e", "#f1c40f", "#7d3c98"][i], 0.7)} position={[0, -0.01, 0]}><cylinderGeometry args={[0.027, 0.027, 0.08, 12]} /></mesh>
        <mesh material={mat("#2b2d30", 0.5)} position={[0, 0.062, 0]}><cylinderGeometry args={[0.033, 0.033, 0.014, 12]} /></mesh>
      </group>
    ))}
    {[0, 1, 2].map((i) => (
      <mesh key={`m${i}`} material={mat(["#f4efe6", "#a8431d", "#e8c46a"][i], 0.4)} position={[1.78 + i * 0.1, 1.455, -0.5]}><cylinderGeometry args={[0.035, 0.03, 0.07, 14]} /></mesh>
    ))}
    <mesh material={mat("#2e6a4a", 0.7)} position={[2.12, 1.47, -0.5]}><sphereGeometry args={[0.06, 12, 10]} /></mesh>
    <mesh material={mat("#8a5632", 0.7)} position={[2.12, 1.44, -0.5]}><cylinderGeometry args={[0.04, 0.03, 0.06, 12]} /></mesh>
  </Part>
);

/** Rail with hanging utensils, and pans on hooks above the dining side. */
export const Utensils: React.FC = () => (
  <Part id="utensil-rail">
    <mesh material={steelM} position={[-0.75, 1.0, -0.56]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.5, 8]} /></mesh>
    {/* ladle */}
    <group position={[-0.95, 1.0, -0.53]}>
      <Box p={[0, -0.12, 0]} s={[0.01, 0.24, 0.01]} m={steelM} />
      <mesh material={steelM} position={[0, -0.26, 0]} scale={[1, 0.6, 1]}><sphereGeometry args={[0.04, 10, 8]} /></mesh>
    </group>
    {/* spatula */}
    <group position={[-0.8, 1.0, -0.53]}>
      <Box p={[0, -0.1, 0]} s={[0.012, 0.2, 0.012]} m={darkM} />
      <Box p={[0, -0.25, 0]} s={[0.06, 0.1, 0.006]} m={darkM} />
    </group>
    {/* whisk */}
    <group position={[-0.65, 1.0, -0.53]}>
      <Box p={[0, -0.09, 0]} s={[0.012, 0.18, 0.012]} m={woodM} />
      <mesh material={steelM} position={[0, -0.27, 0]} scale={[0.7, 1.4, 0.7]}><sphereGeometry args={[0.035, 10, 10]} /></mesh>
    </group>
    <mesh material={steelM} position={[1.7, 0.95, -0.56]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 1.0, 8]} /></mesh>
    {[1.35, 1.7, 2.05].map((x, i) => (
      <group key={x} position={[x, 0.95, -0.52]}>
        <mesh material={i === 1 ? copperM : potM} position={[0, -0.14, 0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.1 - i * 0.012, 0.09 - i * 0.012, 0.05, 20]} /></mesh>
        <Box p={[0, -0.01, 0]} s={[0.014, 0.1, 0.014]} m={steelM} />
      </group>
    ))}
  </Part>
);

export const CounterRight: React.FC = () => (
  <Part id="counter-right">
    <Box p={[0.68, (FLOOR_Y + COUNTER_Y) / 2 - 0.02, 0]} s={[0.56, 0.88, 0.7]} m={mat("#7b4a2a", 0.7)} />
    <Box p={[0.68, COUNTER_Y - 0.01, 0.02]} s={[0.56, 0.04, 0.74]} m={mat("#d8d2c6", 0.4)} />
    <Box p={[0.68, 0.33, 0.356]} s={[0.5, 0.6, 0.012]} m={doorM} />
    <Box p={[0.55, 0.42, 0.366]} s={[0.1, 0.012, 0.014]} m={brass} />
    {/* cutting board, knife block, canisters */}
    <Box p={[0.66, COUNTER_Y + 0.025, 0.2]} s={[0.34, 0.022, 0.22]} m={woodM} />
    <mesh material={mat("#c0392b", 0.5)} position={[0.6, COUNTER_Y + 0.058, 0.2]}><sphereGeometry args={[0.03, 10, 8]} /></mesh>
    <group position={[0.84, COUNTER_Y + 0.02, -0.2]} rotation={[0, 0, 0]}>
      <Box p={[0, 0.09, 0]} s={[0.1, 0.18, 0.07]} m={woodM} />
      {[-0.025, 0, 0.025].map((x) => <Box key={x} p={[x, 0.2, 0]} s={[0.012, 0.04, 0.012]} m={darkM} />)}
    </group>
    {[0.5, 0.62].map((x, i) => (
      <mesh key={x} material={mat(["#efe6d2", "#a8431d"][i], 0.4)} position={[x, COUNTER_Y + 0.08, -0.25]}><cylinderGeometry args={[0.045, 0.045, 0.16, 14]} /></mesh>
    ))}
  </Part>
);

/** Kettle on the cooktop-side counter and a bread basket. */
export const CounterItems: React.FC = () => (
  <Part id="kettle">
    <group position={[-2.82, COUNTER_Y, -0.1]}>
      <mesh material={steelM} position={[0, 0.09, 0]}><cylinderGeometry args={[0.07, 0.09, 0.16, 18]} /></mesh>
      <mesh material={steelM} position={[0, 0.2, 0]}><sphereGeometry args={[0.05, 12, 10]} /></mesh>
      <mesh material={darkM} position={[0, 0.17, 0]} rotation={[0, 0, Math.PI / 2]}><torusGeometry args={[0.07, 0.01, 6, 14, Math.PI]} /></mesh>
      <mesh material={steelM} position={[0.1, 0.12, 0]} rotation={[0, 0, -0.7]}><cylinderGeometry args={[0.012, 0.02, 0.1, 8]} /></mesh>
    </group>
    <mesh material={mat("#b88a4a", 0.9)} position={[-1.05, COUNTER_Y + 0.04, -0.2]} scale={[1.4, 0.6, 1]}><sphereGeometry args={[0.1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
    <mesh material={mat("#d9a066", 0.7)} position={[-1.05, COUNTER_Y + 0.06, -0.2]} scale={[1.5, 0.7, 0.8]}><sphereGeometry args={[0.06, 12, 10]} /></mesh>
  </Part>
);

export const Rug: React.FC = () => (
  <Part id="kitchen-rug">
    <Box p={[-1.5, FLOOR_Y + 0.006, 1.0]} s={[2.6, 0.012, 0.7]} m={rugM} />
    <Box p={[-1.5, FLOOR_Y + 0.013, 0.78]} s={[2.5, 0.002, 0.04]} m={rugStripe} />
    <Box p={[-1.5, FLOOR_Y + 0.013, 1.22]} s={[2.5, 0.002, 0.04]} m={rugStripe} />
  </Part>
);

/** Two pendant lamps over the dining table. */
export const Pendants: React.FC = () => (
  <Part id="pendant-lamps">
    {[1.65, 2.45].map((x) => (
      <group key={x} position={[x, 1.3, 0.4]}>
        <Box p={[0, 0.6, 0]} s={[0.006, 1.2, 0.006]} m={darkM} />
        <mesh material={darkM} position={[0, 0.03, 0]}><coneGeometry args={[0.14, 0.14, 20, 1, true]} /></mesh>
        <mesh material={lampM} position={[0, -0.03, 0]}><sphereGeometry args={[0.04, 10, 8]} /></mesh>
      </group>
    ))}
  </Part>
);

/** Curtains framing the window. */
export const Curtains: React.FC = () => (
  <Part id="window-curtains">
    <mesh material={darkM} position={[3.4, 2.28, -0.5]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.012, 0.012, 1.9, 8]} /></mesh>
    {[-0.78, 0.78].map((dx) => (
      <Box key={dx} p={[3.4 + dx * 1.05, 1.4, -0.5]} s={[0.26, 1.7, 0.04]} m={mat("#a8431d", 0.9)} />
    ))}
  </Part>
);
