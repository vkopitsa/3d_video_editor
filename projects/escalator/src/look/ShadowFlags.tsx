import React from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";

/**
 * Marks every opaque mesh as shadow caster and receiver. Runs after every render of the frame
 * (children mount/unmount per scene), so new meshes are always covered. Glass stays out of the shadow pass.
 */
export const ShadowFlags: React.FC<{ frame: number }> = ({ frame }) => {
  const scene = useThree((s) => s.scene);
  React.useLayoutEffect(() => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.Material;
      const glass = Array.isArray(mat) ? false : (mat.transparent && mat.opacity < 0.9) || ((mat as THREE.MeshPhysicalMaterial).transmission ?? 0) > 0;
      m.castShadow = !glass;
      m.receiveShadow = true;
    });
  }, [scene, frame]);
  return null;
};
