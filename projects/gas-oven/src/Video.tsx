import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { StudioProvider, type StudioInputProps, type AudioTracksData, Captions, type CaptionsConfig, applyCamera, cameraAt, type CameraSettings } from "@studio/contract";
import { Oven } from "./Oven";
import { Turkey, Pies, GravyPot, CranberryBowl } from "./Food";
import { Room, Furniture, Window, Pumpkins, Corn, Cornucopia, Plates, Candles, Wreath, Garland, FairyLights, FallingLeaves } from "./Decor";
import { CalloutMarker, CalloutCard } from "./Callouts";
import { AudioTracks } from "./AudioTracks";
import audioTracks from "../audio-tracks.json";
import studio from "../studio.json";

/** Applies studio.json camera settings (animated by camera.keys) as a pure function of the frame. */
const CameraRig: React.FC<{ frame: number }> = ({ frame }) => {
  const { camera, invalidate } = useThree();
  React.useLayoutEffect(() => {
    const cs = cameraAt((studio as { camera?: CameraSettings }).camera, frame);
    camera.position.set(...applyCamera([0, 1.6, 6], [0, 0, 0], cs).p);
    camera.lookAt(0, 0, 0);
    if (cs?.fov !== undefined && camera instanceof THREE.PerspectiveCamera) camera.fov = cs.fov;
    camera.updateProjectionMatrix();
    invalidate();
  }, [frame, camera, invalidate]);
  return null;
};

export const Video: React.FC<StudioInputProps> = ({ editor = false, quality = "final", onPick, onHover }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  // studio.json `camera` (Edit > Camera): distance multiplier, fov override, height offset.
  const settings = (studio as { camera?: CameraSettings }).camera;
  const cs = cameraAt(settings, frame);
  const cam = { fov: cs?.fov, p: applyCamera([0, 1.6, 6], [0, 0, 0], cs).p };
  return (
    <AbsoluteFill style={{ background: "#2a1a10" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: cam.fov ?? 38, near: 0.05, far: 200, position: cam.p }}
        frameloop="demand" // Player: render only when the frame changes (the renderer forces "never")
        onCreated={({ camera }) => { camera.lookAt(0, 0, 0); }}
      >
        {/* The provider lives inside the canvas: React context does not cross the R3F reconciler boundary. */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
          <CameraRig frame={frame} />
          <color attach="background" args={["#2a1a10"]} />
          <ambientLight intensity={0.7} />
          <hemisphereLight args={["#ffe9c9", "#5a3a22", 0.9]} />
          <directionalLight position={[4, 6, 5]} intensity={1.8} color="#fff0d8" />
          <directionalLight position={[-5, 3, 4]} intensity={0.6} color="#ffc890" />
          {/* Slow, deterministic sway of the whole kitchen so the fixed camera sees it from changing angles. */}
          <group rotation={[0, Math.sin(frame * 0.0042) * 0.32, 0]}>
            <Room />
            <Furniture />
            <Window frame={frame} />
            <Oven frame={frame} />
            <GravyPot frame={frame} />
            <Turkey frame={frame} />
            <Pies frame={frame} />
            <CranberryBowl />
            <Pumpkins />
            <Corn />
            <Cornucopia />
            <Plates />
            <Candles frame={frame} />
            <Wreath />
            <Garland frame={frame} />
            <FairyLights frame={frame} />
            <FallingLeaves frame={frame} />
            <CalloutMarker frame={frame} />
          </group>
        </StudioProvider>
      </ThreeCanvas>
      <CalloutCard frame={frame} />
      <AudioTracks data={audioTracks as AudioTracksData} />
      {(studio as { captions?: CaptionsConfig }).captions?.burnIn && <Captions lang={(studio as { captions?: CaptionsConfig }).captions?.active} />}
    </AbsoluteFill>
  );
};
