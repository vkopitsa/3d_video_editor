import { describe, expect, it } from 'vitest';
import { applyCamera, validateCamera } from './camera';
import { validateManifest, type StudioManifest } from './manifest';

describe('validateCamera', () => {
  it('accepts undefined, empty and in-range values', () => {
    expect(validateCamera(undefined)).toBeNull();
    expect(validateCamera({})).toBeNull();
    expect(validateCamera({ distance: 1.6, fov: 45, heightOffset: -1 })).toBeNull();
  });
  it('rejects bad shapes and out-of-range values', () => {
    for (const c of [null, 3, [], { distance: 0.1 }, { distance: 4 }, { fov: 5 }, { fov: 'a' }, { heightOffset: NaN }, { zoom: 1 }])
      expect(validateCamera(c)).not.toBeNull();
  });
});

describe('applyCamera', () => {
  const p: [number, number, number] = [4, 5, 11];
  const t: [number, number, number] = [2, 1, 1];
  it('defaults are identity', () => {
    expect(applyCamera(p, t)).toEqual({ p, t });
    expect(applyCamera(p, t, { distance: 1, heightOffset: 0 })).toEqual({ p, t });
  });
  it('scales the offset from the target and adds height', () => {
    expect(applyCamera(p, t, { distance: 2, heightOffset: 0.5 })).toEqual({ p: [6, 9.5, 21], t });
  });
});

describe('validateManifest camera', () => {
  const m: StudioManifest = { id: 'a', title: 'A', compositionId: 'a', fps: 30, width: 10, height: 10, durationInFrames: 30,
    scenes: [{ id: 's', label: 'S', start: 0, end: 1 }], parts: [], scripts: { render: 'r', still: 's', typecheck: 't' } };
  it('reports an invalid camera', () => {
    expect(validateManifest({ ...m, camera: { distance: 9 } })).toEqual(['camera.distance must be between 0.5 and 3']);
    expect(validateManifest({ ...m, camera: { distance: 2 } })).toEqual([]);
  });
});
