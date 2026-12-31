import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Log, LogId, TripId } from "../domain";
import { exportFileName, dayColor, formatDate, formatDistance, formatKeptDays, formatTime, formatShortSpan, formatTimes, formatTripSpan, withAlpha } from "./format";

describe("formatDate", () => {
  it("names the weekday, day and month", () => {
    expect(formatDate("2026-10-22")).toBe("Thu 22 Oct");
  });

  it("moves back a day for a log marked -1", () => {
    expect(formatDate("2026-10-22", -1)).toBe("Wed 21 Oct");
  });
});

describe("formatTime", () => {
  it("reads the clock where the log happened, not where it is viewed", () => {
    const log: Log = {
      id: "a" as LogId, tripId: "t" as TripId, createdAt: 0,
      time: { instant: Date.UTC(2026, 9, 22, 9, 0), zone: { kind: "iana", name: "Pacific/Honolulu" }, zoneSource: "metadata" },
    };
    expect(formatTime(log)).toBe("23:00");
  });
});

// timeline.md, "Layout": a log's time runs from its first photo to its last.
describe("formatTimes", () => {
  const plus8 = { kind: "offset", minutes: 480 } as const;
  const at = (day: number, hour: number, minute: number) => ({ instant: Date.UTC(2026, 9, day, hour - 8, minute), zone: plus8, zoneSource: "metadata" }) as const;

  it("runs from the first time to the last", () => {
    expect(formatTimes(at(1, 12, 12), at(1, 12, 25))).toBe("12:12 – 12:25");
  });

  it("marks an end on the next date +1", () => {
    expect(formatTimes(at(1, 23, 40), at(2, 0, 20))).toBe("23:40 – 00:20 +1");
  });

  it("marks an end two dates later +2", () => {
    expect(formatTimes(at(1, 23, 40), at(3, 0, 20))).toBe("23:40 – 00:20 +2");
  });

  it("gives one time when both read the same", () => {
    expect(formatTimes(at(1, 9, 40), at(1, 9, 40))).toBe("09:40");
  });
});

describe("withAlpha", () => {
  it("turns a hex color into a translucent rgba", () => {
    expect(withAlpha("#0d9488", 0.35)).toBe("rgba(13, 148, 136, 0.35)");
  });
});

describe("dayColor", () => {
  it("cycles through the palette as days go on", () => {
    expect(dayColor(8)).toBe(dayColor(1));
    expect(dayColor(2)).not.toBe(dayColor(1));
  });
});

// spec/features/trips.md, "Exporting a trip": the exported file's name.
describe("exportFileName", () => {
  it("names the file by the trip's name and its first day", () => {
    expect(exportFileName("Japan & Hawaii", "2026-10-20")).toBe("Japan & Hawaii 2026-10-20.zip");
  });

  it("uses the name alone for a trip with no logs", () => {
    expect(exportFileName("Japan & Hawaii", undefined)).toBe("Japan & Hawaii.zip");
  });

  it("turns each character a file name cannot hold into -", () => {
    expect(exportFileName('a/b\\c:d*e?f"g<h>i|j', "2026-10-20")).toBe("a-b-c-d-e-f-g-h-i-j 2026-10-20.zip");
  });

  it("turns control characters into -", () => {
    expect(exportFileName("a\u0000b\tc\nd\u001fe\u007ff", undefined)).toBe("a-b-c-d-e-f.zip");
  });

  it("drops leading dots and spaces", () => {
    expect(exportFileName(" . .hidden trip", "2026-10-20")).toBe("hidden trip 2026-10-20.zip");
  });

  it("keeps dots and spaces inside the name", () => {
    expect(exportFileName("St. Ives . weekend", undefined)).toBe("St. Ives . weekend.zip");
  });

  it("cuts the name to 100 characters before .zip", () => {
    const name = exportFileName("x".repeat(150), "2026-10-20");
    expect(name).toBe(`${"x".repeat(100)}.zip`);
  });

  it("leaves a name of exactly 100 characters whole", () => {
    expect(exportFileName("y".repeat(89), "2026-10-20")).toBe(`${"y".repeat(89)} 2026-10-20.zip`);
  });

  // "Cut to 100 characters, as a person counts them, ... so a letter or emoji is never split."
  // The family emoji is five code points joined into one.
  const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

  it("counts an emoji made of several code points as one character, never splitting it", () => {
    expect(exportFileName(family.repeat(150), undefined)).toBe(`${family.repeat(100)}.zip`);
    expect(exportFileName(family.repeat(150), "2026-10-20")).toBe(`${family.repeat(100)}.zip`);
  });

  it("counts a letter with an accent written as two code points as one character", () => {
    const e = "e\u0301";
    expect(exportFileName(e.repeat(150), undefined)).toBe(`${e.repeat(100)}.zip`);
  });

  it("leaves a name of 100 emoji whole", () => {
    expect(exportFileName(family.repeat(100), undefined)).toBe(`${family.repeat(100)}.zip`);
  });

  // "A name that leaves nothing is saved as trip.zip."
  it.each(["", "...", ". .", "  ", " . . "])("saves a name that leaves nothing, %j, as trip.zip", (tripName) => {
    expect(exportFileName(tripName, undefined)).toBe("trip.zip");
  });

  it.each(["", "...", ". ."])("gives a name that leaves nothing, %j, a usable name with a first day too", (tripName) => {
    const stem = exportFileName(tripName, "2026-10-20").slice(0, -".zip".length);
    expect(stem).not.toBe("");
    expect(stem).not.toMatch(/^[. ]/);
  });

  /** The characters of `text` as a person counts them. */
  const characters = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
  /** A character a file name cannot hold: one of / \\ : * ? " < > | or a control character. */
  const forbidden = (c: string) => '/\\:*?"<>|'.includes(c) || c.charCodeAt(0) < 0x20 || c === "\u007f";
  const day = fc.option(fc.date({ min: new Date(Date.UTC(1900, 0, 1)), max: new Date(Date.UTC(2999, 11, 31)), noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10)), { nil: undefined });

  it("gives a .zip name any file system can hold, for any trip name", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary-ascii", maxLength: 200 }), day, (tripName, firstDay) => {
        const file = exportFileName(tripName, firstDay);
        expect(file.endsWith(".zip")).toBe(true);
        const stem = file.slice(0, -".zip".length);
        expect(stem).not.toBe("");
        expect(characters(stem).length).toBeLessThanOrEqual(100);
        expect(Array.from(stem).filter(forbidden)).toEqual([]);
        expect(stem).not.toMatch(/^[. ]/);
      }),
    );
  });

  it("gives a usable name for any text, whatever its letters and emoji", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme", maxLength: 200 }), day, (tripName, firstDay) => {
        const stem = exportFileName(tripName, firstDay).slice(0, -".zip".length);
        expect(stem).not.toBe("");
        expect(characters(stem).length).toBeLessThanOrEqual(100);
        expect(Array.from(stem).filter(forbidden)).toEqual([]);
        expect(stem).not.toMatch(/^[. ]/);
      }),
    );
  });

  // Cutting keeps whole characters: what is left is the name's first 100, as a person counts them.
  it("cuts any name of whole letters and emoji to its first 100 characters", () => {
    const name = fc.string({ unit: "grapheme", minLength: 1, maxLength: 200 }).filter((n) => !/^[. ]/.test(n) && Array.from(n).every((c) => !forbidden(c)));
    fc.assert(
      fc.property(name, (tripName) => {
        expect(exportFileName(tripName, undefined)).toBe(`${characters(tripName).slice(0, 100).join("")}.zip`);
      }),
    );
  });

  it("names the file by the trip's name unchanged when it holds only ordinary characters", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9&,'()-][A-Za-z0-9 &,'()-]{0,60}$/), day, (tripName, firstDay) => {
        expect(exportFileName(tripName, firstDay)).toBe(firstDay === undefined ? `${tripName}.zip` : `${tripName} ${firstDay}.zip`);
      }),
    );
  });
});

