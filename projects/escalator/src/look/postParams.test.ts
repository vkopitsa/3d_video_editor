import { describe, expect, it } from "vitest";
import { postParams, BOKEH_CLOSE, BOKEH_WIDE } from "./postParams";
import { DURATION_S } from "../timeline";

describe("postParams", () => {
  it("is a pure function of t", () => {
    for (const t of [0, 12.5, 153.3, 299.9]) expect(postParams(t)).toEqual(postParams(t));
  });
  it("stays finite and within bounds over the whole timeline", () => {
    for (let t = 0; t <= DURATION_S; t += 0.5) {
      const p = postParams(t);
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
      expect(p.bokehScale).toBeGreaterThanOrEqual(BOKEH_WIDE - 1e-9);
      expect(p.bokehScale).toBeLessThanOrEqual(BOKEH_CLOSE + 1e-9);
      expect(p.focusDistance).toBeGreaterThan(0);
    }
  });
  it("is subtle on a wide shot and strong on a close-up", () => {
    expect(postParams(0).bokehScale).toBeLessThan(1); // wide intro
    expect(postParams(47).bokehScale).toBeGreaterThan(2); // step close-up
  });
  it("focuses on the camera target distance", () => {
    expect(postParams(47).focusDistance).toBeCloseTo(Math.hypot(-1.7 + 3, 1.9 - 1.3, 3.4 - 1.8), 5);
  });
});
