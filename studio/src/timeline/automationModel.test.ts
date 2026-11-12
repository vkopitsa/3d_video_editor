import { describe, expect, it } from 'vitest';
import { valueAt } from '@studio/contract';
import { addPoint, addRange, deletePoint, movePoint, setCameraParamPoints, valueToY, yToValue, type Bounds } from './automationModel';

const b: Bounds = { lo: 0, hi: 1, total: 100 };
const P = (frame: number, value: number) => ({ frame, value });

describe('y mapping', () => {
  it('round-trips and puts hi at the top', () => {
    expect(valueToY(1, 0, 1, 40)).toBe(4);
    expect(valueToY(0, 0, 1, 40)).toBe(36);
    expect(yToValue(valueToY(0.25, 0, 1, 40), 0, 1, 40)).toBe(0.25);
    expect(yToValue(-100, 0, 1, 40)).toBe(1);
  });
});

describe('addPoint', () => {
  it('inserts at the current interpolated value without changing the curve', () => {
    const pts = [P(10, 0), P(50, 1)];
    const { points, index } = addPoint(pts, 30, 1, b);
    expect(index).toBe(1);
    expect(points).toEqual([P(10, 0), P(30, 0.5), P(50, 1)]);
    for (const f of [0, 10, 20, 30, 45, 50, 99]) expect(valueAt(points, f, 1)).toBeCloseTo(valueAt(pts, f, 1), 9);
  });
  it('uses the fallback with no points, holds before/after, clamps the frame, ignores an existing frame', () => {
    expect(addPoint([], 5, 0.7, b).points).toEqual([P(5, 0.7)]);
    expect(addPoint([P(10, 0.2)], 2, 1, b).points[0]).toEqual(P(2, 0.2));
    expect(addPoint([], 500, 1, b).points).toEqual([P(100, 1)]);
    const pts = [P(10, 0.2)];
    expect(addPoint(pts, 10, 1, b)).toEqual({ points: pts, index: 0 });
  });
});

describe('movePoint', () => {
  const pts = [P(10, 0.1), P(20, 0.5), P(30, 0.9)];
  it('changes value and frame, clamped strictly between neighbours', () => {
    expect(movePoint(pts, 1, 25, 0.6, b)[1]).toEqual(P(25, 0.6));
    expect(movePoint(pts, 1, 5, 0.6, b)[1].frame).toBe(11);
    expect(movePoint(pts, 1, 99, 0.6, b)[1].frame).toBe(29);
    expect(movePoint(pts, 0, -9, 5, b)[0]).toEqual(P(0, 1));
    expect(movePoint(pts, 2, 999, -1, b)[2]).toEqual(P(100, 0));
  });
  it('leaves the others alone', () => {
    const r = movePoint(pts, 1, 22, 0.2, b);
    expect(r[0]).toBe(pts[0]);
    expect(r[2]).toBe(pts[2]);
  });
});

describe('deletePoint', () => {
  it('removes one', () => expect(deletePoint([P(1, 0), P(2, 1)], 0)).toEqual([P(2, 1)]));
});

describe('addRange', () => {
  it('inserts boundary points with the current values, keeping the curve', () => {
    const pts = [P(0, 0), P(100, 1)];
    const r = addRange(pts, 60, 20, 1, b);
    expect(r).toEqual([P(0, 0), P(20, 0.2), P(60, 0.6), P(100, 1)]);
    for (const f of [0, 15, 20, 40, 60, 80, 100]) expect(valueAt(r, f, 1)).toBeCloseTo(valueAt(pts, f, 1), 9);
  });
  it('dragging a point inside the range changes only that range', () => {
    const pts = [P(0, 0), P(100, 1)];
    const r = addPoint(addRange(pts, 20, 60, 1, b), 40, 1, b);
    const dragged = movePoint(r.points, r.index, 40, 1, b);
    expect(valueAt(dragged, 10, 1)).toBeCloseTo(valueAt(pts, 10, 1), 9);
    expect(valueAt(dragged, 80, 1)).toBeCloseTo(valueAt(pts, 80, 1), 9);
    expect(valueAt(dragged, 40, 1)).toBe(1);
  });
});

describe('setCameraParamPoints', () => {
  const cam = { distance: 1, heightOffset: 0 };
  it('adds a key holding only that parameter', () => {
    expect(setCameraParamPoints(cam, 'distance', [P(30, 2)])).toEqual([{ frame: 30, distance: 2 }]);
  });
  it('moves a key, keeping its other parameters', () => {
    const c = { ...cam, keys: [{ frame: 10, distance: 1, fov: 50 }, { frame: 40, distance: 2 }] };
    expect(setCameraParamPoints(c, 'distance', [P(15, 1.5), P(40, 2)])).toEqual([{ frame: 15, distance: 1.5, fov: 50 }, { frame: 40, distance: 2 }]);
  });
  it('deleting removes the parameter, and the key when nothing is left', () => {
    const c = { ...cam, keys: [{ frame: 10, distance: 1, fov: 50 }, { frame: 40, distance: 2 }] };
    expect(setCameraParamPoints(c, 'distance', [P(40, 2)])).toEqual([{ frame: 10, fov: 50 }, { frame: 40, distance: 2 }]);
    expect(setCameraParamPoints(c, 'distance', [P(10, 1)])).toEqual([{ frame: 10, distance: 1, fov: 50 }]);
  });
  it('a key only pinned by the static value is shown, and survives deleting when it has other params', () => {
    const c = { ...cam, keys: [{ frame: 10, fov: 50 }] };
    expect(setCameraParamPoints(c, 'distance', [])).toEqual([{ frame: 10, fov: 50 }]);
    expect(setCameraParamPoints(c, 'distance', [P(10, 2)])).toEqual([{ frame: 10, fov: 50, distance: 2 }]);
  });
  it('merges keys that land on the same frame and keeps keys sorted', () => {
    const c = { ...cam, keys: [{ frame: 10, distance: 1 }, { frame: 20, fov: 50 }] };
    const r = setCameraParamPoints(c, 'distance', [P(20, 2)]);
    expect(r).toEqual([{ frame: 20, distance: 2, fov: 50 }]);
  });
});
