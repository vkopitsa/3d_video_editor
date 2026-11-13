import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { focusState } from "./focus";
import { THERMO_SET, thermoReading, thermoWin, thermoThrottle, IGNITE, COUNTER_Y, FLOOR_Y, RACK_HIGH_Y, RACK_LOW_Y, doorAmount, keyed, mat, ovenFlame, stoveFlame, temperature } from "./anim";

const steel = mat("#c7cbcf", 0.32, 0.55); // brushed stainless
const steelBright = mat("#e3e6e9", 0.18, 0.6);
const steelDark = mat("#9a9fa5", 0.35, 0.55);
const knobSteel = mat("#cfd3d7", 0.26, 0.6);
const alu = mat("#8e9297", 0.45, 0.5);
const enamelCap = mat("#141414", 0.3, 0.2);
const castIron = mat("#1b1b1c", 0.75, 0.3);
const ceramic = mat("#f2f0ea", 0.4);
const copper = mat("#b9733f", 0.35, 0.7);
const printGrey = mat("#5b5f66", 0.5);
const blackGlass = new THREE.MeshStandardMaterial({ color: "#08090b", roughness: 0.08, metalness: 0.4 });
const segOn = mat("#e8f6ff", 0.4, 0, "#9fdcff", 2.2);
const redOn = mat("#ff3b2b", 0.4, 0, "#ff2a1a", 3);
const redOff = mat("#4a1a16", 0.4);
const yellowOn = mat("#ffd23a", 0.4, 0, "#ffc400", 3);
const yellowOff = mat("#4a4016", 0.4);
const darkSteel = mat("#4a4d52", 0.45, 0.5);
const black = mat("#17181a", 0.5, 0.2);
const enamel = mat("#2b2623", 0.6, 0.1);
const wire = mat("#9a9da1", 0.4, 0.7);
const brass = mat("#b58a3c", 0.4, 0.8);
const glassMat = new THREE.MeshStandardMaterial({ color: "#121417", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.42, depthWrite: false });
const glassInner = new THREE.MeshStandardMaterial({ color: "#2a2d31", roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.15, depthWrite: false });
const glowEdge = new THREE.MeshStandardMaterial({ color: "#55d6ff", emissive: "#2ec8ff", emissiveIntensity: 2.6, transparent: true, opacity: 0.95, depthWrite: false });
const paneTint = new THREE.MeshStandardMaterial({ color: "#7fdcff", emissive: "#1aa8e0", emissiveIntensity: 0.9, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false });
const tHot = mat("#ff6a2a", 0.4, 0, "#ff4a00", 2.2);
const tCold = mat("#4fc3ff", 0.4, 0, "#1aa8e0", 2.2);
const tBar = mat("#2a2d31", 0.5);
const tSet = mat("#7dff9a", 0.4, 0, "#3be06a", 2.2);
const tSig = mat("#fff2a0", 0.4, 0, "#ffe04a", 3);
const lidGlass = new THREE.MeshStandardMaterial({ color: "#e9edf0", roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.3, depthWrite: false });

/** Hob burners: x, z, head radius. 0 back-left, 1 back-right (gravy pot), 2 front-left (wok), 3 front-right (small). */
const BURNERS: [number, number, number][] = [[-0.19, -0.15, 0.05], [0.19, -0.15, 0.05], [-0.19, 0.17, 0.068], [0.19, 0.17, 0.038]];
/** Control knobs left to right; `burner` is the hob burner a knob runs (the others are oven function and thermostat). */
const KNOBS: { x: number; burner?: number }[] = [{ x: -0.32, burner: 2 }, { x: -0.225, burner: 0 }, { x: -0.13 }, { x: 0.13 }, { x: 0.225, burner: 1 }, { x: 0.32, burner: 3 }];

