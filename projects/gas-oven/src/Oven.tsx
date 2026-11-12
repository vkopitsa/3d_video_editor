import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { IGNITE, COUNTER_Y, FLOOR_Y, RACK_HIGH_Y, RACK_LOW_Y, doorAmount, keyed, mat, ovenFlame, stoveFlame, temperature } from "./anim";

const steel = mat("#b9bdc2", 0.35, 0.55);
const darkSteel = mat("#4a4d52", 0.45, 0.5);
const black = mat("#17181a", 0.5, 0.2);
const enamel = mat("#2b2623", 0.6, 0.1);
const wire = mat("#9a9da1", 0.4, 0.7);
const brass = mat("#b58a3c", 0.4, 0.8);
const glassMat = new THREE.MeshStandardMaterial({ color: "#2a2d31", roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
const flameBlue = mat("#4aa8ff", 0.5, 0, "#2d8cff", 2.2);
const flameCore = mat("#d8f0ff", 0.5, 0, "#bfe4ff", 2.5);
const flameTip = mat("#ffb347", 0.5, 0, "#ff8a1f", 1.6);

const Flame: React.FC<{ x: number; y: number; z: number; level: number; i: number; frame: number; scale?: number }> = ({ x, y, z, level, i, frame, scale = 1 }) => {
  if (level <= 0.01) return null;
  const flick = 0.82 + 0.18 * Math.sin(frame * 0.9 + i * 1.7) * Math.cos(frame * 0.37 + i);
  const h = 0.07 * scale * level * flick;
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, h / 2, 0]} material={flameBlue}><coneGeometry args={[0.011 * scale, h, 8]} /></mesh>
      <mesh position={[0, h * 0.3, 0]} material={flameCore}><coneGeometry args={[0.005 * scale, h * 0.6, 8]} /></mesh>
      {level > 1.05 && <mesh position={[0, h * 0.95, 0]} material={flameTip}><coneGeometry args={[0.006 * scale, h * 0.4, 8]} /></mesh>}
    </group>
  );
};

/** Wire rack: frame + bars. */
const Rack: React.FC<{ y: number }> = ({ y }) => (
  <group position={[0, y, 0.02]}>
    <mesh material={wire} position={[0, 0, 0.3]}><boxGeometry args={[0.58, 0.008, 0.008]} /></mesh>
    <mesh material={wire} position={[0, 0, -0.28]}><boxGeometry args={[0.58, 0.008, 0.008]} /></mesh>
    <mesh material={wire} position={[-0.29, 0, 0.01]}><boxGeometry args={[0.008, 0.008, 0.58]} /></mesh>
    <mesh material={wire} position={[0.29, 0, 0.01]}><boxGeometry args={[0.008, 0.008, 0.58]} /></mesh>
    {Array.from({ length: 11 }, (_, k) => (
      <mesh key={k} material={wire} position={[-0.25 + k * 0.05, 0, 0.01]}><boxGeometry args={[0.006, 0.006, 0.58]} /></mesh>
    ))}
  </group>
);

