import { describe, expect, it } from "vitest";
import type { Log, LogId, TripId } from "../domain";
import { dayColor, formatDate, formatTime, formatTimes, withAlpha } from "./format";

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
