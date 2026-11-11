import React from "react";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { MainEscalator } from "./Main";
import { MovingWalk, Spiral, HORIZONTAL, INCLINED } from "./Others";
import { StudioProvider, type StudioInputProps } from "@studio/contract";
import { camera } from "./timeline";

const CameraRig: React.FC<{ t: number }> = ({ t }) => {
  const { camera: cam, invalidate } = useThree();
  React.useLayoutEffect(() => {
    const { p, t: tg } = camera(t);
    cam.position.set(...p);
    cam.lookAt(...tg);
    cam.updateProjectionMatrix();
    invalidate();
  }, [t, cam, invalidate]);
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
    <AbsoluteFill style={{ background: "linear-gradient(#eef2f6, #d4dbe3)" }}>
      <ThreeCanvas width={width} height={height} camera={{ fov: 38, near: 0.05, far: 200, position: [0, 3, 10] }}>
        {/*
          React context does not cross the R3F reconciler boundary: a provider outside
          <ThreeCanvas> would leave useStudio() in <Part> empty and clicks would never fire.
          So the provider lives inside the canvas.
        */}
        <StudioProvider value={{ editor, quality, onPick, onHover, frame }}>
        <CameraRig t={t} />
        <ambientLight intensity={0.55} />
        <hemisphereLight args={["#ffffff", "#9aa4b0", 0.6]} />
        <directionalLight position={[6, 12, 9]} intensity={1.6} />
        <directionalLight position={[-6, 4, -8]} intensity={0.5} />
        <MainEscalator t={t} frame={frame} clad={clad} plate={plate} />
        {others && (
          <>
            <MovingWalk prof={HORIZONTAL} z={-6} t={t} />
            <MovingWalk prof={INCLINED} z={-12} t={t} color="#b8d0c4" />
            <Spiral pos={[5, 0, -20]} t={t} />
          </>
        )}
        </StudioProvider>
      </ThreeCanvas>
    </AbsoluteFill>
  );
};
