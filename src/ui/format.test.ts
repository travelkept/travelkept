import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Log, LogId, TripId } from "../domain";
import { exportFileName, dayColor, formatDate, formatDistance, formatKeptDays, formatTime, formatShortSpan, formatSpan, formatTimes, formatTripSpan, withAlpha } from "./format";

// Each function that writes dates, times or distances takes the interface language first
// (spec/platform.md, "The interface language"), so no caller can leave it out; "en" gives the
// English the rest of the spec quotes.

describe("formatDate", () => {
  it("names the weekday, day and month", () => {
    expect(formatDate("en", "2026-10-22")).toBe("Thu 22 Oct");
  });

  it("moves back a day for a log marked -1", () => {
    expect(formatDate("en", "2026-10-22", -1)).toBe("Wed 21 Oct");
  });
});

describe("formatTime", () => {
  it("reads the clock where the log happened, not where it is viewed", () => {
    const log: Log = {
      id: "a" as LogId, tripId: "t" as TripId, createdAt: 0,
      time: { instant: Date.UTC(2026, 9, 22, 9, 0), zone: { kind: "iana", name: "Pacific/Honolulu" }, zoneSource: "metadata" },
    };
    expect(formatTime("en", log)).toBe("23:00");
  });
});

// timeline.md, "Layout": a log's time runs from its first photo to its last.
describe("formatTimes", () => {
  const plus8 = { kind: "offset", minutes: 480 } as const;
  const at = (day: number, hour: number, minute: number) => ({ instant: Date.UTC(2026, 9, day, hour - 8, minute), zone: plus8, zoneSource: "metadata" }) as const;

  it("runs from the first time to the last", () => {
    expect(formatTimes("en", at(1, 12, 12), at(1, 12, 25))).toBe("12:12 – 12:25");
  });

  it("marks an end on the next date +1", () => {
    expect(formatTimes("en", at(1, 23, 40), at(2, 0, 20))).toBe("23:40 – 00:20 +1");
  });

  it("marks an end two dates later +2", () => {
    expect(formatTimes("en", at(1, 23, 40), at(3, 0, 20))).toBe("23:40 – 00:20 +2");
  });

  it("gives one time when both read the same", () => {
    expect(formatTimes("en", at(1, 9, 40), at(1, 9, 40))).toBe("09:40");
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
    expect(formatTripSpan("en", first, last)).toBe(shown);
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
    expect(formatKeptDays("en", ranges.map(([first, last]) => ({ first: first ?? "", last: last ?? "" })))).toBe(shown);
  });

  // The same rules in Chinese: no year while a range stays in one, the month said once when shared.
  it.each([
    [[["2026-12-12", "2026-12-19"]], "12月12日 – 19日"],
    [[["2026-11-28", "2026-12-03"]], "11月28日 – 12月3日"],
    [[["2026-12-28", "2027-01-02"]], "2026年12月28日 – 2027年1月2日"],
    [[["2026-12-12", "2026-12-12"]], "12月12日"],
    [[["2026-12-01", "2026-12-03"], ["2026-12-09", "2026-12-12"]], "12月1日 – 3日、12月9日 – 12日"],
  ])("gives %j in Chinese as %s", (ranges, shown) => {
    expect(formatKeptDays("zh-Hant", ranges.map(([first, last]) => ({ first: first ?? "", last: last ?? "" })))).toBe(shown);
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
    expect(formatDistance("en", meters)).toBe(text);
  });
});

describe("formatShortSpan", () => {
  it.each([
    ["2026-03-05", "2026-03-05", "5 Mar"],
    ["2026-12-12", "2026-12-19", "12 – 19 Dec"],
    ["2026-10-28", "2026-11-02", "28 Oct – 2 Nov"],
    ["2026-12-28", "2027-01-02", "28 Dec – 2 Jan"],
  ])("gives %s to %s as %s", (first, last, shown) => {
    expect(formatShortSpan("en", first, last)).toBe(shown);
  });
});

// timeline.md, "Layout": a desktop's trip header gives the days with their weekdays.
describe("formatSpan", () => {
  it.each([
    ["2026-10-22", "2026-10-22", "Thu 22 Oct"],
    ["2026-10-22", "2026-10-23", "Thu 22 Oct – Fri 23 Oct"],
    ["2026-12-31", "2027-01-02", "Thu 31 Dec – Sat 2 Jan"],
  ])("gives %s to %s as %s", (first, last, shown) => {
    expect(formatSpan("en", first, last)).toBe(shown);
  });
});

