import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { StudioProvider, type StudioInputProps, type AudioTracksData, Captions, type CaptionsConfig, applyCamera, cameraAt, type CameraSettings } from "@studio/contract";
import { Oven } from "./Oven";
import { Turkey, Pies, GravyPot, CranberryBowl } from "./Food";
import { Room, Furniture, Window, Pumpkins, Corn, Cornucopia, Plates, Candles, Wreath, Garland, FairyLights, FallingLeaves } from "./Decor";
import { Backsplash, CabinetDoors, Sink, Fridge, Shelf, Utensils, CounterRight, CounterItems, Rug, Pendants, Curtains } from "./Kitchen";
import { Ghost } from "./Ghost";
import { RoomShell } from "./Room";
import { Post } from "./Post";
import { focusAt, focusState } from "./focus";
import { sway } from "./anim";
import { AudioTracks } from "./AudioTracks";
import audioTracks from "../audio-tracks.json";
import studio from "../studio.json";

/** Applies studio.json camera settings (animated by camera.keys) as a pure function of the frame. */
const OFFSET: [number, number, number] = [0, 1.6, 6];
/** Camera position/target for a frame: looks at the focus point (rotated with the kitchen sway); distance/fov come from studio.json keys. */
const rigAt = (frame: number) => {
  const cs = cameraAt((studio as { camera?: CameraSettings }).camera, frame);
  const [x, y, z] = focusAt(frame);
  const a = sway(frame);
  const t: [number, number, number] = [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  const p = applyCamera([t[0] + OFFSET[0], t[1] + OFFSET[1], t[2] + OFFSET[2]], t, cs).p;
  return { cs, t, p };
};

/** Applies the focus + studio.json camera settings as a pure function of the frame. */
const CameraRig: React.FC<{ frame: number }> = ({ frame }) => {
  const { camera, invalidate } = useThree();
  React.useLayoutEffect(() => {
    const { cs, t, p } = rigAt(frame);
    camera.position.set(...p);
    camera.lookAt(...t);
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
    const rig = rigAt(frame);
  const { cs, p } = rig;
  const focusK = focusState(frame).k;
  const cam = { fov: cs?.fov, p };
  return (
    <AbsoluteFill style={{ background: "#2a1a10" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: cam.fov ?? 38, near: 0.05, far: 200, position: cam.p }}
        shadows
        gl={{ toneMapping: THREE.NoToneMapping }} // tone mapping lives in <Post>
        frameloop="demand" // Player: render only when the frame changes (the renderer forces "never")
        onCreated={({ camera }) => { camera.lookAt(...rigAt(frame).t); }}
      >
        {/* The provider lives inside the canvas: React context does not cross the R3F reconciler boundary. */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
          <CameraRig frame={frame} />
          <color attach="background" args={["#2a1a10"]} />
          <ambientLight intensity={0.7 + 0.9 * focusK} />
          {/* A soft key light that follows the part being explained. */}
          <pointLight position={[rig.t[0] + 0.5, rig.t[1] + 0.7, rig.t[2] + 1.6]} intensity={4 * focusK} distance={5} decay={1.5} color="#fff1dc" />
          <hemisphereLight args={["#ffe9c9", "#5a3a22", 0.9]} />
          <directionalLight position={[3, 6, 5]} intensity={1.8} color="#fff0d8" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
            shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-3} shadow-camera-near={1} shadow-camera-far={20} />
          <directionalLight position={[-5, 3, 4]} intensity={0.6} color="#ffc890" />
          {/* Slow, deterministic sway of the whole kitchen so the fixed camera sees it from changing angles. */}
          <group rotation={[0, sway(frame), 0]}>
            <Room />
            <RoomShell frame={frame} />
            <Furniture />
            <Backsplash />
            <CabinetDoors />
            <Sink />
            <Fridge />
            <Shelf />
            <Utensils />
            <CounterRight />
            <CounterItems />
            <Rug />
            <Pendants />
            <Curtains />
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
          </group>
          <Ghost frame={frame} />
          <Post />
        </StudioProvider>
      </ThreeCanvas>
      <AudioTracks data={audioTracks as AudioTracksData} />
      {(studio as { captions?: CaptionsConfig }).captions?.burnIn && <Captions lang={(studio as { captions?: CaptionsConfig }).captions?.active} />}
    </AbsoluteFill>
  );
};
