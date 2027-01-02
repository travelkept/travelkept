import { describe, expect, it } from "vitest";
import type { LocalTime, Zone } from "../domain";
import { aboutDuration, beforeAfterLine, clockMoveLine, clockRowReason, formatCorrection } from "./camera-clock-words";

// The words of spec/features/photo-import.md, "Correcting a camera's clock": the to-do row's
// sentence, the amounts ("+1 h 00 min", "−0 h 30 min"), the dialog's before and after of the
// camera's first photo and what moves. Place names come in as the screens show them (a place with
// no name by its coordinates); null is no place. What a user sees of them is in
// tests/e2e/both-camera-clock.spec.ts.

describe("formatCorrection", () => {
  it.each<[number, string]>([
    [60, "+1 h 00 min"],
    [85, "+1 h 25 min"],
    [5, "+0 h 05 min"],
    [-30, "−0 h 30 min"],
    [-125, "−2 h 05 min"],
    [2880, "+48 h 00 min"],
    [-2880, "−48 h 00 min"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(formatCorrection(minutes)).toBe(text);
  });

  it("writes ahead with a minus sign, not a hyphen", () => {
    expect(formatCorrection(-30).startsWith("−")).toBe(true);
  });
});

describe("aboutDuration", () => {
  it.each<[number, string]>([
    [60, "1 hour"],
    [120, "2 hours"],
    [85, "1 hour 25 minutes"],
    [25, "25 minutes"],
    [-60, "1 hour"],
    [-25, "25 minutes"],
  ])("says %i minutes as %s", (minutes, text) => {
    expect(aboutDuration("en", minutes)).toBe(text);
  });
});

describe("clockRowReason", () => {
  const before = "Its photos sit about 1 hour before the phone's photos at the same places, ";
  it.each<[string, { moved: number; from?: string | null; to?: string | null }, string]>([
    ["all from one place to one other", { moved: 12, from: "Nara Park", to: "Kasuga-taisha" }, "so 12 of them are in Nara Park instead of Kasuga-taisha."],
    ["from no place to a place", { moved: 12, from: null, to: "Kasuga-taisha" }, "so 12 of them have no place instead of Kasuga-taisha."],
    ["from a place to no place", { moved: 12, from: "Nara Park", to: null }, "so 12 of them are in Nara Park instead of having no place."],
    ["from several places", { moved: 12 }, "so 12 of them are at the wrong place."],
    ["none", { moved: 0 }, "so they are out of order with the phone's photos."],
  ])("says what the suggestion would change: %s", (_, change, end) => {
    expect(clockRowReason("en", 60, change)).toBe(before + end);
  });

  it("says 'before' for a camera behind and 'after' for one ahead, in hours and minutes", () => {
    expect(clockRowReason("en", 85, { moved: 0 })).toBe("Its photos sit about 1 hour 25 minutes before the phone's photos at the same places, so they are out of order with the phone's photos.");
    expect(clockRowReason("en", -25, { moved: 3, from: "A", to: "B" })).toBe("Its photos sit about 25 minutes after the phone's photos at the same places, so 3 of them are in A instead of B.");
  });

  it("names a place with no name by its coordinates, as given", () => {
    expect(clockRowReason("en", 60, { moved: 4, from: "25.017, 121.500", to: "Botanical Garden" })).toContain("so 4 of them are in 25.017, 121.500 instead of Botanical Garden.");
  });
});

describe("clockMoveLine", () => {
  it.each<[string, { moved: number; from?: string | null; to?: string | null }, string | undefined]>([
    ["from one place to another", { moved: 12, from: "Nara Park", to: "Kasuga-taisha" }, "12 photos move from Nara Park to Kasuga-taisha"],
    ["from no place to a place", { moved: 12, from: null, to: "Kasuga-taisha" }, "12 photos have no place now and move to Kasuga-taisha"],
    ["from a place to no place", { moved: 12, from: "Nara Park", to: null }, "12 photos leave Nara Park and have no place"],
    ["from several places", { moved: 12 }, "12 photos change place"],
    ["nothing, when no photo changes place", { moved: 0 }, undefined],
  ])("says %s", (_, change, line) => {
    expect(clockMoveLine(change)).toBe(line);
  });
});

describe("beforeAfterLine", () => {
  const plus9: Zone = { kind: "offset", minutes: 540 };
  const tokyo = (iso: string): LocalTime => ({ instant: Date.parse(`${iso}+09:00`), zone: plus9, zoneSource: "metadata" });

  it("gives the day once when it does not change", () => {
    expect(beforeAfterLine(tokyo("2026-10-20T09:40:00"), tokyo("2026-10-20T10:40:00"))).toBe("Tue 20 Oct 09:40 → 10:40");
  });

  it("gives the day again when it changes", () => {
    expect(beforeAfterLine(tokyo("2026-10-20T23:40:00"), tokyo("2026-10-21T00:40:00"))).toBe("Tue 20 Oct 23:40 → Wed 21 Oct 00:40");
    expect(beforeAfterLine(tokyo("2026-10-20T00:10:00"), tokyo("2026-10-19T23:40:00"))).toBe("Tue 20 Oct 00:10 → Mon 19 Oct 23:40");
  });

  it("reads both on the clock of the photo's zone", () => {
    const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
    const at = (iso: string): LocalTime => ({ instant: Date.parse(`${iso}+08:00`), zone: taipei, zoneSource: "trip" });
    expect(beforeAfterLine(at("2026-10-03T10:11:00"), at("2026-10-03T11:11:00"))).toBe("Sat 3 Oct 10:11 → 11:11");
  });
});
