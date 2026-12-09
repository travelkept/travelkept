import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  instantFromWallClock,
  localDate,
  parseExifDateTime,
  parseExifOffset,
  resolveZone,
  wallClockAt,
  type Zone,
} from "./time";

const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const newYork: Zone = { kind: "iana", name: "America/New_York" };
const plus9: Zone = { kind: "offset", minutes: 540 };
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };

// Zones with daylight saving, half and quarter hours, and the extremes of the range.
const ianaZone = fc.constantFrom(
  "Asia/Tokyo",
  "America/New_York",
  "Europe/London",
  "Australia/Lord_Howe",
  "Asia/Kathmandu",
  "America/St_Johns",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
).map((name): Zone => ({ kind: "iana", name }));
const offsetZone = fc.integer({ min: -12 * 60, max: 14 * 60 }).map((minutes): Zone => ({ kind: "offset", minutes }));
// Whole seconds between 2000 and 2040: what a camera can record.
const instant = fc.integer({ min: 946_684_800, max: 2_208_988_800 }).map((s) => s * 1000);

describe("parseExifDateTime", () => {
  it("reads the camera's wall clock", () => {
    expect(parseExifDateTime("2026:10:22 13:21:19")).toEqual({
      year: 2026, month: 10, day: 22, hour: 13, minute: 21, second: 19,
    });
  });

  it.each(["0000:00:00 00:00:00", "    :  :     :  :  ", "2026:13:01 00:00:00", "2026:02:30 12:00:00", "2026:10:22 24:00:00", "2026-10-22 13:21:19", ""])(
    "rejects %j",
    (text) => {
      expect(parseExifDateTime(text)).toBeUndefined();
    },
  );
});

describe("parseExifOffset", () => {
  it.each([
    ["+09:00", 540],
    ["-03:30", -210],
    ["+05:45", 345],
    ["+14:00", 840],
    ["-12:00", -720],
  ])("reads %s as %i minutes", (text, minutes) => {
    expect(parseExifOffset(text)).toEqual({ kind: "offset", minutes });
  });

  it.each(["+9:00", "+15:00", "-12:30", "+09:60", "Z", ""])("rejects %j", (text) => {
    expect(parseExifOffset(text)).toBeUndefined();
  });
});

describe("resolveZone", () => {
  it("prefers metadata, then coordinates, then the trip", () => {
    expect(resolveZone({ metadata: plus9, coordinates: tokyo, trip: taipei })).toEqual({ zone: plus9, zoneSource: "metadata" });
    expect(resolveZone({ coordinates: tokyo, trip: taipei })).toEqual({ zone: tokyo, zoneSource: "coordinates" });
    expect(resolveZone({ trip: taipei })).toEqual({ zone: taipei, zoneSource: "trip" });
  });
});

describe("wall clock and instant", () => {
  it("turns a photo's local time and offset into the right instant", () => {
    const w = { year: 2026, month: 10, day: 22, hour: 13, minute: 21, second: 19 };
    const utc = Date.UTC(2026, 9, 22, 4, 21, 19);
    expect(instantFromWallClock(w, plus9)).toBe(utc);
    expect(instantFromWallClock(w, tokyo)).toBe(utc);
  });

  it("takes the earlier instant when the clock shows a time twice", () => {
    // New York falls back at 06:00 UTC on 1 November 2026; 01:30 happens at 05:30 and 06:30 UTC.
    const w = { year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 };
    expect(instantFromWallClock(w, newYork)).toBe(Date.UTC(2026, 10, 1, 5, 30));
  });

  // spec/concepts.md, "Time": a skipped time "is read as the same time an hour later in practice".
  it("reads a time the clock skipped as that far past the jump", () => {
    // New York springs forward at 07:00 UTC on 8 March 2026; 02:30 never appears on the clock.
    const w = { year: 2026, month: 3, day: 8, hour: 2, minute: 30, second: 0 };
    expect(instantFromWallClock(w, newYork)).toBe(Date.UTC(2026, 2, 8, 7, 30));
    expect(wallClockAt(instantFromWallClock(w, newYork), newYork)).toMatchObject({ hour: 3, minute: 30 });
  });

  it("reads back the clock it was built from, in any zone", () => {
    fc.assert(
      fc.property(instant, fc.oneof(ianaZone, offsetZone), (t, zone) => {
        const w = wallClockAt(t, zone);
        expect(wallClockAt(instantFromWallClock(w, zone), zone)).toEqual(w);
      }),
    );
  });

  it("round-trips exactly through a fixed offset", () => {
    fc.assert(
      fc.property(instant, offsetZone, (t, zone) => {
        expect(instantFromWallClock(wallClockAt(t, zone), zone)).toBe(t);
      }),
    );
  });
});

describe("localDate", () => {
  it("reads the day in the moment's own zone, not the viewer's", () => {
    const t = Date.UTC(2026, 9, 22, 15, 30); // 00:30 on the 23rd in Tokyo, 11:30 on the 22nd in New York
    expect(localDate({ instant: t, zone: tokyo, zoneSource: "metadata" })).toBe("2026-10-23");
    expect(localDate({ instant: t, zone: newYork, zoneSource: "metadata" })).toBe("2026-10-22");
  });
});
