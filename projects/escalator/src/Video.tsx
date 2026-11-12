import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { MainEscalator } from "./Main";
import { MovingWalk, Spiral, HORIZONTAL, INCLINED } from "./Others";
import { StudioProvider, type StudioInputProps, type AudioTracksData, Captions, type CaptionsConfig, applyCamera, cameraAt, type CameraSettings } from "@studio/contract";
import { AudioTracks } from "./AudioTracks";
import audioTracks from "../audio-tracks.json";
import studio from "../studio.json";
import { camera } from "./timeline";
import * as THREE from "three";
import { Station, EnvironmentMap } from "./look/Environment";
import { Lighting } from "./look/Lighting";
import { ShadowFlags } from "./look/ShadowFlags";
import { Post } from "./look/Post";

const settings = (studio as { camera?: CameraSettings }).camera; // studio.json `camera`: distance / fov / heightOffset

const CameraRig: React.FC<{ t: number; frame: number }> = ({ t, frame }) => {
  const { camera: cam, invalidate } = useThree();
  React.useLayoutEffect(() => {
    const k = camera(t);
    const cs = cameraAt(settings, frame); // static settings unless studio.json camera.keys animate them
    const { p, t: tg } = applyCamera(k.p, k.t, cs);
    cam.position.set(...p);
    cam.lookAt(...tg);
    if (cs?.fov !== undefined && cam instanceof THREE.PerspectiveCamera) cam.fov = cs.fov;
    cam.updateProjectionMatrix();
    invalidate();
  }, [t, frame, cam, invalidate]);
  return null;
};

export const Video: React.FC<StudioInputProps> = ({ editor = false, quality = "final", onPick, onHover }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const c = (a: number[], b: number[]) => interpolate(t, a, b, { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const clad = c([20, 24, 287, 292], [1, 0.08, 0.08, 1]);
  const plate = c([20, 24, 287, 292], [1, 0.12, 0.12, 1]);
  const others = t >= 250;
  return (
    <AbsoluteFill style={{ background: "#2a2d33" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: 38, near: 0.05, far: 200, position: [0, 3, 10] }}
        shadows="variance"
        frameloop="demand" // Player: render only when the frame changes (the renderer forces "never")
        gl={{ toneMapping: THREE.NoToneMapping }} // tone mapping lives in <Post> (both qualities)
      >
        {/*
          React context does not cross the R3F reconciler boundary: a provider outside
          <ThreeCanvas> would leave useStudio() in <Part> empty and clicks would never fire.
          So the provider lives inside the canvas.
        */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
        <CameraRig t={t} frame={frame} />
        <EnvironmentMap />
        <Lighting quality={quality} t={t} />
        <Station />
        <ShadowFlags frame={frame} />
        <MainEscalator t={t} frame={frame} clad={clad} plate={plate} />
        {others && (
          <>
            <MovingWalk prof={HORIZONTAL} z={-6} t={t} />
            <MovingWalk prof={INCLINED} z={-12} t={t} />
            <Spiral pos={[5, 0, -20]} t={t} />
          </>
        )}
        <Post quality={quality} t={t} frame={frame} />
        </StudioProvider>
      </ThreeCanvas>
      <AudioTracks data={audioTracks as AudioTracksData} />
      {(studio as { captions?: CaptionsConfig }).captions?.burnIn && <Captions lang={(studio as { captions?: CaptionsConfig }).captions?.active} />}
    </AbsoluteFill>
  );
};
