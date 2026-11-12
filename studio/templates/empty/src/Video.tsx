import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { StudioProvider, type StudioInputProps, type AudioTracksData, Captions, type CaptionsConfig, applyCamera, cameraAt, type CameraSettings } from "@studio/contract";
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
    <AbsoluteFill style={{ background: "#0e0f11" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: cam.fov ?? 38, near: 0.05, far: 200, position: cam.p }}
        frameloop="demand" // Player: render only when the frame changes (the renderer forces "never")
        onCreated={({ camera }) => { camera.lookAt(0, 0, 0); }}
      >
        {/* The provider lives inside the canvas: React context does not cross the R3F reconciler boundary. */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
          <CameraRig frame={frame} />
          <color attach="background" args={["#0e0f11"]} />
          <ambientLight intensity={0.4} />
          <directionalLight position={[4, 6, 5]} intensity={2} />
        </StudioProvider>
      </ThreeCanvas>
      <AudioTracks data={audioTracks as AudioTracksData} />
      {(studio as { captions?: CaptionsConfig }).captions?.burnIn && <Captions lang={(studio as { captions?: CaptionsConfig }).captions?.active} />}
    </AbsoluteFill>
  );
};
