import React from "react";
import * as THREE from "three";
import { Part } from "@studio/contract";
import { FLOOR_Y, keyed, mat } from "./anim";

/**
 * The room shell around the kitchen: side walls, ceiling, a tall pantry in the left corner,
 * a second window on the left wall and a doorway on the right wall.
 * The front stays open behind the camera. Big shell meshes never cast shadows (`noShadow`),
 * otherwise the ceiling and walls would block the sun light.
 */
export const ROOM = { xl: -4.2, xr: 4.75, zb: -0.62, zf: 16, top: 3.25 } as const;

type V3 = [number, number, number];
const NS = { noShadow: true };

export const wallPaint = mat("#e3d2b8", 0.92);
const ceilingM = mat("#f3ece0", 0.95, 0, "#7a6a55", 0.55); // faint glow: nothing lights the ceiling from above
const trimM = mat("#f6f1e7", 0.6);
const lampOn = mat("#fff6dc", 0.3, 0, "#ffe9b8", 2.2);
const pantryM = mat("#8a5632", 0.6);
const pantryPanel = mat("#7b4a2a", 0.7);
const brass = mat("#b58a3c", 0.4, 0.8);
const doorWood = mat("#6a4126", 0.6);
const hallM = mat("#3a2a1e", 0.9);
const frameM = mat("#2b2d30", 0.5);

const Box: React.FC<{ p: V3; s: V3; m: THREE.Material; ns?: boolean }> = ({ p, s, m, ns }) => (
  <mesh material={m} position={p} userData={ns ? NS : undefined}><boxGeometry args={s} /></mesh>
);

const { xl, xr, zb, zf, top } = ROOM;
const depth = zf - zb;
const zc = (zb + zf) / 2;
const wallH = top - FLOOR_Y;
const yc = (top + FLOOR_Y) / 2;

