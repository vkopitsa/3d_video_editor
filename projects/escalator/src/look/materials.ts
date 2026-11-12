import React from "react";
import * as THREE from "three";
import { brushedMaps, castMaps, oilyMaps, peelMaps, rubberMaps, stoneMaps } from "./textures";

/**
 * Shared physically based material library. Every kind is created once (lazily, because the
 * procedural maps need a canvas) and reused by every mesh. A part that is being highlighted or faded
 * borrows a private clone of its kind for those frames only (see `M`).
 */
export type MatKind =
  | "steelBrushed" | "claddingSteel" | "aluminiumCast" | "chainSteel" | "steelMachined" | "rubberMatte" | "handrailRubber"
  | "paintedTruss" | "glass" | "yellowEdge" | "motorPaint" | "gearboxPaint" | "brakeRed" | "plasticWhite"
  | "plasticRed" | "bristle" | "trackBlue" | "trackGreen" | "blackPaint" | "slab" | "pedestal" | "springSteel";

const N2 = (s: number) => new THREE.Vector2(s, s);

const make = (k: MatKind): THREE.MeshStandardMaterial => {
  switch (k) {
    case "steelBrushed":
    case "claddingSteel": {
      const m = brushedMaps();
      return new THREE.MeshPhysicalMaterial({
        color: "#b0bccb", metalness: 0.85, roughness: 0.26, vertexColors: k === "claddingSteel", roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.3),
        anisotropy: 0.85, side: k === "claddingSteel" ? THREE.DoubleSide : THREE.FrontSide,
      });
    }
    case "aluminiumCast": {
      const m = castMaps();
      // satin die-cast: smooth grey metal, only a whisper of grain
      return new THREE.MeshStandardMaterial({ color: "#979da4", metalness: 0.9, roughness: 0.32, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.06) });
    }
    case "chainSteel": {
      const m = oilyMaps();
      return new THREE.MeshStandardMaterial({ color: "#55595e", metalness: 0.85, roughness: 0.5, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.15) });
    }
    case "steelMachined": {
      const m = castMaps();
      return new THREE.MeshStandardMaterial({ color: "#a4a9ae", metalness: 0.85, roughness: 0.55, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.15) });
    }
    case "springSteel":
      return new THREE.MeshStandardMaterial({ color: "#8e9296", metalness: 1, roughness: 0.28 });
    case "rubberMatte": {
      const m = rubberMaps();
      return new THREE.MeshStandardMaterial({ color: "#171718", metalness: 0, roughness: 0.82, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.6) });
    }
    case "handrailRubber": {
      // handrail tubes run ~20 m along U and 0.28 m around V: tile the grain so it stays isotropic
      const m = rubberMaps();
      const n = m.normal.clone();
      const r = m.rough.clone();
      for (const t of [n, r]) {
        t.repeat.set(70, 1);
        t.needsUpdate = true;
      }
      return new THREE.MeshStandardMaterial({ color: "#171718", metalness: 0, roughness: 0.8, roughnessMap: r, normalMap: n, normalScale: N2(0.5) });
    }
    case "bristle":
      return new THREE.MeshStandardMaterial({ color: "#1c1c1d", metalness: 0, roughness: 0.95 });
    case "paintedTruss": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#4a6784", metalness: 0.15, roughness: 0.5, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.5), clearcoat: 0.25, clearcoatRoughness: 0.5 });
    }
    case "glass":
      return new THREE.MeshPhysicalMaterial({
        color: "#d6efee", metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.012, ior: 1.5,
        attenuationColor: new THREE.Color("#9fd6c8"), attenuationDistance: 1.2, specularIntensity: 1, side: THREE.DoubleSide,
      });
    case "yellowEdge": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#d49a00", metalness: 0, roughness: 0.42, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.4), clearcoat: 0.15, clearcoatRoughness: 0.35 });
    }
    case "motorPaint": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#1d58a0", metalness: 0.25, roughness: 0.4, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.6), clearcoat: 0.5, clearcoatRoughness: 0.25 });
    }
    case "gearboxPaint": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#59707f", metalness: 0.3, roughness: 0.5, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.7), clearcoat: 0.2, clearcoatRoughness: 0.5 });
    }
    case "brakeRed": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#b3201b", metalness: 0.2, roughness: 0.4, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.4), clearcoat: 0.4, clearcoatRoughness: 0.3 });
    }
    case "plasticWhite":
      return new THREE.MeshStandardMaterial({ color: "#e6e6e2", metalness: 0, roughness: 0.45 });
    case "plasticRed":
      return new THREE.MeshPhysicalMaterial({ color: "#c8201f", metalness: 0, roughness: 0.35, clearcoat: 0.4 });
    case "trackBlue":
      return new THREE.MeshPhysicalMaterial({ color: "#2f64ad", metalness: 0.2, roughness: 0.4, clearcoat: 0.3 });
    case "trackGreen":
      return new THREE.MeshPhysicalMaterial({ color: "#2f8a4d", metalness: 0.2, roughness: 0.4, clearcoat: 0.3 });
    case "blackPaint": {
      const m = peelMaps();
      return new THREE.MeshStandardMaterial({ color: "#1c1d20", metalness: 0.3, roughness: 0.55, normalMap: m.normal, normalScale: N2(0.4) });
    }
    case "slab": {
      const m = stoneMaps();
      return new THREE.MeshStandardMaterial({ color: "#a8a49b", metalness: 0, roughness: 0.9, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.12) });
    }
    case "pedestal": {
      const m = peelMaps();
      return new THREE.MeshPhysicalMaterial({ color: "#8f9397", metalness: 0, roughness: 0.55, roughnessMap: m.rough, normalMap: m.normal, normalScale: N2(0.3) });
    }
  }
};

