import React from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { BloomEffect, DepthOfFieldEffect, EffectComposer, EffectPass, RenderPass } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import type { Quality } from "@studio/contract";
import { GradeEffect } from "./GradeEffect";
import { postParams } from "./postParams";

/**
 * Film camera layer.
 *  - Both qualities: tone mapping + colour grade (so draft and final look the same).
 *  - final only: N8AO ambient occlusion, depth of field, bloom.
 * Everything is a pure function of the frame number (no TAA, no accumulation, no motion blur), and the
 * composer renders exactly once per advance(): it takes over rendering through a priority-1 useFrame.
 */
export const Post: React.FC<{ quality: Quality; t: number; frame: number }> = ({ quality, t, frame }) => {
  const { gl, scene, camera, size, viewport } = useThree();
  const final = quality === "final";

  const rig = React.useMemo(() => {
    const composer = new EffectComposer(gl, { multisampling: final ? 8 : 4, frameBufferType: THREE.HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    let ao: N8AOPostPass | null = null;
    let dof: DepthOfFieldEffect | null = null;
    const grade = new GradeEffect();
    if (final) {
      ao = new N8AOPostPass(scene, camera, size.width, size.height);
      ao.configuration.accumulate = false; // no temporal accumulation: every frame stands alone
      ao.configuration.aoRadius = 0.7;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.aoSamples = 32;
      ao.configuration.denoiseSamples = 8;
      ao.configuration.denoiseRadius = 8;
      composer.addPass(ao);
      dof = new DepthOfFieldEffect(camera, { resolutionScale: 0.75 });
      dof.target = null;
      composer.addPass(new EffectPass(camera, dof));
      const bloom = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.7,
        luminanceSmoothing: 0.5,
        intensity: 0.16,
        radius: 0.7,
        levels: 7,
      });
      composer.addPass(new EffectPass(camera, bloom, grade));
    } else {
      composer.addPass(new EffectPass(camera, grade));
    }
    return { composer, ao, dof, grade };
  }, [gl, scene, camera, final]);

  React.useEffect(() => {
    rig.composer.setSize(size.width, size.height, false);
  }, [rig, size.width, size.height, viewport.dpr]);

  React.useEffect(
    () => () => {
      rig.composer.dispose();
      // N8AO's full-screen quads are not Passes/Materials, so composer.dispose() misses them.
      const ao = rig.ao as unknown as Record<string, { dispose?: () => void } | undefined> | null;
      if (ao) for (const k of ["copyQuad", "accumulationQuad", "depthDownsampleQuad", "effectShaderQuad", "effectCompositerQuad", "poissonBlurQuad"]) ao[k]?.dispose?.();
    },
    [rig],
  );

  React.useLayoutEffect(() => {
    rig.grade.frame = frame;
    if (rig.dof && rig.ao) {
      const p = postParams(t);
      rig.ao.configuration.aoRadius = p.aoRadius;
      rig.ao.configuration.intensity = p.aoIntensity;
      rig.dof.cocMaterial.focusDistance = p.focusDistance;
      rig.dof.cocMaterial.focusRange = p.focusRange;
      rig.dof.bokehScale = p.bokehScale;
    }
  }, [rig, t, frame]);

  // Priority > 0: R3F skips its own gl.render, so each advance() produces exactly one composed frame.
  useFrame(() => {
    rig.composer.render(1 / 30); // constant delta: nothing depends on wall-clock time
  }, 1);
  return null;
};
