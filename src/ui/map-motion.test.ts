import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_MOVE_MS, moveDuration } from "./map-motion";

// spec/features/map.md, "Map and timeline together": the move is an animation the eye can follow,
// longer for a longer way, up to a couple of seconds.

describe("moveDuration", () => {
  it("is quick for a short way and takes at most a couple of seconds", () => {
    expect(moveDuration(0)).toBeGreaterThan(0);
    expect(moveDuration(0)).toBeLessThan(800);
    expect(moveDuration(1000)).toBe(MAX_MOVE_MS);
    expect(MAX_MOVE_MS).toBeLessThanOrEqual(2000);
  });

  it("takes longer for a longer way", () => {
    const screens = fc.double({ min: 0, max: 1000, noNaN: true });
    fc.assert(fc.property(screens, screens, (away, more) => { expect(moveDuration(away + more)).toBeGreaterThanOrEqual(moveDuration(away)); }));
  });
});
