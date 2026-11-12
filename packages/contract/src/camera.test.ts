import { describe, expect, it } from 'vitest';
import { applyCamera, cameraAt, validateCamera } from './camera';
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

describe('camera keys', () => {
  const base = { distance: 1, heightOffset: 0 };
  it('validates keys', () => {
    expect(validateCamera({ ...base, keys: [{ frame: 0, distance: 2 }, { frame: 30, fov: 50 }] }, 30)).toBeNull();
    for (const keys of [
      'x', [1], [{ frame: 1.5 }], [{ frame: -1 }], [{ frame: 5 }, { frame: 5 }], [{ frame: 9 }, { frame: 3 }],
      [{ frame: 31 }], [{ frame: 1, distance: 9 }], [{ frame: 1, fov: 'a' }], [{ frame: 1, zoom: 1 }],
    ]) expect(validateCamera({ keys }, 30)).not.toBeNull();
    expect(validateCamera({ keys: [{ frame: 99999 }] })).toBeNull(); // no duration given: range is not checked
  });
  it('is the identity without keys', () => {
    const c = { distance: 2, heightOffset: 1 };
    expect(cameraAt(c, 10)).toBe(c);
    expect(cameraAt(undefined, 10)).toBeUndefined();
    expect(cameraAt({ ...c, keys: [] }, 10)).toEqual({ ...c, keys: [] });
  });
  it('interpolates linearly, holds outside the keys', () => {
    const c = { distance: 1, heightOffset: 0, keys: [{ frame: 10, distance: 1 }, { frame: 20, distance: 2 }] };
    expect(cameraAt(c, 0)?.distance).toBe(1);
    expect(cameraAt(c, 15)?.distance).toBe(1.5);
    expect(cameraAt(c, 20)?.distance).toBe(2);
    expect(cameraAt(c, 99)?.distance).toBe(2);
  });
  it('falls back to the static values for omitted params', () => {
    const c = { distance: 1.5, heightOffset: 2, fov: 40, keys: [{ frame: 0, distance: 1 }, { frame: 10, fov: 60 }] };
    expect(cameraAt(c, 5)).toEqual({ distance: 1.25, heightOffset: 2, fov: 50 });
    expect(cameraAt({ keys: [{ frame: 0, distance: 2 }] }, 3)).toEqual({ distance: 2, heightOffset: 0 }); // no fov anywhere: stays auto
  });
  it('validates keys through the manifest with the duration', () => {
    const m: StudioManifest = { id: 'a', title: 'A', compositionId: 'a', fps: 30, width: 10, height: 10, durationInFrames: 30,
      scenes: [{ id: 's', label: 'S', start: 0, end: 1 }], parts: [], scripts: { render: 'r', still: 's', typecheck: 't' } };
    expect(validateManifest({ ...m, camera: { keys: [{ frame: 31, distance: 1 }] } })).toHaveLength(1);
    expect(validateManifest({ ...m, camera: { keys: [{ frame: 30, distance: 1 }] } })).toEqual([]);
  });
});
