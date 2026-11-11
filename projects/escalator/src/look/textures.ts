import * as THREE from "three";

// Procedural, deterministic surface maps (seeded PRNG, no Math.random). Each map is built once and cached.

const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type Field = Float32Array;
const S = 512;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Tileable value noise on a (cx x cy) lattice, sampled at S x S. Values 0..1. */
const valueNoise = (cx: number, cy: number, seed: number): Field => {
  const r = mulberry32(seed);
  const lat = new Float32Array(cx * cy);
  for (let i = 0; i < lat.length; i++) lat[i] = r();
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const fy = (y / S) * cy;
    const iy = Math.floor(fy);
    const ty = smooth(fy - iy);
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * cx;
      const ix = Math.floor(fx);
      const tx = smooth(fx - ix);
      const a = lat[(iy % cy) * cx + (ix % cx)];
      const b = lat[(iy % cy) * cx + ((ix + 1) % cx)];
      const c = lat[((iy + 1) % cy) * cx + (ix % cx)];
      const d = lat[((iy + 1) % cy) * cx + ((ix + 1) % cx)];
      out[y * S + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
  }
  return out;
};

const fbm = (octaves: [number, number, number][], seed: number): Field => {
  const out = new Float32Array(S * S);
  let sum = 0;
  octaves.forEach(([cx, cy, amp], i) => {
    const f = valueNoise(cx, cy, seed + i * 101);
    for (let k = 0; k < out.length; k++) out[k] += f[k] * amp;
    sum += amp;
  });
  for (let k = 0; k < out.length; k++) out[k] /= sum;
  return out;
};

const toCanvasTex = (rgba: Uint8ClampedArray, srgb: boolean) => {
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  cv.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);
  const tx = new THREE.CanvasTexture(cv);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.anisotropy = 8;
  tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tx;
};

const normalMapOf = (h: Field, strength: number) => {
  const px = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const l = h[y * S + ((x + S - 1) % S)];
      const r = h[y * S + ((x + 1) % S)];
      const u = h[((y + S - 1) % S) * S + x];
      const d = h[((y + 1) % S) * S + x];
      let nx = (l - r) * strength;
      let ny = (d - u) * strength; // image rows run down, flipY makes +v up: n.y = +dh/drow
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      const i = (y * S + x) * 4;
      px[i] = (nx * 0.5 + 0.5) * 255;
      px[i + 1] = (ny * 0.5 + 0.5) * 255;
      px[i + 2] = (nz / len * 0.5 + 0.5) * 255;
      px[i + 3] = 255;
    }
  return toCanvasTex(px, false);
};

const grayMapOf = (f: Field, lo: number, hi: number) => {
  const px = new Uint8ClampedArray(S * S * 4);
  for (let k = 0; k < f.length; k++) {
    const v = (lo + (hi - lo) * f[k]) * 255;
    px[k * 4] = px[k * 4 + 1] = px[k * 4 + 2] = v;
    px[k * 4 + 3] = 255;
  }
  return toCanvasTex(px, false);
};

export type SurfaceMaps = { normal: THREE.Texture; rough: THREE.Texture };
const cache = new Map<string, SurfaceMaps>();
const once = (key: string, make: () => SurfaceMaps) => {
  let v = cache.get(key);
  if (!v) cache.set(key, (v = make()));
  return v;
};

/** Brushed metal: long streaks along U (so it reads as anisotropic when stretched). */
export const brushedMaps = () =>
  once("brushed", () => {
    const r = mulberry32(7);
    const rows = new Float32Array(S);
    const rows2 = new Float32Array(S);
    for (let y = 0; y < S; y++) {
      rows[y] = r();
      rows2[y] = r();
    }
    const slow = valueNoise(3, 64, 17); // long drifting streaks
    const fine = valueNoise(8, S / 2, 23);
    const h = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        h[k] = rows[y] * 0.5 + rows2[(y * 7) % S] * 0.2 + slow[k] * 0.45 + fine[k] * 0.3;
        rough[k] = 0.45 + 0.35 * rows[y] + 0.25 * slow[k];
      }
    const patina = fbm([[2, 2, 1], [5, 5, 0.6]], 41); // faint large-scale smudges
    for (let k = 0; k < rough.length; k++) rough[k] = Math.min(1, rough[k] * (0.9 + 0.2 * patina[k]));
    return { normal: normalMapOf(h, 0.8), rough: grayMapOf(rough, 0.45, 1) };
  });

/** Die-cast aluminium: fine sandy grain with soft mottling. */
export const castMaps = () =>
  once("cast", () => {
    const grain = fbm([[512, 512, 1], [256, 256, 0.5]], 5);
    const mottle = fbm([[4, 4, 1], [9, 9, 0.5]], 9);
    const rough = new Float32Array(S * S);
    for (let k = 0; k < rough.length; k++) rough[k] = 0.55 * mottle[k] + 0.45 * grain[k];
    return { normal: normalMapOf(grain, 1.0), rough: grayMapOf(rough, 0.7, 1) };
  });

/** Oily blackened steel: blotchy roughness (wet vs dry patches), slight pitting. */
export const oilyMaps = () =>
  once("oily", () => {
    const blot = fbm([[3, 3, 1], [7, 7, 0.7], [19, 19, 0.5]], 3);
    const pit = fbm([[96, 96, 1], [32, 32, 0.5]], 8);
    return { normal: normalMapOf(pit, 0.9), rough: grayMapOf(blot, 0.45, 1) };
  });

/** Rubber: fine isotropic grain. */
export const rubberMaps = () =>
  once("rubber", () => {
    const grain = fbm([[160, 160, 1], [48, 48, 0.8], [12, 12, 0.3]], 13);
    return { normal: normalMapOf(grain, 1.3), rough: grayMapOf(grain, 0.8, 1) };
  });

/** Painted steel / enamel: orange-peel waviness. */
export const peelMaps = () =>
  once("peel", () => {
    const peel = fbm([[24, 24, 1], [48, 48, 0.6]], 29);
    const mottle = fbm([[3, 3, 1]], 2);
    return { normal: normalMapOf(peel, 0.55), rough: grayMapOf(mottle, 0.8, 1) };
  });

/** Poured concrete / stone slab: pores and cloudiness. */
export const stoneMaps = () =>
  once("stone", () => {
    const cloud = fbm([[3, 3, 1], [8, 8, 0.7], [24, 24, 0.5], [90, 90, 0.4]], 31);
    return { normal: normalMapOf(cloud, 1.8), rough: grayMapOf(cloud, 0.75, 1) };
  });