const lib = new Map<MatKind, THREE.MeshStandardMaterial>();

// Metals need more reflection than the scene-wide environment intensity gives them. A material-level
// envMap makes `envMapIntensity` apply, so the environment texture is handed to those kinds explicitly.
const ENV_BOOST: Partial<Record<MatKind, number>> = { steelBrushed: 1.5, claddingSteel: 1.0, aluminiumCast: 0.9, steelMachined: 0.5, chainSteel: 1 };
let libEnv: THREE.Texture | null = null;
const applyEnv = (m: THREE.MeshStandardMaterial, tex: THREE.Texture | null) => {
  m.envMap = tex;
  m.envMapIntensity = (m.userData.envBoost as number) ?? 1;
  m.needsUpdate = true;
};
export const setLibraryEnvironment = (tex: THREE.Texture | null) => {
  libEnv = tex;
  lib.forEach((m) => m.userData.envBoost && applyEnv(m, tex));
};
export const mat = (k: MatKind) => {
  let m = lib.get(k);
  if (!m) {
    m = make(k);
    m.name = k;
    const boost = ENV_BOOST[k];
    if (boost) {
      m.userData.envBoost = boost;
      if (libEnv) applyEnv(m, libEnv);
    }
    lib.set(k, m);
  }
  return m;
};

// ---------- highlight: soft emissive tint + fresnel rim, keyed by hl() ----------
export const GLOW = "#a8dcff";
const RIM_POWER = 2.5;

const withRim = (m: THREE.MeshStandardMaterial) => {
  const rim = { value: new THREE.Color(0, 0, 0) };
  m.userData.rim = rim;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = rim;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 rimColor;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += rimColor * pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), ${RIM_POWER.toFixed(1)});`
      );
  };
  m.customProgramCacheKey = () => "rim";
  return m;
};

/**
 * R3F's `dispose={null}` on a <primitive> is written onto the object as an own property, shadowing
 * `Material.dispose` with null. So never call `m.dispose()` on a material that was attached that way:
 * go through the prototype instead.
 */
export const disposeMaterial = (m: THREE.Material) => THREE.Material.prototype.dispose.call(m);

const _c = new THREE.Color();
export type MProps = { k: MatKind; h?: number; opacity?: number; glow?: string };

/**
 * Material element. At rest it attaches the shared library material. While highlighted (`h` > 0)
 * or faded (`opacity` < 1) the mesh uses a private clone owned by this component, so the shared
 * material stays untouched. Everything is derived from props: a pure function of the frame.
 */
export const M: React.FC<MProps> = ({ k, h = 0, opacity = 1, glow = GLOW }) => {
  const own = React.useRef<THREE.MeshStandardMaterial | null>(null);
  React.useEffect(() => () => {
    if (own.current) disposeMaterial(own.current);
    own.current = null;
  }, []);
  const base = mat(k);
  // once a private clone exists keep using it: flipping back to the shared material at rest left stale transparent/depth state on replay
  const active = h > 0.002 || opacity < 0.999 || own.current !== null;
  let m = base;
  if (active) {
    if (!own.current) own.current = withRim(base.clone());
    m = own.current;
    if (m.envMap !== base.envMap) {
      m.envMap = base.envMap;
      m.envMapIntensity = base.envMapIntensity;
      m.needsUpdate = true;
    }
    const rim = m.userData.rim as { value: THREE.Color };
    _c.set(glow);
    m.emissive.copy(_c);
    m.emissiveIntensity = h * 0.12;
    rim.value.copy(_c).multiplyScalar(h * 1.4);
    const tr = opacity < 0.999;
    if (m.transparent !== tr) {
      m.transparent = tr;
      m.needsUpdate = true;
    }
    m.opacity = opacity;
    m.depthWrite = opacity > 0.95;
  }
  return React.createElement("primitive", { object: m, attach: "material", dispose: null });
};
