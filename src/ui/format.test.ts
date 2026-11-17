import { describe, expect, it } from "vitest";
import type { Log, LogId, TripId } from "../domain";
import { dayColor, formatDate, formatTime, withAlpha } from "./format";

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
