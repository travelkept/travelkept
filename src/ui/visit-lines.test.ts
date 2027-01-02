import { describe, expect, it } from "vitest";
import { instantFromWallClock, type LocalTime, type Zone } from "../domain";
import { visitLines } from "./visit-lines";

// What a "Name places" row says of the visits it covers: spec/features/photo-import.md, "Dealing
// with the to-do list", "Name places" (first paragraph): with more than one visit, a line "3 visits
// · 13 photos", and the visits' start times in time order, "16:43, 18:10 · Mon 9:02", the times on
// the first visit's day alone and each later day's led by its short weekday; past five times the
// rest are "and 2 more". One visit: neither line. What a user sees is in
// tests/e2e/both-todo-viewer.spec.ts.
//
// Signature, from src/ui/visit-lines.ts:
//
//   function visitLines(language: Language, visits: readonly { time: LocalTime }[], photoCount: number): string[]
//     // [] for one visit, else [countLine, timesLine]
//
// NOTE: the app writes times as "09:40" (src/ui/format.ts) and the spec's example "Mon 9:02" leaves
// out the leading zero; these cases keep to hours from 10 so either reading passes.

const shanghai: Zone = { kind: "iana", name: "Asia/Shanghai" };
/** A visit starting at `hh:mm` on `day` December 2026 (the 3rd is a Thursday), Shanghai time. */
const visit = (day: number, hour: number, minute: number): { time: LocalTime } => ({
  time: { instant: instantFromWallClock({ year: 2026, month: 12, day, hour, minute, second: 0 }, shanghai), zone: shanghai, zoneSource: "metadata" },
});

describe("visitLines", () => {
  it("says nothing for a place with one visit", () => {
    expect(visitLines("en", [visit(3, 14, 20)], 4)).toEqual([]);
  });

  it("says two visits on one day by their times alone", () => {
    expect(visitLines("en", [visit(3, 16, 43), visit(3, 18, 10)], 5)).toEqual(["2 visits · 5 photos", "16:43, 18:10"]);
  });

  // "each later day's led by its short weekday": Friday 4 December.
  it("leads a later day's times with its short weekday", () => {
    expect(visitLines("en", [visit(3, 16, 43), visit(3, 18, 10), visit(4, 10, 2)], 13)).toEqual(["3 visits · 13 photos", "16:43, 18:10 · Fri 10:02"]);
  });

  it("puts the visits in time order, whatever order they are given in", () => {
    expect(visitLines("en", [visit(4, 10, 2), visit(3, 18, 10), visit(3, 16, 43)], 13)).toEqual(["3 visits · 13 photos", "16:43, 18:10 · Fri 10:02"]);
  });

  it("names each later day once, before its first time", () => {
    const [, times] = visitLines("en", [visit(3, 10, 0), visit(4, 11, 0), visit(4, 12, 30), visit(5, 13, 15)], 4);
    expect(times).toBe("10:00 · Fri 11:00, 12:30 · Sat 13:15");
  });

  // "past five times the rest are "and 2 more"".
  it("shows five times and says how many more past five", () => {
    const seven = [visit(3, 10, 0), visit(3, 11, 0), visit(3, 12, 0), visit(4, 10, 30), visit(4, 11, 30), visit(5, 10, 15), visit(5, 11, 15)];
    const lines = visitLines("en", seven, 9);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("7 visits · 9 photos");
    const times = lines[1] ?? "";
    expect(times).toMatch(/^10:00, 11:00, 12:00 · Fri 10:30, 11:30,? and 2 more$/);
    expect(times).not.toContain("Sat");
    expect(times).not.toContain("10:15");
  });

  it("shows six visits as five times and one more", () => {
    const six = [10, 11, 12, 13, 14, 15].map((h) => visit(3, h, 0));
    expect(visitLines("en", six, 6)[1]).toMatch(/^10:00, 11:00, 12:00, 13:00, 14:00,? and 1 more$/);
  });

  it("shows exactly five times with nothing more", () => {
    const five = [10, 11, 12, 13, 14].map((h) => visit(3, h, 0));
    expect(visitLines("en", five, 5)).toEqual(["5 visits · 5 photos", "10:00, 11:00, 12:00, 13:00, 14:00"]);
  });
});
