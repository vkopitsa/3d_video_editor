import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

const dummy = new THREE.Object3D();
const tmp = new THREE.Matrix4();

/** Write a TRS matrix (Euler XYZ, like the JSX props) into `out`. */
export const xf = (
  out: THREE.Matrix4, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1
) => {
  dummy.position.set(x, y, z);
  dummy.rotation.set(rx, ry, rz);
  dummy.scale.set(sx, sy, sz);
  dummy.updateMatrix();
  return out.copy(dummy.matrix);
};

/** parent * local(x,y,z,rx,ry,rz,sx,sy,sz) -> out */
export const xfIn = (
  out: THREE.Matrix4, parent: THREE.Matrix4, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1
) => out.multiplyMatrices(parent, xf(tmp, x, y, z, rx, ry, rz, sx, sy, sz));

/**
 * InstancedMesh whose matrices are recomputed from `fill` on every render, so every
 * frame is a pure function of its props. `fill` returns false to hide an instance.
 * Clicks report `instanceId` (the index passed to `fill`).
 */
export const Inst: React.FC<{
  geometry: THREE.BufferGeometry;
  count: number;
  fill: (i: number, out: THREE.Matrix4) => boolean | void;
  children: React.ReactNode;
}> = ({ geometry, count, fill, children }) => {
  const ref = useRef<THREE.InstancedMesh>(null);
  // Each InstancedMesh gets its own geometry copy: sharing one geometry between several
  // InstancedMeshes corrupts GPU vertex-binding state (objects vanish on GPU GL, not on swangle).
  const own = useMemo(() => geometry.clone(), [geometry]);
  useEffect(() => () => own.dispose(), [own]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const out = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      out.identity();
      if (fill(i, out) === false) out.makeScale(0, 0, 0);
      m.setMatrixAt(i, out);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere(); // keep raycasting in sync with the new matrices
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} geometry={own} frustumCulled={false}>
      {children}
    </instancedMesh>
  );
};