export const Oven: React.FC<{ frame: number }> = ({ frame }) => {
  const door = doorAmount(frame);
  const doorAngle = door * 1.52; // rotates forward and down about the bottom hinge
  const flame = ovenFlame(frame);
  const temp = temperature(frame);
  const stove = stoveFlame(frame);
  const knobTurn = keyed(frame, [[0, 0], [IGNITE - 40, 0], [IGNITE - 10, 2.2], [4300, 2.2], [4340, 1.7], [7500, 1.7], [7560, 0]]);
  const stoveKnob = keyed(frame, [[0, 0], [2380, 0], [2420, 1.8], [2740, 1.8], [2780, 0], [4000, 0], [4040, 1.2], [7300, 1.2], [7340, 0]]);
  const needle = -2.3 + temp * 2.5;
  const lampOn = door > 0.05;

  return (
    <group>
      {/* ---- body ---- */}
      <Part id="oven-body">
        <mesh material={steel} position={[-0.385, 0, 0]}><boxGeometry args={[0.03, 0.92, 0.7]} /></mesh>
        <mesh material={steel} position={[0.385, 0, 0]}><boxGeometry args={[0.03, 0.92, 0.7]} /></mesh>
        <mesh material={steel} position={[0, 0, -0.34]}><boxGeometry args={[0.8, 0.92, 0.03]} /></mesh>
        <mesh material={steel} position={[0, 0.3, 0.0]}><boxGeometry args={[0.8, 0.28, 0.7]} /></mesh>
        <mesh material={darkSteel} position={[0, FLOOR_Y + 0.02, 0.0]}><boxGeometry args={[0.8, 0.04, 0.7]} /></mesh>
        <mesh material={steel} position={[0, -0.375, -0.02]}><boxGeometry args={[0.8, 0.14, 0.66]} /></mesh>
      </Part>

      {/* ---- cavity (enamel liner) ---- */}
      <Part id="oven-cavity">
        <mesh material={enamel} position={[0, -0.31, 0]}><boxGeometry args={[0.6, 0.01, 0.62]} /></mesh>
        <mesh material={enamel} position={[0, 0.135, 0]}><boxGeometry args={[0.6, 0.01, 0.62]} /></mesh>
        <mesh material={enamel} position={[-0.3, -0.09, 0]}><boxGeometry args={[0.01, 0.45, 0.62]} /></mesh>
        <mesh material={enamel} position={[0.3, -0.09, 0]}><boxGeometry args={[0.01, 0.45, 0.62]} /></mesh>
        <mesh material={enamel} position={[0, -0.09, -0.3]}><boxGeometry args={[0.6, 0.45, 0.01]} /></mesh>
      </Part>

      {/* ---- bottom burner ---- */}
      <Part id="burner-baffle">
        {Array.from({ length: 10 }, (_, k) => (
          <mesh key={k} material={darkSteel} position={[-0.27 + k * 0.06, -0.2, 0.0]}><boxGeometry args={[0.035, 0.006, 0.56]} /></mesh>
        ))}
      </Part>
      <Part id="oven-burner">
        <mesh material={darkSteel} position={[0, -0.29, -0.05]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.014, 0.014, 0.5, 12]} /></mesh>
        <mesh material={darkSteel} position={[0, -0.29, 0.1]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.014, 0.014, 0.5, 12]} /></mesh>
        <mesh material={darkSteel} position={[-0.25, -0.29, 0.025]}><boxGeometry args={[0.028, 0.028, 0.18]} /></mesh>
        <mesh material={darkSteel} position={[0.25, -0.29, 0.025]}><boxGeometry args={[0.028, 0.028, 0.18]} /></mesh>
      </Part>
      <Part id="burner-flame">
        {[-0.05, 0.1].flatMap((z, r) =>
          Array.from({ length: 11 }, (_, k) => (
            <Flame key={`${r}-${k}`} x={-0.225 + k * 0.045} y={-0.278} z={z} level={flame} i={k + r * 11} frame={frame} />
          )),
        )}
      </Part>
      <Part id="igniter">
        <mesh material={brass} position={[-0.2, -0.282, 0.04]}><cylinderGeometry args={[0.006, 0.006, 0.05, 8]} /></mesh>
        <mesh material={frame > IGNITE - 80 && frame < IGNITE + 40 ? mat("#ff7a1f", 0.4, 0, "#ff5a00", 3) : brass} position={[-0.2, -0.255, 0.04]}><sphereGeometry args={[0.01, 8, 8]} /></mesh>
      </Part>

      {/* ---- gas supply: pipe from the back wall, valve, thermostat line ---- */}
      <Part id="gas-pipe">
        <mesh material={brass} position={[0.62, -0.1, -0.56]}><cylinderGeometry args={[0.02, 0.02, 0.72, 12]} /></mesh>
        <mesh material={brass} position={[0.41, -0.42, -0.5]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.016, 0.016, 0.42, 12]} /></mesh>
        <mesh material={brass} position={[0.62, -0.42, -0.53]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.016, 0.016, 0.1, 12]} /></mesh>
        <mesh material={brass} position={[0.2, -0.42, -0.42]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.016, 0.016, 0.16, 12]} /></mesh>
      </Part>
      <Part id="gas-valve">
        <mesh material={brass} position={[0.62, 0.0, -0.56]}><boxGeometry args={[0.07, 0.06, 0.07]} /></mesh>
        <mesh material={mat("#cc2b1d", 0.5)} position={[0.62, 0.05, -0.56]}><boxGeometry args={[0.12, 0.014, 0.02]} /></mesh>
      </Part>

      <Part id="gas-regulator">
        <mesh material={mat("#2f6f9f", 0.4, 0.5)} position={[0.5, -0.42, -0.5]}><cylinderGeometry args={[0.04, 0.04, 0.07, 16]} /></mesh>
        <mesh material={brass} position={[0.5, -0.375, -0.5]}><cylinderGeometry args={[0.012, 0.012, 0.03, 8]} /></mesh>
      </Part>
      <Part id="thermocouple">
        <mesh material={brass} position={[0.27, -0.25, 0.1]}><cylinderGeometry args={[0.005, 0.005, 0.07, 8]} /></mesh>
        <mesh material={mat("#c9ccd0", 0.3, 0.8)} position={[0.27, -0.296, 0.0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.003, 0.003, 0.4, 6]} /></mesh>
      </Part>
      <Part id="thermostat-sensor">
        <mesh material={mat("#c9ccd0", 0.3, 0.8)} position={[0.2, 0.1, -0.27]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.007, 0.007, 0.12, 8]} /></mesh>
        <mesh material={mat("#c9ccd0", 0.3, 0.8)} position={[0.26, 0.125, -0.28]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.002, 0.002, 0.1, 6]} /></mesh>
      </Part>
      <Part id="flue-vent">
        {[-0.07, 0, 0.07].map((x) => (
          <mesh key={x} material={mat("#050505", 0.8)} position={[x, COUNTER_Y + 0.011, -0.3]}><boxGeometry args={[0.05, 0.004, 0.012]} /></mesh>
        ))}
      </Part>
      <Part id="door-seal">
        <mesh material={mat("#101010", 0.9)} position={[0, 0.14, 0.338]}><boxGeometry args={[0.64, 0.016, 0.016]} /></mesh>
        <mesh material={mat("#101010", 0.9)} position={[0, -0.315, 0.338]}><boxGeometry args={[0.64, 0.016, 0.016]} /></mesh>
        <mesh material={mat("#101010", 0.9)} position={[-0.31, -0.09, 0.338]}><boxGeometry args={[0.016, 0.47, 0.016]} /></mesh>
        <mesh material={mat("#101010", 0.9)} position={[0.31, -0.09, 0.338]}><boxGeometry args={[0.016, 0.47, 0.016]} /></mesh>
      </Part>

      {/* ---- racks ---- */}
      <Part id="oven-rack-lower"><Rack y={RACK_LOW_Y} /></Part>
      <Part id="oven-rack-upper"><Rack y={RACK_HIGH_Y} /></Part>

      {/* ---- oven lamp (on while the door is open) + interior lights ---- */}
      <Part id="oven-light">
        <mesh position={[0, 0.115, -0.25]} material={lampOn ? mat("#fff3c4", 0.3, 0, "#ffe9a0", 3) : mat("#d9d4c4", 0.3)}>
          <sphereGeometry args={[0.025, 12, 12]} />
        </mesh>
      </Part>
      {lampOn && <pointLight position={[0, 0.08, -0.15]} color="#ffe2a8" intensity={0.9 * door} distance={1.6} />}
      {flame > 0.05 && <pointLight position={[0, -0.2, 0]} color="#ff8a3a" intensity={0.8 * flame} distance={1.2} />}

      {/* ---- oven door (hinged at the bottom) ---- */}
      <group position={[0, -0.3, 0.352]} rotation={[doorAngle, 0, 0]}>
        <Part id="oven-door">
          <mesh material={steel} position={[0, 0.04, 0]}><boxGeometry args={[0.76, 0.08, 0.04]} /></mesh>
          <mesh material={steel} position={[0, 0.48, 0]}><boxGeometry args={[0.76, 0.12, 0.04]} /></mesh>
          <mesh material={steel} position={[-0.34, 0.25, 0]}><boxGeometry args={[0.08, 0.34, 0.04]} /></mesh>
          <mesh material={steel} position={[0.34, 0.25, 0]}><boxGeometry args={[0.08, 0.34, 0.04]} /></mesh>
        </Part>
        <Part id="door-glass">
          <mesh position={[0, 0.25, 0.022]} material={glassMat}>
            <boxGeometry args={[0.6, 0.34, 0.006]} />
          </mesh>
        </Part>
        <Part id="door-handle">
          <mesh material={black} position={[0, 0.5, 0.075]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.014, 0.014, 0.66, 12]} /></mesh>
          <mesh material={black} position={[-0.3, 0.5, 0.04]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.01, 0.01, 0.06, 8]} /></mesh>
          <mesh material={black} position={[0.3, 0.5, 0.04]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.01, 0.01, 0.06, 8]} /></mesh>
        </Part>
      </group>

      {/* ---- storage drawer ---- */}
      <Part id="storage-drawer">
        <mesh material={darkSteel} position={[0, -0.395, 0.36]}><boxGeometry args={[0.76, 0.12, 0.02]} /></mesh>
        <mesh material={black} position={[0, -0.37, 0.4]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.3, 8]} /></mesh>
      </Part>

      {/* ---- control panel with knobs and thermometer gauge ---- */}
      <Part id="control-panel">
        <mesh material={darkSteel} position={[0, 0.31, 0.352]}><boxGeometry args={[0.78, 0.2, 0.008]} /></mesh>
      </Part>
      <Part id="control-knobs">
        {[-0.3, -0.18, 0.18, 0.3].map((x, k) => (
          <group key={k} position={[x, 0.31, 0.37]} rotation={[Math.PI / 2, 0, 0]}>
            <group rotation={[0, k === 2 ? stoveKnob : k === 3 ? knobTurn : 0, 0]}>
              <mesh material={black}><cylinderGeometry args={[0.035, 0.038, 0.035, 20]} /></mesh>
              <mesh material={mat("#e8e8e8", 0.4)} position={[0, 0.019, 0.02]}><boxGeometry args={[0.006, 0.004, 0.026]} /></mesh>
            </group>
          </group>
        ))}
      </Part>
      <Part id="thermostat-gauge">
        <group position={[0, 0.31, 0.358]}>
          <mesh material={mat("#f3efe4", 0.5)} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.065, 0.065, 0.006, 28]} /></mesh>
          <mesh material={mat("#7a7a7a", 0.4, 0.6)} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.066, 0.006, 8, 28]} /></mesh>
          {Array.from({ length: 9 }, (_, k) => {
            const a = -2.3 + (k / 8) * 2.5;
            return (
              <mesh key={k} material={black} position={[Math.sin(a + 0.35) * 0.052 * -1, Math.cos(a + 0.35) * 0.052, 0.005]} rotation={[0, 0, -(a + 0.35)]}>
                <boxGeometry args={[0.004, 0.012, 0.002]} />
              </mesh>
            );
          })}
          <group position={[0, 0, 0.008]} rotation={[0, 0, -(needle + 0.35)]}>
            <mesh material={mat("#d12b1d", 0.4)} position={[0, 0.026, 0]}><boxGeometry args={[0.004, 0.056, 0.002]} /></mesh>
          </group>
          <mesh material={black} position={[0, 0, 0.01]}><sphereGeometry args={[0.007, 8, 8]} /></mesh>
        </group>
      </Part>

      {/* ---- cooktop: surface, grates, burners ---- */}
      <Part id="cooktop">
        <mesh material={black} position={[0, COUNTER_Y + 0.004, 0]}><boxGeometry args={[0.8, 0.012, 0.7]} /></mesh>
      </Part>
      <Part id="stove-burners">
        {[[-0.19, -0.15], [0.19, -0.15], [-0.19, 0.17], [0.19, 0.17]].map(([x, z], k) => (
          <group key={k} position={[x, COUNTER_Y + 0.012, z]}>
            <mesh material={darkSteel} position={[0, 0.006, 0]}><cylinderGeometry args={[0.06, 0.065, 0.012, 20]} /></mesh>
            <mesh material={brass} position={[0, 0.016, 0]}><cylinderGeometry args={[0.03, 0.03, 0.01, 16]} /></mesh>
            {k === 1 && Array.from({ length: 12 }, (_, j) => {
              const a = (j / 12) * Math.PI * 2;
              return <Flame key={j} x={Math.cos(a) * 0.045} y={0.012} z={Math.sin(a) * 0.045} level={stove} i={j} frame={frame} scale={0.55} />;
            })}
          </group>
        ))}
      </Part>
      <Part id="stove-grates">
        {[-0.19, 0.19].map((x) => (
          <group key={x} position={[x, COUNTER_Y + 0.07, 0]}>
            {[-0.15, 0.17].map((z) => (
              <group key={z} position={[0, 0, z]}>
                <mesh material={black}><boxGeometry args={[0.2, 0.01, 0.01]} /></mesh>
                <mesh material={black}><boxGeometry args={[0.01, 0.01, 0.2]} /></mesh>
                {[[-0.09, -0.09], [0.09, -0.09], [-0.09, 0.09], [0.09, 0.09]].map(([dx, dz], j) => (
                  <mesh key={j} material={black} position={[dx, -0.03, dz]}><boxGeometry args={[0.012, 0.06, 0.012]} /></mesh>
                ))}
              </group>
            ))}
          </group>
        ))}
      </Part>
    </group>
  );
};
