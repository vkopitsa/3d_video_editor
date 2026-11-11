import React, { useMemo } from "react";
import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { useThree } from "@react-three/fiber";
import { cancelRender, continueRender, delayRender, staticFile } from "remotion";
import { Part } from "@studio/contract";
import { setLibraryEnvironment } from "./materials";

// ---------- image based lighting ----------
const HDRI = "hdri/dresden_station_night_2k.hdr";
export const ENV_INTENSITY = 0.4;
let hdrLoad: Promise<THREE.DataTexture> | null = null;
// PMREM textures belong to one WebGL context, so they are cached per renderer.
const envByRenderer = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

const loadHdr = () =>
  (hdrLoad ??= new HDRLoader().loadAsync(staticFile(HDRI)));

/** Loads the HDRI under delayRender and uses it as scene.environment (reflections + diffuse IBL only). */
export const EnvironmentMap: React.FC = () => {
  const { gl, scene, advance } = useThree();
  React.useLayoutEffect(() => {
    scene.environmentIntensity = ENV_INTENSITY;
    const cached = envByRenderer.get(gl);
    if (cached) {
      scene.environment = cached;
      setLibraryEnvironment(cached);
      return;
    }
    const handle = delayRender("Loading HDRI " + HDRI);
    let alive = true;
    const build = (hdr: THREE.DataTexture) => {
      const pmrem = new THREE.PMREMGenerator(gl);
      const tex = pmrem.fromEquirectangular(hdr).texture;
      pmrem.dispose();
      envByRenderer.set(gl, tex);
      return tex;
    };
    loadHdr().then(
      (hdr) => {
        try {
          const tex = envByRenderer.get(gl) ?? build(hdr);
          if (alive) {
            scene.environment = tex;
            setLibraryEnvironment(tex);
            advance(0); // manual frameloop: re-render with the environment now set
          }
          continueRender(handle);
        } catch (err) {
          cancelRender(err);
        }
      },
      (err) => {
        hdrLoad = null;
        cancelRender(err);
      },
    );
    return () => {
      alive = false;
      const tex = envByRenderer.get(gl);
      if (tex && scene.environment === tex) scene.environment = null;
      setLibraryEnvironment(null);
      tex?.dispose();
      envByRenderer.delete(gl);
    };
  }, [gl, scene, advance]);
  return null;
};

// ---------- station geometry ----------
export const FLOOR_Y = -1.15;
export const CEIL_Y = 15;
const X0 = -34, X1 = 46, Z0 = -40, Z1 = 28;
const TILE_BAND = 3.6;

// deterministic tile texture: n x n tiles per canvas, grout lines, slight per-tile tint from a seeded hash
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const tileTexture = (base: [number, number, number], grout: string, n: number, seed: number) => {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 512;
  const g = cv.getContext("2d")!;
  g.fillStyle = grout;
  g.fillRect(0, 0, 512, 512);
  const s = 512 / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const k = (hash(seed + i * 7 + j * 13) - 0.5) * 14;
      g.fillStyle = `rgb(${base[0] + k},${base[1] + k},${base[2] + k})`;
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.anisotropy = 8;
  return tx;
};
const withRepeat = (tx: THREE.Texture, rx: number, ry: number) => {
  const c = tx.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
};

const Wall: React.FC<{ pos: [number, number, number]; rotY: number; w: number; tile: THREE.Texture }> = ({ pos, rotY, w, tile }) => {
  const lower = useMemo(() => withRepeat(tile, w / 1.2, TILE_BAND / 1.2), [tile, w]);
  const upperH = CEIL_Y - FLOOR_Y - TILE_BAND;
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      <mesh position={[0, TILE_BAND / 2, 0]} receiveShadow>
        <planeGeometry args={[w, TILE_BAND]} />
        <meshStandardMaterial map={lower} color="#e4dfd2" roughness={0.18} metalness={0} />
      </mesh>
      <mesh position={[0, TILE_BAND + upperH / 2, 0]} receiveShadow>
        <planeGeometry args={[w, upperH]} />
        <meshStandardMaterial color="#b9b6ae" roughness={0.85} metalness={0} />
      </mesh>
      <mesh position={[0, TILE_BAND, 0.02]}>
        <boxGeometry args={[w, 0.12, 0.05]} />
        <meshStandardMaterial color="#3b4a63" roughness={0.4} />
      </mesh>
    </group>
  );
};

const Fixtures: React.FC = () => {
  const spots: [number, number][] = [];
  for (let x = -24; x <= 40; x += 8) for (const z of [-32, -20, -8, 4, 16]) spots.push([x, z]);
  return (
    <>
      {spots.map(([x, z], i) => (
        <group key={i} position={[x, CEIL_Y, z]}>
          <mesh position={[0, -0.08, 0]}>
            <boxGeometry args={[4.2, 0.16, 0.5]} />
            <meshStandardMaterial color="#8d9399" roughness={0.5} metalness={0.7} />
          </mesh>
          <mesh position={[0, -0.18, 0]}>
            <boxGeometry args={[3.9, 0.04, 0.3]} />
            <meshStandardMaterial color="#fff6e6" emissive="#fff1dc" emissiveIntensity={4} />
          </mesh>
        </group>
      ))}
    </>
  );
};

export const Station: React.FC = () => {
  const floorTex = useMemo(() => withRepeat(tileTexture([86, 90, 96], "#6a6e75", 4, 3), (X1 - X0) / 1.2, (Z1 - Z0) / 1.2), []);
  const wallTile = useMemo(() => tileTexture([226, 222, 210], "#a7a79f", 4, 11), []);
  const lenX = X1 - X0;
  const lenZ = Z1 - Z0;
  const cx = (X0 + X1) / 2;
  const cz = (Z0 + Z1) / 2;
  return (
    <group>
      <Part id="station-floor">
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, FLOOR_Y, cz]} receiveShadow>
          <planeGeometry args={[lenX, lenZ]} />
          <meshStandardMaterial map={floorTex} color="#d6d9de" roughness={0.3} metalness={0} />
        </mesh>
      </Part>
      <Part id="station-ceiling">
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[cx, CEIL_Y, cz]}>
          <planeGeometry args={[lenX, lenZ]} />
          <meshStandardMaterial color="#9a9a96" roughness={0.9} />
        </mesh>
      </Part>
      <Part id="station-walls">
        <Wall pos={[cx, FLOOR_Y, Z0]} rotY={0} w={lenX} tile={wallTile} />
        <Wall pos={[cx, FLOOR_Y, Z1]} rotY={Math.PI} w={lenX} tile={wallTile} />
        <Wall pos={[X0, FLOOR_Y, cz]} rotY={Math.PI / 2} w={lenZ} tile={wallTile} />
        <Wall pos={[X1, FLOOR_Y, cz]} rotY={-Math.PI / 2} w={lenZ} tile={wallTile} />
      </Part>
      <Part id="station-lights">
        <Fixtures />
      </Part>
    </group>
  );
};