// spec/platform.md, "The interface language": dates, times and numbers are written as the
// interface language writes them. The Chinese examples the spec gives are quoted; the rest follow
// them (the spec's "its dates follow the examples above"). Node's own ICU writes Chinese dates
// differently ("12/31（週四）", "10/22至10/23"), so these are not what Intl gives by itself.
describe("in Traditional Chinese", () => {
  it.each([
    // "12月31日 週四"
    ["2026-12-31", 0, "12月31日 週四"],
    ["2026-10-22", 0, "10月22日 週四"],
    ["2026-10-22", -1, "10月21日 週三"],
    ["2026-03-01", 0, "3月1日 週日"],
  ])("writes the date %s, moved %i days, as %s", (date, shift, shown) => {
    expect(formatDate("zh-Hant", date, shift)).toBe(shown);
  });

  it.each([
    ["2026-10-22", "2026-10-22", "10月22日 週四"],
    ["2026-10-22", "2026-10-23", "10月22日 週四 – 10月23日 週五"],
    ["2026-12-31", "2027-01-02", "12月31日 週四 – 1月2日 週六"],
  ])("writes a desktop header's days %s to %s as %s", (first, last, shown) => {
    expect(formatSpan("zh-Hant", first, last)).toBe(shown);
  });

  it.each([
    ["2026-03-05", "2026-03-05", "3月5日"],
    // "a trip's days on a phone's header ... '10月22日 – 23日'"
    ["2026-10-22", "2026-10-23", "10月22日 – 23日"],
    ["2026-10-28", "2026-11-02", "10月28日 – 11月2日"],
    ["2026-12-28", "2027-01-02", "12月28日 – 1月2日"],
  ])("writes a phone header's days %s to %s as %s", (first, last, shown) => {
    expect(formatShortSpan("zh-Hant", first, last)).toBe(shown);
  });

  it.each([
    ["2026-03-05", "2026-03-05", "2026年3月5日"],
    // "with the year in the trip list ... '2026年10月22日 – 23日'"
    ["2026-10-22", "2026-10-23", "2026年10月22日 – 23日"],
    ["2026-10-28", "2026-11-02", "2026年10月28日 – 11月2日"],
    ["2026-12-28", "2027-01-02", "2026年12月28日 – 2027年1月2日"],
  ])("writes a trip list row's days %s to %s as %s", (first, last, shown) => {
    expect(formatTripSpan("zh-Hant", first, last)).toBe(shown);
  });

  it.each([
    [0, "0 公尺"],
    [120.4, "120 公尺"],
    [999.4, "999 公尺"],
    [999.6, "1.0 公里"],
    // "distances '1.4 km' and '1.4 公里'"
    [1432, "1.4 公里"],
  ])("says %s metres as %s", (meters, text) => {
    expect(formatDistance("zh-Hant", meters)).toBe(text);
  });

  // "'17:00' in both (a 24-hour clock)".
  it("reads times on the same 24-hour clock as English", () => {
    const plus8 = { kind: "offset", minutes: 480 } as const;
    const at = (day: number, hour: number, minute: number) => ({ instant: Date.UTC(2026, 9, day, hour - 8, minute), zone: plus8, zoneSource: "metadata" }) as const;
    expect(formatTime("zh-Hant", { time: at(1, 17, 0) })).toBe("17:00");
    expect(formatTimes("zh-Hant", at(1, 12, 12), at(1, 12, 25))).toBe("12:12 – 12:25");
    expect(formatTimes("zh-Hant", at(1, 23, 40), at(2, 0, 20))).toBe("23:40 – 00:20 +1");
  });

  const day = fc.date({ min: new Date(Date.UTC(2000, 0, 1)), max: new Date(Date.UTC(2099, 11, 31)), noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10));
  const span = fc.tuple(day, day).map(([a, b]): [string, string] => (a <= b ? [a, b] : [b, a]));

  it("writes no Latin letter in any Chinese date or span", () => {
    fc.assert(
      fc.property(span, fc.integer({ min: -2, max: 2 }), ([first, last], shift) => {
        for (const text of [formatDate("zh-Hant", first, shift), formatSpan("zh-Hant", first, last), formatShortSpan("zh-Hant", first, last), formatTripSpan("zh-Hant", first, last)]) {
          expect(text).not.toMatch(/[A-Za-z]/);
        }
      }),
    );
  });

  it("always gives a trip list row the first day's year, and the last day's, in Chinese", () => {
    fc.assert(
      fc.property(span, ([first, last]) => {
        const text = formatTripSpan("zh-Hant", first, last);
        expect(text.startsWith(`${String(Number(first.slice(0, 4)))}年`)).toBe(true);
        expect(text).toContain(`${String(Number(last.slice(8, 10)))}日`);
        if (first.slice(0, 4) !== last.slice(0, 4)) expect(text).toContain(`${String(Number(last.slice(0, 4)))}年`);
      }),
    );
  });

  it("writes no Latin letter in any Chinese distance", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 40_000_000, noNaN: true }), (meters) => {
        expect(formatDistance("zh-Hant", meters)).toMatch(/^[\d.,]+ (公尺|公里)$/);
      }),
    );
  });
});
