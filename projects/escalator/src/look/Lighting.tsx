import React from "react";
import * as THREE from "three";
import type { Quality } from "@studio/contract";
import { camera } from "../timeline";

export const SHADOW_MAP: Record<Quality, number> = { draft: 1024, final: 4096 };

// VSM blur is in shadow-map texels: scale with map size so draft and final penumbrae match.
const BLUR_TEXELS_AT_FINAL = 6;
const KEY_DIR = new THREE.Vector3(0.35, 1, 0.5).normalize();

/**
 * Key light whose shadow frustum is fitted deterministically to the camera shot at time t,
 * plus a weak fill and dim ambient (the HDRI supplies most of the fill).
 */
export const Lighting: React.FC<{ quality: Quality; t: number }> = ({ quality, t }) => {
  const key = React.useRef<THREE.DirectionalLight>(null);
  const size = SHADOW_MAP[quality];
  const { p, t: tg } = camera(t);
  const dist = Math.hypot(p[0] - tg[0], p[1] - tg[1], p[2] - tg[2]);
  const half = Math.min(26, Math.max(5, dist * 1.1 + 2));
  const [fx, fy, fz] = tg;
  React.useLayoutEffect(() => {
    const l = key.current;
    if (!l) return;
    l.position.set(fx + KEY_DIR.x * 50, fy + KEY_DIR.y * 50, fz + KEY_DIR.z * 50);
    l.target.position.set(fx, fy, fz);
    l.target.updateMatrixWorld();
    const c = l.shadow.camera;
    c.left = -half; c.right = half; c.top = half; c.bottom = -half;
    c.near = 1; c.far = 120;
    c.updateProjectionMatrix();
    if (l.shadow.mapSize.x !== size) {
      l.shadow.mapSize.set(size, size);
      l.shadow.map?.dispose();
      l.shadow.map = null;
    }
  }, [half, size, fx, fy, fz]);
  return (
    <>
      <ambientLight intensity={0.03} />
      <hemisphereLight args={["#e8eeff", "#6b6a66", 0.08]} />
      <directionalLight
        ref={key}
        intensity={2.8}
        color="#fff4e2"
        castShadow
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={BLUR_TEXELS_AT_FINAL * size / SHADOW_MAP.final}
        shadow-blurSamples={16}
      />
      <directionalLight position={[-8, 6, -10]} intensity={0.25} color="#cfe0ff" />
    </>
  );
};