/** Seven-segment digits for the electronic display. */
const SEG: Record<string, string> = { "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg", C: "afed", O: "abcdef", F: "afge", " ": "" };
const SW = 0.011, SH = 0.022, ST = 0.0024;
const SEG_BOX: Record<string, [number, number, number, number]> = {
  a: [0, SH / 2, SW, ST], d: [0, -SH / 2, SW, ST], g: [0, 0, SW, ST],
  b: [SW / 2, SH / 4, ST, SH / 2], c: [SW / 2, -SH / 4, ST, SH / 2], f: [-SW / 2, SH / 4, ST, SH / 2], e: [-SW / 2, -SH / 4, ST, SH / 2],
};
const Digits: React.FC<{ text: string; x0: number }> = ({ text, x0 }) => (
  <>
    {text.split("").map((ch, i) => (
      <group key={i} position={[x0 + i * 0.017, 0, 0]}>
        {(SEG[ch] ?? "").split("").map((s) => {
          const [x, y, w, h] = SEG_BOX[s];
          return <mesh key={s} material={segOn} position={[x, y, 0]}><boxGeometry args={[w, h, 0.001]} /></mesh>;
        })}
      </group>
    ))}
  </>
);
const airStreak = mat("#cfe8ff", 0.5, 0, "#9fd0ff", 1.2);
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
  // display explainer (56-61 s): knob on -> live temperature climbs to the set value -> knob to OFF -> "OFF", then the clock returns
  const demoKnob = keyed(frame, [[1680, 0], [1700, 2.2], [1770, 2.2], [1795, 0]]);
  const demoTemp = keyed(frame, [[1695, 20], [1770, 190]]);
  const demoOn = frame >= 1695 && frame < 1795;
  const demoOff = (frame >= 1795 && frame < 1830) || (frame >= 7490 && frame < 7535);
  const knobTurn = Math.max(demoKnob, keyed(frame, [[0, 0], [IGNITE - 40, 0], [IGNITE - 10, 2.2], [4300, 2.2], [4340, 1.7], [7440, 1.7], [7490, 0]]));
  const stoveKnob = keyed(frame, [[0, 0], [2380, 0], [2420, 1.8], [2740, 1.8], [2780, 0], [4000, 0], [4040, 1.2], [7300, 1.2], [7340, 0]]);
  const drawerOut = keyed(frame, [[4130, 0], [4170, 0.3], [4220, 0.3], [4260, 0]]);
  // door window explainer (41-46 s): the three panes slide apart to show the air gaps, with a pulsing cyan outline
  const gw = focusState(frame).w["door-glass"] ?? 0;
  const gPulse = 0.75 + 0.25 * Math.sin(frame * 0.3);
  const gSpread = 0.04 * gw;
  // lower rack explainer (107-112 s): the rack lifts out of its low slot to the middle slot and returns
  const rackY = RACK_LOW_Y + keyed(frame, [[3235, 0], [3265, 0.085], [3310, 0.085], [3340, 0]]);
  const tw = thermoWin(frame);
  const lampOn = door > 0.05;
  // electronic panel state, all derived from the frame
  const ovenOn = knobTurn > 0.3;
  const heating = flame > 0.3;
  const showTemp = frame >= IGNITE - 40 || demoOn;
  const tempText = String(Math.round(demoOn ? demoTemp : 20 + temp * 170)).padStart(3, " ");
  const minutes = 10 * 60 + 30 + Math.floor(frame / 1800);
  const clockText = String(Math.floor(minutes / 60)).padStart(2, "0") + String(minutes % 60).padStart(2, "0");
  // convection fan spins while the oven is hot; airflow streaks are drawn during its explainer (224-230 s)
  const fanRunning = frame > IGNITE + 100 && frame < 7545;
  const fanAngle = fanRunning ? -frame * 0.55 : 0;
  const fanRingOn = fanRunning && flame > 0.3;
  const streaks = frame >= 6700 && frame <= 6900;
  const colon = Math.floor(frame / 15) % 2 === 0;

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
        {/* one stamped steel plate over the burner, bent-up side edges, and a row of slots that let heat rise */}
        <mesh material={darkSteel} position={[0, -0.2, 0.0]}><boxGeometry args={[0.58, 0.006, 0.58]} /></mesh>
        {[-0.288, 0.288].map((x) => (
          <mesh key={x} material={darkSteel} position={[x, -0.19, 0.0]}><boxGeometry args={[0.006, 0.02, 0.58]} /></mesh>
        ))}
        {Array.from({ length: 9 }, (_, k) => (
          <mesh key={k} material={black} position={[-0.24 + k * 0.06, -0.1965, 0.25]}><boxGeometry args={[0.03, 0.002, 0.04]} /></mesh>
        ))}
      </Part>
      <Part id="oven-burner">
        {/* U-shaped tube with a port row on top, fed by a venturi tube with an air shutter at the front */}
        <mesh material={darkSteel} position={[0, -0.29, -0.05]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.014, 0.014, 0.5, 12]} /></mesh>
        <mesh material={darkSteel} position={[0, -0.29, 0.1]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.014, 0.014, 0.5, 12]} /></mesh>
        <mesh material={darkSteel} position={[-0.25, -0.29, 0.025]}><boxGeometry args={[0.028, 0.028, 0.18]} /></mesh>
        <mesh material={darkSteel} position={[0.25, -0.29, 0.025]}><boxGeometry args={[0.028, 0.028, 0.18]} /></mesh>
        {[-0.05, 0.1].flatMap((z) =>
          Array.from({ length: 11 }, (_, k) => (
            <mesh key={`${z}-${k}`} material={black} position={[-0.225 + k * 0.045, -0.2755, z]}><cylinderGeometry args={[0.0035, 0.0035, 0.003, 8]} /></mesh>
          )),
        )}
        <mesh material={alu} position={[0, -0.29, 0.22]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.02, 0.016, 0.2, 14]} /></mesh>
        <mesh material={brass} position={[0, -0.29, 0.31]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.024, 0.024, 0.02, 14]} /></mesh>
        <mesh material={black} position={[0, -0.29, 0.295]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.026, 0.026, 0.006, 14]} /></mesh>
      </Part>
      <Part id="burner-flame">
        {[-0.05, 0.1].flatMap((z, r) =>
          Array.from({ length: 11 }, (_, k) => (
            <Flame key={`${r}-${k}`} x={-0.225 + k * 0.045} y={-0.278} z={z} level={flame} i={k + r * 11} frame={frame} />
          )),
        )}
      </Part>
      <Part id="igniter">
        {/* spark electrode: white ceramic insulator on a steel bracket, metal tip that sparks to the burner */}
        <mesh material={steel} position={[-0.2, -0.31, 0.04]}><boxGeometry args={[0.03, 0.004, 0.02]} /></mesh>
        <mesh material={ceramic} position={[-0.2, -0.292, 0.04]}><cylinderGeometry args={[0.007, 0.008, 0.032, 10]} /></mesh>
        <mesh material={wire} position={[-0.2, -0.268, 0.04]}><cylinderGeometry args={[0.0018, 0.0018, 0.018, 6]} /></mesh>
        <mesh material={frame > IGNITE - 80 && frame < IGNITE + 40 ? mat("#ff7a1f", 0.4, 0, "#ff5a00", 3) : brass} position={[-0.2, -0.258, 0.04]}><sphereGeometry args={[0.005, 8, 8]} /></mesh>
        <mesh material={black} position={[-0.2, -0.3, 0.06]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.0018, 0.0018, 0.1, 6]} /></mesh>
      </Part>

      {/* ---- gas supply: pipe from the back wall, valve, thermostat line ---- */}
      <Part id="gas-pipe">
        <mesh material={brass} position={[0.62, -0.1, -0.56]}><cylinderGeometry args={[0.02, 0.02, 0.72, 12]} /></mesh>
        <mesh material={brass} position={[0.41, -0.42, -0.5]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.016, 0.016, 0.42, 12]} /></mesh>
        <mesh material={brass} position={[0.62, -0.42, -0.53]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.016, 0.016, 0.1, 12]} /></mesh>
        <mesh material={brass} position={[0.2, -0.42, -0.42]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.016, 0.016, 0.16, 12]} /></mesh>
      </Part>
      <Part id="gas-valve">
        {/* brass body with a quarter-turn red lever and a flame-failure safety solenoid on top */}
        <mesh material={brass} position={[0.62, 0.0, -0.56]}><boxGeometry args={[0.07, 0.06, 0.07]} /></mesh>
        {[-0.045, 0.045].map((dz) => (
          <mesh key={dz} material={brass} position={[0.62, 0.0, -0.56 + dz]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.016, 0.016, 0.03, 6]} /></mesh>
        ))}
        <mesh material={mat("#cc2b1d", 0.5)} position={[0.62, 0.05, -0.56]}><boxGeometry args={[0.12, 0.014, 0.02]} /></mesh>
        <mesh material={black} position={[0.62, 0.075, -0.56]}><cylinderGeometry args={[0.022, 0.022, 0.05, 16]} /></mesh>
        <mesh material={copper} position={[0.62, 0.103, -0.56]}><cylinderGeometry args={[0.012, 0.012, 0.008, 12]} /></mesh>
      </Part>

      <Part id="gas-regulator">
        {/* spring dome, hex cap, vent screw and a side tap for the pressure test */}
        <mesh material={mat("#2f6f9f", 0.4, 0.5)} position={[0.5, -0.42, -0.5]}><cylinderGeometry args={[0.04, 0.04, 0.07, 16]} /></mesh>
        <mesh material={mat("#2f6f9f", 0.4, 0.5)} position={[0.5, -0.385, -0.5]}><sphereGeometry args={[0.04, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <mesh material={brass} position={[0.5, -0.36, -0.5]}><cylinderGeometry args={[0.014, 0.014, 0.014, 6]} /></mesh>
        <mesh material={brass} position={[0.545, -0.42, -0.5]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.007, 0.007, 0.022, 8]} /></mesh>
      </Part>
      <Part id="thermocouple">
        {/* bimetal tip in the flame; a thin copper line runs back to the valve solenoid */}
        <mesh material={copper} position={[0.27, -0.255, 0.1]}><cylinderGeometry args={[0.005, 0.005, 0.07, 8]} /></mesh>
        <mesh material={steelBright} position={[0.27, -0.222, 0.1]}><cylinderGeometry args={[0.0065, 0.004, 0.012, 8]} /></mesh>
        <mesh material={copper} position={[0.27, -0.296, 0.0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.003, 0.003, 0.4, 6]} /></mesh>
      </Part>
      <Part id="thermostat-sensor">
        {/* temperature probe on the back wall: a slim rod from a mounting plate, with a ceramic base */}
        <mesh material={steel} position={[0.2, 0.1, -0.325]}><boxGeometry args={[0.04, 0.025, 0.004]} /></mesh>
        <mesh material={steelBright} position={[0.2, 0.1, -0.27]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.004, 0.004, 0.12, 8]} /></mesh>
        <mesh material={ceramic} position={[0.2, 0.1, -0.312]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.009, 0.009, 0.022, 10]} /></mesh>
        {tw > 0.02 && (() => {
          const rd = thermoReading(frame), hot = rd > THERMO_SET;
          const gas = thermoThrottle(frame);
          const tone = hot ? tHot : tCold;
          const gx = 0.31, gy0 = 0.055, gh = 0.13; // thermometer: bar, fill, set-point marker
          const fillH = Math.max(0.002, gh * Math.min(1, Math.max(0, rd)) * tw);
          return (
            <group>
              {/* sensing rings around the probe tip, tinted by what it reads */}
              <mesh material={tone} position={[0.2, 0.1, -0.21]} scale={[tw, tw, tw]}><sphereGeometry args={[0.012 + 0.003 * Math.sin(frame * 0.4), 14, 14]} /></mesh>
              {/* thermometer showing the probe reading against the set point */}
              <mesh material={tBar} position={[gx, gy0 + gh / 2, -0.255]}><boxGeometry args={[0.014, gh, 0.004]} /></mesh>
              <mesh material={tone} position={[gx, gy0 + fillH / 2, -0.252]}><boxGeometry args={[0.01, fillH, 0.004]} /></mesh>
              <mesh material={tSet} position={[gx, gy0 + gh * THERMO_SET, -0.25]}><boxGeometry args={[0.034, 0.004, 0.005]} /></mesh>
              {/* signal pulses: probe -> valve icon (left), then the flame icon follows the gas level */}
              {Array.from({ length: 6 }, (_, k) => {
                const u = ((frame * 0.02 + k / 6) % 1);
                return <mesh key={k} material={tSig} position={[0.2 - u * 0.1, 0.1 - u * 0.03, -0.25]} scale={[tw, tw, tw]}><sphereGeometry args={[0.004, 8, 8]} /></mesh>;
              })}
              <mesh material={tSet} position={[0.09, 0.07, -0.25]}><boxGeometry args={[0.02, 0.02, 0.005]} /></mesh>
              <mesh material={flameBlue} position={[0.09, 0.07 + 0.005 + 0.04 * gas * tw / 2, -0.25]}><coneGeometry args={[0.012, Math.max(0.004, 0.04 * gas * tw), 10]} /></mesh>
            </group>
          );
        })()}
      </Part>
      <Part id="convection-fan">
        {/* convection fan on the back wall: perforated grille, spinning blades behind it, a ring heater, and airflow streaks while it runs */}
        <group position={[0, 0.03, -0.292]}>
          <mesh material={darkSteel} position={[0, 0, -0.002]}><cylinderGeometry args={[0.085, 0.085, 0.004, 32]} /></mesh>
          <group rotation={[0, 0, fanAngle]} position={[0, 0, 0.002]}>
            {Array.from({ length: 8 }, (_, b) => (
              <mesh key={b} material={steelBright} rotation={[0, 0, (b * Math.PI) / 4]} position={[Math.cos((b * Math.PI) / 4) * 0.035, Math.sin((b * Math.PI) / 4) * 0.035, 0]}>
                <boxGeometry args={[0.07, 0.016, 0.002]} />
              </mesh>
            ))}
            <mesh material={steel} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.012, 0.012, 0.006, 16]} /></mesh>
          </group>
          {[0.03, 0.05, 0.07].map((r) => (
            <mesh key={r} material={steel} position={[0, 0, 0.006]}><torusGeometry args={[r, 0.0012, 6, 40]} /></mesh>
          ))}
          <mesh material={steel} position={[0, 0, 0.006]}><torusGeometry args={[0.088, 0.003, 8, 40]} /></mesh>
          {Array.from({ length: 6 }, (_, k) => (
            <mesh key={k} material={steel} position={[0, 0, 0.006]} rotation={[0, 0, (k * Math.PI) / 6]}><boxGeometry args={[0.17, 0.0012, 0.0012]} /></mesh>
          ))}
          {/* round ring heating element around the fan */}
          <mesh material={fanRingOn ? mat("#ff7a1f", 0.4, 0, "#ff5a00", 1.6) : steelDark}><torusGeometry args={[0.115, 0.004, 8, 48]} /></mesh>
          {streaks && Array.from({ length: 10 }, (_, k) => {
            const a = -Math.PI + (k / 9) * Math.PI; // sideways and downward only (stays inside the cavity)
            const t = ((frame * 0.012 + k * 0.17) % 1);
            const r = 0.09 + t * 0.17;
            return (
              <mesh key={k} material={airStreak} position={[Math.cos(a) * r, Math.sin(a) * r, 0.03 + t * 0.05]} rotation={[0, 0, a]} scale={[1, 1 - t * 0.6, 1]}>
                <boxGeometry args={[0.035, 0.003, 0.003]} />
              </mesh>
            );
          })}
        </group>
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
      <Part id="oven-rack-lower"><Rack y={rackY} /></Part>
      <Part id="oven-rack-upper"><Rack y={RACK_HIGH_Y} /></Part>

      {/* ---- oven lamp (on while the door is open) + interior lights ---- */}
      <Part id="oven-light">
        <mesh position={[0, 0.115, -0.25]} material={lampOn ? mat("#fff3c4", 0.3, 0, "#ffe9a0", 3) : mat("#d9d4c4", 0.3)}>
          <sphereGeometry args={[0.025, 12, 12]} />
        </mesh>
      </Part>
      {lampOn && <pointLight position={[0, 0.08, -0.15]} color="#ffe2a8" intensity={0.9 * door} distance={1.6} />}
      {flame > 0.05 && <pointLight position={[0, -0.2, 0]} color="#ff8a3a" intensity={0.8 * flame} distance={1.2} />}

      {/* ---- black glass door (hinged at the bottom) ---- */}
      <group position={[0, -0.3, 0.352]} rotation={[doorAngle, 0, 0]}>
        <Part id="oven-door">
          {/* black glass outer pane: frame around the viewing window */}
          <mesh material={blackGlass} position={[0, 0.04, 0]}><boxGeometry args={[0.76, 0.08, 0.04]} /></mesh>
          <mesh material={blackGlass} position={[0, 0.465, 0]}><boxGeometry args={[0.76, 0.15, 0.04]} /></mesh>
          <mesh material={blackGlass} position={[-0.34, 0.25, 0]}><boxGeometry args={[0.08, 0.34, 0.04]} /></mesh>
          <mesh material={blackGlass} position={[0.34, 0.25, 0]}><boxGeometry args={[0.08, 0.34, 0.04]} /></mesh>
          {/* stainless trim strip along the top edge */}
          <mesh material={steel} position={[0, 0.535, 0]}><boxGeometry args={[0.76, 0.012, 0.042]} /></mesh>
          {/* printed grey border around the window */}
          <mesh material={printGrey} position={[0, 0.425, 0.0205]}><boxGeometry args={[0.62, 0.006, 0.002]} /></mesh>
          <mesh material={printGrey} position={[0, 0.075, 0.0205]}><boxGeometry args={[0.62, 0.006, 0.002]} /></mesh>
          <mesh material={printGrey} position={[-0.307, 0.25, 0.0205]}><boxGeometry args={[0.006, 0.35, 0.002]} /></mesh>
          <mesh material={printGrey} position={[0.307, 0.25, 0.0205]}><boxGeometry args={[0.006, 0.35, 0.002]} /></mesh>
        </Part>
        <Part id="door-glass">
          {/* tinted triple glazing: outer + middle + inner pane (they slide apart while the window is explained) */}
          <mesh position={[0, 0.25, 0.018 + gSpread]} material={glassMat}><boxGeometry args={[0.6, 0.34, 0.004]} /></mesh>
          <mesh position={[0, 0.25, 0.001]} material={glassInner}><boxGeometry args={[0.6, 0.34, 0.004]} /></mesh>
          <mesh position={[0, 0.25, -0.016 - gSpread]} material={glassInner}><boxGeometry args={[0.6, 0.34, 0.004]} /></mesh>
          {gw > 0.02 && (
            <>
              {[gSpread, 0, -gSpread].map((dz, j) => (
                <group key={j} position={[0, 0.25, [0.018, 0.001, -0.016][j] + dz]}>
                  <mesh material={paneTint} scale={[1, 1, gw]}><boxGeometry args={[0.6, 0.34, 0.002]} /></mesh>
                  {([[0, 0.175, 0.62, 1], [0, -0.175, 0.62, 1], [-0.306, 0, 1, 0.36], [0.306, 0, 1, 0.36]] as const).map(([x, y, w, h], i) => (
                    <mesh key={i} material={glowEdge} position={[x, y, 0.003]}>
                      <boxGeometry args={[w === 1 ? 0.012 * gPulse : w, h === 1 ? 0.012 * gPulse : h, 0.004]} />
                    </mesh>
                  ))}
                </group>
              ))}
            </>
          )}
        </Part>
        <Part id="door-handle">
          <mesh material={steelBright} position={[0, 0.47, 0.072]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.013, 0.013, 0.68, 20]} /></mesh>
          {[-0.32, 0.32].map((x) => (
            <mesh key={x} material={steelBright} position={[x, 0.47, 0.042]}><boxGeometry args={[0.018, 0.026, 0.05]} /></mesh>
          ))}
        </Part>
      </group>

      {/* ---- storage drawer: brushed stainless front over a black plinth ---- */}
      <Part id="storage-drawer">
        {/* slides out 4130-4170, holds, slides back 4220-4260 (callout 137-142 s) */}
        <group position={[0, 0, drawerOut]}>
          <mesh material={steel} position={[0, -0.38, 0.358]}><boxGeometry args={[0.76, 0.1, 0.02]} /></mesh>
          <mesh material={black} position={[0, -0.333, 0.36]}><boxGeometry args={[0.76, 0.008, 0.016]} /></mesh>
          {/* pan tray behind the front: visible once pulled out */}
          <mesh material={steelDark} position={[0, -0.415, 0.15]}><boxGeometry args={[0.7, 0.006, 0.4]} /></mesh>
          <mesh material={steelDark} position={[-0.347, -0.385, 0.15]}><boxGeometry args={[0.006, 0.066, 0.4]} /></mesh>
          <mesh material={steelDark} position={[0.347, -0.385, 0.15]}><boxGeometry args={[0.006, 0.066, 0.4]} /></mesh>
          <mesh material={steelDark} position={[0, -0.385, -0.05]}><boxGeometry args={[0.7, 0.066, 0.006]} /></mesh>
          {/* slim recessed grip on the front */}
          <mesh material={steelBright} position={[0, -0.34, 0.375]}><boxGeometry args={[0.3, 0.008, 0.012]} /></mesh>
        </group>
        <mesh material={black} position={[0, -0.445, 0.33]}><boxGeometry args={[0.76, 0.03, 0.02]} /></mesh>
      </Part>

      {/* ---- electronic control panel: 6 knobs, digital display, indicator lights ---- */}
      <Part id="control-panel">
        <mesh material={steel} position={[0, 0.31, 0.352]}><boxGeometry args={[0.78, 0.17, 0.008]} /></mesh>
        {/* knob symbols: burner maps (2x2 dots, the lit one is the burner this knob runs), oven function, thermostat */}
        {KNOBS.map((kn, k) => (
          <group key={k} position={[kn.x, 0.37, 0.357]}>
            {kn.burner !== undefined
              ? [0, 1, 2, 3].map((d) => (
                  <mesh key={d} material={d === kn.burner ? black : printGrey} position={[(d % 2 === 0 ? -1 : 1) * 0.005, (d < 2 ? 1 : -1) * 0.004, 0]}>
                    <boxGeometry args={[0.005, 0.005, 0.001]} />
                  </mesh>
                ))
              : <mesh material={black} rotation={[Math.PI / 2, 0, 0]}>{k === 2 ? <boxGeometry args={[0.01, 0.001, 0.01]} /> : <torusGeometry args={[0.005, 0.0012, 6, 16]} />}</mesh>}
          </group>
        ))}
        {/* indicator lights: red = burner heating, yellow = oven switched on */}
        <mesh material={heating ? redOn : redOff} position={[-0.065, 0.375, 0.358]}><sphereGeometry args={[0.005, 12, 12]} /></mesh>
        <mesh material={ovenOn ? yellowOn : yellowOff} position={[0.065, 0.375, 0.358]}><sphereGeometry args={[0.005, 12, 12]} /></mesh>
        {/* maker badge under the display (no brand text) */}
        <mesh material={black} position={[0, 0.258, 0.357]}><boxGeometry args={[0.05, 0.007, 0.001]} /></mesh>
      </Part>
      <Part id="control-knobs">
        {KNOBS.map((kn, k) => {
          const turn = k === 4 ? stoveKnob : k === 3 ? knobTurn : k === 2 ? Math.min(knobTurn, 1) * 0.9 : 0;
          return (
            <group key={k} position={[kn.x, 0.31, 0.356]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh material={steelBright} position={[0, 0.003, 0]}><cylinderGeometry args={[0.031, 0.031, 0.006, 32]} /></mesh>
              <group rotation={[0, turn, 0]}>
                <mesh material={knobSteel} position={[0, 0.02, 0]}><cylinderGeometry args={[0.025, 0.027, 0.03, 32]} /></mesh>
                <mesh material={steelBright} position={[0, 0.0355, 0]}><cylinderGeometry args={[0.022, 0.025, 0.002, 32]} /></mesh>
                <mesh material={black} position={[0, 0.037, -0.011]}><boxGeometry args={[0.003, 0.002, 0.02]} /></mesh>
              </group>
            </group>
          );
        })}
      </Part>
      <Part id="thermostat-gauge">
        {/* digital display: clock before cooking, live oven temperature once the oven is on */}
        <group position={[0, 0.315, 0.357]}>
          <mesh material={blackGlass}><boxGeometry args={[0.13, 0.062, 0.003]} /></mesh>
          <group position={[0, 0.006, 0.002]}>
            {demoOff ? (
              <Digits text="OFF" x0={-0.017} />
            ) : showTemp ? (
              <>
                <Digits text={tempText} x0={-0.04} />
                <group position={[0.018, 0.009, 0]}>
                  <mesh material={segOn}><torusGeometry args={[0.0028, 0.0009, 6, 12]} /></mesh>
                </group>
                <Digits text="C" x0={0.032} />
              </>
            ) : (
              <>
                <Digits text={clockText.slice(0, 2)} x0={-0.036} />
                {colon && [0.005, -0.005].map((y) => <mesh key={y} material={segOn} position={[0, y, 0]}><boxGeometry args={[0.0028, 0.0028, 0.001]} /></mesh>)}
                <Digits text={clockText.slice(2)} x0={0.012} />
              </>
            )}
          </group>
          {/* touch keys: < MENU > */}
          {[-0.03, 0, 0.03].map((x, j) => (
            <mesh key={x} material={printGrey} position={[x, -0.021, 0.002]}><boxGeometry args={[j === 1 ? 0.014 : 0.004, 0.003, 0.001]} /></mesh>
          ))}
        </group>
      </Part>

      {/* ---- stainless cooktop with sealed burners and cast-iron grates ---- */}
      <Part id="cooktop">
        <mesh material={steel} position={[0, COUNTER_Y + 0.004, 0]}><boxGeometry args={[0.8, 0.012, 0.7]} /></mesh>
        {/* raised rim at the back where the glass lid hinges */}
        <mesh material={black} position={[0, COUNTER_Y + 0.016, -0.335]}><boxGeometry args={[0.8, 0.014, 0.03]} /></mesh>
      </Part>
      <Part id="stove-burners">
        {BURNERS.map(([x, z, r], k) => (
          <group key={k} position={[x, COUNTER_Y + 0.01, z]}>
            {/* pressed spill well */}
            <mesh material={steelDark} position={[0, 0.001, 0]}><cylinderGeometry args={[r * 1.55, r * 1.6, 0.002, 32]} /></mesh>
            {/* aluminium burner head with gas ports */}
            <mesh material={alu} position={[0, 0.008, 0]}><cylinderGeometry args={[r, r * 1.05, 0.012, 32]} /></mesh>
            {Array.from({ length: 18 }, (_, j) => {
              const a = (j / 18) * Math.PI * 2;
              return <mesh key={j} material={black} position={[Math.cos(a) * r, 0.012, Math.sin(a) * r]} rotation={[0, -a, 0]}><boxGeometry args={[0.002, 0.003, 0.005]} /></mesh>;
            })}
            {/* black enamel cap; the big front-left burner is a triple crown (wok) */}
            <mesh material={enamelCap} position={[0, 0.017, 0]}><cylinderGeometry args={[r * 0.9, r * 0.95, 0.006, 32]} /></mesh>
            {k === 2 && <mesh material={alu} position={[0, 0.022, 0]}><cylinderGeometry args={[r * 0.5, r * 0.5, 0.006, 24]} /></mesh>}
            {k === 2 && <mesh material={enamelCap} position={[0, 0.026, 0]}><cylinderGeometry args={[r * 0.3, r * 0.3, 0.004, 24]} /></mesh>}
            {/* spark electrode (white ceramic) and flame-failure thermocouple pin, one of each per burner */}
            <group position={[Math.cos(2.4) * (r + 0.012), 0, Math.sin(2.4) * (r + 0.012)]}>
              <mesh material={ceramic} position={[0, 0.01, 0]}><cylinderGeometry args={[0.004, 0.005, 0.02, 10]} /></mesh>
              <mesh material={wire} position={[0, 0.022, 0]}><cylinderGeometry args={[0.0012, 0.0012, 0.006, 6]} /></mesh>
            </group>
            <mesh material={copper} position={[Math.cos(0.9) * (r + 0.01), 0.012, Math.sin(0.9) * (r + 0.01)]}><cylinderGeometry args={[0.0025, 0.0025, 0.024, 8]} /></mesh>
            {k === 1 && Array.from({ length: 12 }, (_, j) => {
              const a = (j / 12) * Math.PI * 2;
              return <Flame key={j} x={Math.cos(a) * 0.045} y={0.014} z={Math.sin(a) * 0.045} level={stove} i={j} frame={frame} scale={0.55} />;
            })}
          </group>
        ))}
      </Part>
      <Part id="stove-grates">
        {[-1, 1].map((side) => {
          const gx = side * 0.195;
          const y = COUNTER_Y + 0.073;
          return (
            <group key={side}>
              {/* outer frame and the middle bar */}
              <mesh material={castIron} position={[gx, y, -0.32]}><boxGeometry args={[0.37, 0.014, 0.016]} /></mesh>
              <mesh material={castIron} position={[gx, y, 0.33]}><boxGeometry args={[0.37, 0.014, 0.016]} /></mesh>
              <mesh material={castIron} position={[gx, y, 0.01]}><boxGeometry args={[0.37, 0.014, 0.014]} /></mesh>
              <mesh material={castIron} position={[gx - 0.177, y, 0.005]}><boxGeometry args={[0.016, 0.014, 0.666]} /></mesh>
              <mesh material={castIron} position={[gx + 0.177, y, 0.005]}><boxGeometry args={[0.016, 0.014, 0.666]} /></mesh>
              {/* rubber-tipped feet */}
              {[[-0.177, -0.32], [0.177, -0.32], [-0.177, 0.33], [0.177, 0.33], [-0.177, 0.01], [0.177, 0.01]].map(([dx, dz], j) => (
                <mesh key={j} material={castIron} position={[gx + dx, COUNTER_Y + 0.038, dz]}><boxGeometry args={[0.014, 0.058, 0.014]} /></mesh>
              ))}
              {/* fingers reaching towards each burner, leaving room for the flame */}
              {BURNERS.filter(([bx]) => Math.sign(bx) === side).map(([bx, bz, r], j) => {
                const g = r + 0.012;
                const z0 = bz < 0 ? -0.32 : 0.01, z1 = bz < 0 ? 0.01 : 0.33;
                const x0 = gx - 0.177, x1 = gx + 0.177;
                const bars: [number, number, number, number][] = [
                  [(x0 + bx - g) / 2, bz, bx - g - x0, 0.012],
                  [(x1 + bx + g) / 2, bz, x1 - bx - g, 0.012],
                  [bx, (z0 + bz - g) / 2, 0.012, bz - g - z0],
                  [bx, (z1 + bz + g) / 2, 0.012, z1 - bz - g],
                ];
                return bars.map(([cx, cz, sx, sz], b) => (
                  <mesh key={`${j}-${b}`} material={castIron} position={[cx, y - 0.001, cz]}><boxGeometry args={[sx, 0.012, sz]} /></mesh>
                ));
              })}
            </group>
          );
        })}
      </Part>

      {/* ---- tinted glass lid, raised at the back ---- */}
      <Part id="glass-lid">
        <group position={[0, COUNTER_Y + 0.025, -0.345]} rotation={[-0.06, 0, 0]}>
          <mesh material={lidGlass} position={[0, 0.21, 0]}><boxGeometry args={[0.77, 0.42, 0.006]} /></mesh>
          <mesh material={black} position={[0, 0.422, 0]}><boxGeometry args={[0.77, 0.01, 0.01]} /></mesh>
          {[-0.33, 0.33].map((x) => (
            <mesh key={x} material={steelBright} position={[x, 0.02, 0.006]}><boxGeometry args={[0.02, 0.045, 0.008]} /></mesh>
          ))}
        </group>
      </Part>
    </group>
  );
};
