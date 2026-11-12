import React from "react";
import { AbsoluteFill } from "remotion";
import { cameraAt, type CameraSettings } from "@studio/contract";
import studio from "../studio.json";
import { callouts, type Callout } from "./calloutData";
import { clamp01, mat } from "./anim";
import { piePos, turkeyPos } from "./Food";

const FPS = 30;
const FADE = 12;
const arrowMat = mat("#ffd23f", 0.4, 0, "#ffb300", 2.5);

const active = (frame: number): { c: Callout; i: number } | null => {
  const i = callouts.findIndex((c) => frame >= c.from * FPS && frame < c.to * FPS);
  return i < 0 ? null : { c: callouts[i], i };
};

const fade = (frame: number, c: Callout) => clamp01(Math.min((frame - c.from * FPS) / FADE, (c.to * FPS - frame) / FADE));

/** A bobbing arrow in the 3D scene pointing at the part that is being explained. */
export const CalloutMarker: React.FC<{ frame: number }> = ({ frame }) => {
  const a = active(frame);
  if (!a) return null;
  const { c } = a;
  let p: [number, number, number];
  if (Array.isArray(c.at)) p = c.at;
  else {
    const base = c.at.follow === "turkey" ? turkeyPos(frame) : piePos(frame, c.at.follow === "pie-a" ? 0 : 1);
    p = [base[0] + c.at.off[0], base[1] + c.at.off[1], base[2] + c.at.off[2]];
  }
  const d = cameraAt((studio as { camera?: CameraSettings }).camera, frame)?.distance ?? 1;
  const s = 0.3 * d * fade(frame, c);
  const bob = Math.sin(frame * 0.2) * 0.2 * s;
  return (
    <group position={[p[0], p[1] + s * 0.5 + bob, p[2]]} scale={s}>
      <mesh material={arrowMat} rotation={[Math.PI, 0, 0]}><coneGeometry args={[0.22, 0.5, 16]} /></mesh>
      <mesh material={arrowMat} position={[0, 0.45, 0]}><cylinderGeometry args={[0.07, 0.07, 0.5, 12]} /></mesh>
    </group>
  );
};

/** Info card (HTML overlay): part name, how it works, why it is needed. */
export const CalloutCard: React.FC<{ frame: number }> = ({ frame }) => {
  const a = active(frame);
  if (!a) return null;
  const { c, i } = a;
  const o = fade(frame, c);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{
        position: "absolute", top: 56, left: 56, width: 640, padding: "22px 28px", borderRadius: 18,
        background: "rgba(24,14,8,0.82)", borderLeft: "8px solid #ffb300", color: "#fff",
        fontFamily: "Inter, system-ui, sans-serif", opacity: o, transform: `translateX(${(1 - o) * -40}px)`,
      }}>
        <div style={{ fontSize: 20, color: "#ffb300", letterSpacing: 1.5, textTransform: "uppercase" }}>Part {i + 1} of {callouts.length}</div>
        <div style={{ fontSize: 44, fontWeight: 700, margin: "4px 0 14px" }}>{c.title}</div>
        <div style={{ fontSize: 26, lineHeight: 1.3 }}><b style={{ color: "#ffd23f" }}>How: </b>{c.how}</div>
        <div style={{ fontSize: 26, lineHeight: 1.3, marginTop: 10 }}><b style={{ color: "#7fd1ff" }}>Why: </b>{c.why}</div>
      </div>
    </AbsoluteFill>
  );
};
