import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncSchedule } from "./sync-schedule";

// When sync runs by itself (spec/features/sync.md, "Sync status"): a few seconds after each save,
// when the device comes back online, and every 5 minutes while open.
describe("when sync runs by itself", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function scheduled() {
    let online: (() => void) | undefined;
    const run = vi.fn();
    const off = vi.fn();
    const schedule = syncSchedule({ run, onOnline: (callback) => { online = callback; return off; } });
    return { run, off, schedule, cameOnline: () => online?.() };
  }

  it("runs every 5 minutes", () => {
    const { run } = scheduled();
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(run).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10 * 60_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("runs once, 3 seconds after the last of a burst of saves", () => {
    const { run, schedule } = scheduled();
    schedule.soon();
    vi.advanceTimersByTime(2000);
    schedule.soon();
    vi.advanceTimersByTime(2999);
    expect(run).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs when the device comes back online", () => {
    const { run, cameOnline } = scheduled();
    cameOnline();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs no more once stopped", () => {
    const { run, off, schedule } = scheduled();
    schedule.soon();
    schedule.stop();
    vi.advanceTimersByTime(60 * 60_000);
    expect(run).toHaveBeenCalledTimes(0);
    expect(off).toHaveBeenCalled();
  });
});
