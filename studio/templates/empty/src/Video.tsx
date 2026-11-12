import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { StudioProvider, type StudioInputProps, type AudioTracksData, Captions, type CaptionsConfig, applyCamera, type CameraSettings } from "@studio/contract";
import { AudioTracks } from "./AudioTracks";
import audioTracks from "../audio-tracks.json";
import studio from "../studio.json";

export const Video: React.FC<StudioInputProps> = ({ editor = false, quality = "final", onPick, onHover }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  // studio.json `camera` (Edit > Camera): distance multiplier, fov override, height offset.
  const settings = (studio as { camera?: CameraSettings }).camera;
  const cam = { fov: settings?.fov, p: applyCamera([0, 1.6, 6], [0, 0, 0], settings).p };
  return (
    <AbsoluteFill style={{ background: "#0e0f11" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: cam.fov ?? 38, near: 0.05, far: 200, position: cam.p }}
        frameloop="demand" // Player: render only when the frame changes (the renderer forces "never")
        onCreated={({ camera }) => { camera.lookAt(0, 0, 0); }}
      >
        {/* The provider lives inside the canvas: React context does not cross the R3F reconciler boundary. */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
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