// trips.md, "Several trips": a row's span, "20 – 24 Oct 2026".
describe("formatTripSpan", () => {
  it.each([
    ["2026-03-05", "2026-03-05", "5 Mar 2026"],
    ["2026-10-20", "2026-10-24", "20 – 24 Oct 2026"],
    ["2026-10-28", "2026-11-02", "28 Oct – 2 Nov 2026"],
    ["2026-12-28", "2027-01-02", "28 Dec 2026 – 2 Jan 2027"],
  ])("gives %s to %s as %s", (first, last, shown) => {
    expect(formatTripSpan(first, last)).toBe(shown);
  });
});

// location-history.md, "What is kept": "The days read '12–19 Dec', '28 Dec – 3 Jan', '28 Dec 2026 –
// 2 Jan 2027' across years, '12 Dec' for one day, and several ranges are listed '1–3 Dec, 9–12 Dec'."
describe("formatKeptDays", () => {
  it.each([
    [[["2026-12-12", "2026-12-19"]], "12–19 Dec"],
    // "28 Dec – 3 Jan": across two months, without the year while the year is the same.
    [[["2026-11-28", "2026-12-03"]], "28 Nov – 3 Dec"],
    [[["2026-12-28", "2027-01-02"]], "28 Dec 2026 – 2 Jan 2027"],
    [[["2026-12-12", "2026-12-12"]], "12 Dec"],
    [[["2026-12-01", "2026-12-03"], ["2026-12-09", "2026-12-12"]], "1–3 Dec, 9–12 Dec"],
    [[["2026-10-01", "2026-10-01"], ["2026-10-05", "2026-10-05"]], "1 Oct, 5 Oct"],
  ])("gives %j as %s", (ranges, shown) => {
    expect(formatKeptDays(ranges.map(([first, last]) => ({ first: first ?? "", last: last ?? "" })))).toBe(shown);
  });
});

describe("formatDistance", () => {
  it.each([
    [0, "0 m"],
    [120.4, "120 m"],
    [999.4, "999 m"],
    [999.6, "1.0 km"],
    [1432, "1.4 km"],
  ])("says %s metres as %s", (meters, text) => {
    expect(formatDistance(meters)).toBe(text);
  });
});

describe("formatShortSpan", () => {
  it.each([
    ["2026-03-05", "2026-03-05", "5 Mar"],
    ["2026-12-12", "2026-12-19", "12 – 19 Dec"],
    ["2026-10-28", "2026-11-02", "28 Oct – 2 Nov"],
    ["2026-12-28", "2027-01-02", "28 Dec – 2 Jan"],
  ])("gives %s to %s as %s", (first, last, shown) => {
    expect(formatShortSpan(first, last)).toBe(shown);
  });
});
