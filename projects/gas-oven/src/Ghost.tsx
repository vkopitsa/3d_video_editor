import React from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { focusState } from "./focus";

const GHOST = 0.07; // opacity of parts that are not being explained

// Only the gas oven's own parts may turn transparent; decor and food always stay opaque.
const OVEN_PARTS = new Set([
  "oven-body", "oven-cavity", "burner-baffle", "oven-burner", "burner-flame", "igniter", "gas-pipe", "gas-valve",
  "gas-regulator", "thermocouple", "thermostat-sensor", "flue-vent", "door-seal", "oven-rack-lower", "oven-rack-upper",
  "oven-light", "oven-door", "door-glass", "door-handle", "storage-drawer", "control-panel", "control-knobs",
  "thermostat-gauge", "convection-fan", "cooktop", "stove-burners", "stove-grates", "glass-lid",
]);

// Kitchen parts that normally stay opaque but fade while they hide the part being explained.
const OCCLUDES: Record<string, string[]> = {
  "convection-fan": ["turkey", "roasting-pan", "pie-a", "pie-b", "meat-thermometer"],
  "gas-valve": ["counter-right", "counter-left", "cabinet-doors"],
  "gas-pipe": ["counter-right", "counter-left", "cabinet-doors"],
  "gas-regulator": ["counter-right", "counter-left", "cabinet-doors"],
  "flue-vent": ["range-hood", "upper-cabinets"],
  "cooktop": ["range-hood"],
  "stove-burners": ["range-hood"],
  "stove-grates": ["range-hood"],
  "gravy-pot": ["range-hood"],
};

type Ghosted = THREE.Material & { userData: { ghostOf?: THREE.Material } };
const clones = new WeakMap<THREE.Material, Ghosted>();

const ghostFor = (orig: THREE.Material): Ghosted => {
  let g = clones.get(orig);
  if (!g) {
    g = orig.clone() as Ghosted;
    g.transparent = true;
    g.depthWrite = false;
    g.userData = { ghostOf: orig };
    clones.set(orig, g);
  }
  return g;
};

const partOf = (o: THREE.Object3D): string | undefined => {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (typeof n.userData?.part === "string") return n.userData.part;
  return undefined;
};

/**
 * Makes every part except the one being explained transparent, as a pure function of the frame:
 * each pass sets every mesh from scratch (original material when fully in focus, a ghost clone otherwise).
 * Also turns on shadows for all meshes.
 */
export const Ghost: React.FC<{ frame: number }> = ({ frame }) => {
  const { scene, invalidate } = useThree();
  React.useLayoutEffect(() => {
    const { k, w } = focusState(frame);
    // strength (0..1) at which each blocking part must fade, from the callout being explained
    const block: Record<string, number> = {};
    for (const [focus, list] of Object.entries(OCCLUDES)) {
      const r = w[focus] ?? 0;
      if (r > 0) for (const p of list) block[p] = Math.max(block[p] ?? 0, r);
    }
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const cur = m.material as THREE.Material;
      if (!cur || Array.isArray(cur)) return;
      const orig = (cur as Ghosted).userData?.ghostOf ?? cur;
      const part = partOf(m);
      const fade = part !== undefined && OVEN_PARTS.has(part) ? k : part !== undefined ? block[part] ?? 0 : 0;
      const level = fade <= 0 ? 1 : 1 - fade * (1 - GHOST) * (1 - Math.min(1, w[part ?? ""] ?? 0));
      m.castShadow = level > 0.9 && !m.userData?.noShadow; // room shell (walls, ceiling, floor) never blocks the light
      m.receiveShadow = true;
      if (level >= 0.999) {
        if (m.material !== orig) m.material = orig;
        return;
      }
      const g = ghostFor(orig);
      const src = orig as THREE.MeshStandardMaterial;
      const dst = g as THREE.MeshStandardMaterial;
      if (src.color && dst.color) dst.color.copy(src.color);
      if (src.emissive && dst.emissive) { dst.emissive.copy(src.emissive); dst.emissiveIntensity = src.emissiveIntensity; }
      g.opacity = (orig.transparent ? orig.opacity : 1) * level;
      if (m.material !== g) m.material = g;
    });
    invalidate();
  });
  return null;
};
