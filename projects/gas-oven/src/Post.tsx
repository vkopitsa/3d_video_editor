import React from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";

/** Filmic finish: bloom on flames and lights, ACES tone mapping and a soft vignette. Renders once per frame; no history. */
export const Post: React.FC = () => {
  const { gl, scene, camera, size } = useThree();
  const rig = React.useMemo(() => {
    const composer = new EffectComposer(gl, { multisampling: 4, frameBufferType: THREE.HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.9, luminanceSmoothing: 0.4, intensity: 0.35, radius: 0.75, levels: 6 });
    const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    composer.addPass(new EffectPass(camera, bloom, vignette, tone));
    return composer;
  }, [gl, scene, camera]);
  React.useEffect(() => { rig.setSize(size.width, size.height, false); }, [rig, size.width, size.height]);
  React.useEffect(() => () => rig.dispose(), [rig]);
  useFrame(() => { rig.render(1 / 30); }, 1);
  return null;
};