export const RoomShell: React.FC<{ frame: number }> = ({ frame }) => {
  const dusk = keyed(frame, [[0, 0], [9000, 1]]);
  const sky = new THREE.Color("#9fd0f0").lerp(new THREE.Color("#2a2f5a"), dusk);
  const garden = new THREE.Color("#5f8a4a").lerp(new THREE.Color("#1d2a24"), dusk);
  return (
    <>
      <Part id="kitchen-wall-left">
        <Box p={[xl - 0.02, yc, zc]} s={[0.04, wallH, depth]} m={wallPaint} ns />
        {/* baseboard */}
        <Box p={[xl + 0.01, FLOOR_Y + 0.06, zc]} s={[0.02, 0.12, depth]} m={trimM} ns />
      </Part>
      <Part id="kitchen-wall-right">
        <Box p={[xr + 0.02, yc, zc]} s={[0.04, wallH, depth]} m={wallPaint} ns />
        <Box p={[xr - 0.01, FLOOR_Y + 0.06, zc]} s={[0.02, 0.12, depth]} m={trimM} ns />
      </Part>
      <Part id="kitchen-ceiling">
        <Box p={[(xl + xr) / 2, top + 0.02, zc]} s={[xr - xl, 0.04, depth]} m={ceilingM} ns />
        {/* crown moulding along the back and both sides */}
        <Box p={[(xl + xr) / 2, top - 0.04, zb + 0.04]} s={[xr - xl, 0.08, 0.08]} m={trimM} ns />
        <Box p={[xl + 0.04, top - 0.04, zc]} s={[0.08, 0.08, depth]} m={trimM} ns />
        <Box p={[xr - 0.04, top - 0.04, zc]} s={[0.08, 0.08, depth]} m={trimM} ns />
        {/* recessed downlights */}
        {[-2.6, -0.9, 0.9, 2.6].flatMap((x) => [0.9, 2.9].map((z) => (
          <group key={`${x}:${z}`} position={[x, top - 0.001, z]}>
            <mesh material={trimM} rotation={[Math.PI / 2, 0, 0]} userData={NS}><torusGeometry args={[0.07, 0.012, 8, 24]} /></mesh>
            <mesh material={lampOn} rotation={[Math.PI / 2, 0, 0]} userData={NS}><circleGeometry args={[0.06, 24]} /></mesh>
          </group>
        )))}
      </Part>

      {/* tall pantry cabinets built into the left corner, next to the fridge */}
      <Part id="pantry-cabinets">
        <group position={[xl + 0.3, 0, 1.2]}>
          <Box p={[0, FLOOR_Y + 1.2, 0]} s={[0.6, 2.4, 1.5]} m={pantryM} />
          {/* crown on top and a recessed toe kick */}
          <Box p={[0.02, FLOOR_Y + 2.43, 0]} s={[0.64, 0.06, 1.54]} m={pantryM} />
          {[-0.375, 0.375].map((dz) => (
            <group key={dz}>
              {/* tall lower door and short upper door per column */}
              <Box p={[0.305, FLOOR_Y + 0.9, dz]} s={[0.012, 1.55, 0.7]} m={pantryM} />
              <Box p={[0.312, FLOOR_Y + 0.9, dz]} s={[0.006, 1.4, 0.56]} m={pantryPanel} />
              <Box p={[0.305, FLOOR_Y + 2.0, dz]} s={[0.012, 0.6, 0.7]} m={pantryM} />
              <Box p={[0.312, FLOOR_Y + 2.0, dz]} s={[0.006, 0.46, 0.56]} m={pantryPanel} />
              <Box p={[0.325, FLOOR_Y + 1.15, dz + (dz < 0 ? 0.3 : -0.3)]} s={[0.018, 0.28, 0.014]} m={brass} />
            </group>
          ))}
          <Box p={[0.29, FLOOR_Y + 0.05, 0]} s={[0.01, 0.1, 1.5]} m={mat("#3e2412", 0.9)} />
        </group>
      </Part>

      {/* second window on the left wall: garden and sky, dusk follows the main window */}
      <Part id="side-window">
        <group position={[xl + 0.005, 1.35, 3.2]}>
          <mesh position={[0, 0.25, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.4, 1.0]} /><meshBasicMaterial color={sky} /></mesh>
          <mesh position={[0, -0.45, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.4, 0.4]} /><meshBasicMaterial color={garden} /></mesh>
          {/* frame, mullions and sill */}
          {([[0, 0.72, 1.5, 0.07], [0, -0.72, 1.5, 0.07], [0, 0, 0.07, 1.5], [0, 0, 1.5, 0.04]] as [number, number, number, number][]).map(([z, y, w, h], i) => (
            <Box key={i} p={[0.02, y, z]} s={[0.04, h, w]} m={trimM} />
          ))}
          {[-0.72, 0.72].map((z) => <Box key={z} p={[0.02, 0, z]} s={[0.04, 1.5, 0.07]} m={trimM} />)}
          {[-0.35, 0.35].map((z) => <Box key={`m${z}`} p={[0.015, 0, z]} s={[0.02, 1.44, 0.025]} m={trimM} />)}
          <Box p={[0.08, -0.77, 0]} s={[0.16, 0.035, 1.6]} m={trimM} />
          {/* potted herb on the sill */}
          <mesh material={mat("#e8e2d6", 0.6)} position={[0.08, -0.7, 0.3]}><cylinderGeometry args={[0.05, 0.04, 0.1, 14]} /></mesh>
          <mesh material={mat("#4f7a32", 0.8)} position={[0.08, -0.6, 0.3]}><sphereGeometry args={[0.08, 12, 10]} /></mesh>
        </group>
      </Part>

      {/* doorway to the hall on the right wall, with a framed picture beside it */}
      <Part id="kitchen-doorway">
        <group position={[xr - 0.005, 0, 2.6]}>
          <mesh position={[0, FLOOR_Y + 1.05, 0]} rotation={[0, -Math.PI / 2, 0]} material={hallM}><planeGeometry args={[0.9, 2.1]} /></mesh>
          {[-0.48, 0.48].map((z) => <Box key={z} p={[-0.02, FLOOR_Y + 1.08, z]} s={[0.04, 2.16, 0.07]} m={trimM} />)}
          <Box p={[-0.02, FLOOR_Y + 2.13, 0]} s={[0.04, 0.07, 1.03]} m={trimM} />
          {/* door standing half open into the room */}
          <group position={[-0.02, 0, 0.45]} rotation={[0, 0.9, 0]}>
            <Box p={[0, FLOOR_Y + 1.03, -0.44]} s={[0.04, 2.04, 0.86]} m={doorWood} />
            <mesh material={brass} position={[-0.03, FLOOR_Y + 1.0, -0.8]}><sphereGeometry args={[0.025, 10, 8]} /></mesh>
          </group>
          {/* framed autumn picture */}
          <group position={[-0.015, 1.4, 1.5]}>
            <Box p={[0, 0, 0]} s={[0.025, 0.62, 0.82]} m={frameM} />
            <mesh position={[-0.014, 0.08, 0]} rotation={[0, -Math.PI / 2, 0]} material={mat("#e9a24a", 0.8)}><planeGeometry args={[0.7, 0.34]} /></mesh>
            <mesh position={[-0.014, -0.16, 0]} rotation={[0, -Math.PI / 2, 0]} material={mat("#8a3b1c", 0.8)}><planeGeometry args={[0.7, 0.18]} /></mesh>
          </group>
        </group>
      </Part>
    </>
  );
};
