import { describe, expect, it } from "vitest";
import type { Zone } from "../domain";
import { inputsAt, instantOf } from "./wall-clock-inputs";

// The date and time a form shows are the clock of the log's own zone, read by the rule for a
// photo's time (spec/concepts.md, "Time"): a time shown twice is the earlier.

const la: Zone = { kind: "iana", name: "America/Los_Angeles" };

describe("wall-clock inputs", () => {
  it("shows an instant on the zone's clock", () => {
    expect(inputsAt(Date.UTC(2026, 10, 1, 16), la)).toEqual({ date: "2026-11-01", time: "08:00" });
  });

  it("reads a time the clocks showed twice as the earlier", () => {
    // Clocks in Los Angeles went back from 02:00 to 01:00 on 1 November 2026.
    expect(instantOf("2026-11-01", "01:30", la)).toBe(Date.UTC(2026, 10, 1, 8, 30));
  });

  it("reads nothing from an incomplete date or time", () => {
    expect(instantOf("", "01:30", la)).toBeUndefined();
    expect(instantOf("2026-11-01", "", la)).toBeUndefined();
  });
});
