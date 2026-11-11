import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { disposeMaterial } from "./materials";

describe("disposeMaterial", () => {
  it("disposes a material whose own `dispose` was nulled by R3F (<primitive dispose={null}>)", () => {
    const m = new THREE.MeshStandardMaterial();
    (m as unknown as { dispose: unknown }).dispose = null;
    let disposed = false;
    m.addEventListener("dispose", () => (disposed = true));
    expect(() => disposeMaterial(m)).not.toThrow();
    expect(disposed).toBe(true);
  });
});
