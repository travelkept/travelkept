import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MS, longPress, SLOP_PX } from "./long-press";

// spec/features/map.md, "Adding a place on the map": a long press on a touch screen opens the
// map's menu, and "a long press that moves pans and opens nothing". A second finger is a pinch,
// and the map starting to move or a wheel turning ends any press.
describe("longPress", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const tracked = () => {
    const presses: [number, number][] = [];
    return { presses, press: longPress((x, y) => presses.push([x, y])) };
  };

  it("presses where a finger was held still long enough", () => {
    const { presses, press } = tracked();
    press.down(1, 100, 200);
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toEqual([[100, 200]]);
  });

  it("does not press for a finger lifted sooner", () => {
    const { presses, press } = tracked();
    press.down(1, 100, 200);
    vi.advanceTimersByTime(HOLD_MS - 1);
    press.up(1);
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toEqual([]);
  });

  it("allows a small drift, and stops once the finger moves further, which is a pan", () => {
    const { presses, press } = tracked();
    press.down(1, 100, 200);
    press.move(1, 100 + SLOP_PX, 200);
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toHaveLength(1);

    press.up(1);
    press.down(2, 100, 200);
    press.move(2, 100 + SLOP_PX + 1, 200);
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toHaveLength(1);
    expect(press.spoiled()).toBe(true);
    press.up(2);
    expect(press.spoiled()).toBe(false);
  });

  it("stops for a second finger, which is a pinch", () => {
    const { presses, press } = tracked();
    press.down(1, 100, 200);
    press.down(2, 160, 200);
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toEqual([]);
    expect(press.spoiled()).toBe(true);
  });

  it("stops when told to, as when the map starts moving or a wheel turns", () => {
    const { presses, press } = tracked();
    press.down(1, 100, 200);
    press.cancel();
    vi.advanceTimersByTime(HOLD_MS);
    expect(presses).toEqual([]);
  });
});
