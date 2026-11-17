import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Log, LogId, TripId } from "./model";
import { localDate, type Zone } from "./time";
import { timeline, type Day } from "./timeline";

const trip = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const honolulu: Zone = { kind: "iana", name: "Pacific/Honolulu" };

function log(id: string, instant: number, zone: Zone = tokyo, createdAt = 0): Log {
  return { id: id as LogId, tripId: trip, time: { instant, zone, zoneSource: "metadata" }, createdAt };
}

/** Day number, date, and each log as "id" or "id(shift)". */
const view = (days: Day[]) =>
  days.map((d) => [d.number, d.date, d.entries.map((e) => (e.dateShift ? `${e.log.id}(${String(e.dateShift)})` : e.log.id))]);

const DAY = 86_400_000;

describe("timeline", () => {
  it("starts a new day at local midnight", () => {
    const evening = log("a", Date.UTC(2026, 9, 22, 14, 30)); // 23:30 in Tokyo
    const night = log("b", Date.UTC(2026, 9, 22, 15, 30)); // 00:30 the next day
    expect(view(timeline([night, evening]))).toEqual([
      [1, "2026-10-22", ["a"]],
      [2, "2026-10-23", ["b"]],
    ]);
  });

  it("counts days with no logs, so Day 4 is the trip's fourth day", () => {
    const first = log("a", Date.UTC(2026, 9, 22, 3, 0));
    const later = log("b", Date.UTC(2026, 9, 25, 3, 0));
    expect(view(timeline([first, later]))).toEqual([
      [1, "2026-10-22", ["a"]],
      [4, "2026-10-25", ["b"]],
    ]);
  });

  it("keeps an eastward date-line arrival in the same day, marked -1", () => {
    const leaveTokyo = log("leave", Date.UTC(2026, 9, 22, 1, 0)); // 10:00 on the 22nd in Tokyo
    const landHonolulu = log("land", Date.UTC(2026, 9, 22, 9, 0), honolulu); // 23:00 on the 21st in Honolulu
    const nextMorning = log("morning", Date.UTC(2026, 9, 22, 20, 0), honolulu); // 10:00 on the 22nd
    expect(view(timeline([nextMorning, landHonolulu, leaveTokyo]))).toEqual([
      [1, "2026-10-22", ["leave", "land(-1)"]],
      [2, "2026-10-22", ["morning"]],
    ]);
  });

  it("jumps two day numbers when crossing the date line westward skips a date", () => {
    const leaveHonolulu = log("leave", Date.UTC(2026, 9, 21, 20, 0), honolulu); // 10:00 on the 21st
    const landTokyo = log("land", Date.UTC(2026, 9, 22, 6, 0)); // 15:00 on the 22nd in Tokyo
    const nextDay = log("next", Date.UTC(2026, 9, 23, 1, 0)); // 10:00 on the 23rd
    expect(view(timeline([leaveHonolulu, landTokyo, nextDay]))).toEqual([
      [1, "2026-10-21", ["leave"]],
      [2, "2026-10-22", ["land"]],
      [3, "2026-10-23", ["next"]],
    ]);
    const lateLanding = log("late", Date.UTC(2026, 9, 22, 16, 0)); // 01:00 on the 23rd in Tokyo
    expect(view(timeline([leaveHonolulu, lateLanding]))).toEqual([
      [1, "2026-10-21", ["leave"]],
      [3, "2026-10-23", ["late"]],
    ]);
  });

  it("orders logs at the same instant by creation", () => {
    const t = Date.UTC(2026, 9, 22, 3, 0);
    expect(view(timeline([log("made-second", t, tokyo, 2), log("made-first", t, tokyo, 1)]))).toEqual([
      [1, "2026-10-22", ["made-first", "made-second"]],
    ]);
  });

  const zone = fc.constantFrom<Zone>(tokyo, honolulu, { kind: "offset", minutes: 330 }, { kind: "iana", name: "Pacific/Kiritimati" });
  const logs = fc
    .uniqueArray(
      fc.record({
        id: fc.string({ minLength: 1, maxLength: 6 }),
        instant: fc.integer({ min: 1_790_000_000, max: 1_791_000_000 }).map((s) => s * 1000),
        zone,
        createdAt: fc.integer({ min: 0, max: 3 }),
      }),
      { selector: (r) => r.id, maxLength: 40 },
    )
    .map((rs) => rs.map((r) => log(r.id, r.instant, r.zone, r.createdAt)));

  it("gives the same days whatever order the logs arrive in", () => {
    fc.assert(
      fc.property(logs.chain((ls) => fc.tuple(fc.constant(ls), fc.shuffledSubarray(ls, { minLength: ls.length }))), ([ls, shuffled]) => {
        expect(timeline(shuffled)).toEqual(timeline(ls));
      }),
    );
  });

  it("shows every log once, in time order", () => {
    fc.assert(
      fc.property(logs, (ls) => {
        const flat = timeline(ls).flatMap((d) => d.entries.map((e) => e.log));
        expect(new Set(flat.map((l) => l.id)).size).toBe(ls.length);
        const instants = flat.map((l) => l.time.instant);
        expect(instants).toEqual([...instants].sort((a, b) => a - b));
      }),
    );
  });

  it("numbers days from 1, only forward, and dates each log by its own zone", () => {
    fc.assert(
      fc.property(logs, (ls) => {
        const days = timeline(ls);
        if (days.length) expect(days[0]?.number).toBe(1);
        expect(days.every((d, i) => i === 0 || d.number > (days[i - 1]?.number ?? 0))).toBe(true);
        for (const d of days) {
          expect(d.entries[0]?.dateShift).toBe(0);
          for (const e of d.entries) {
            expect(e.dateShift).toBeLessThanOrEqual(0);
            expect(localDate(e.log.time)).toBe(new Date(Date.parse(d.date) + e.dateShift * DAY).toISOString().slice(0, 10));
          }
        }
      }),
    );
  });

  it("starts a new day exactly when the local date moves forward", () => {
    fc.assert(
      fc.property(logs, (ls) => {
        const days = timeline(ls);
        const flat = days.flatMap((d, di) => d.entries.map((e, ei) => ({ date: localDate(e.log.time), startsDay: ei === 0 && di > 0 })));
        flat.forEach((x, i) => {
          const prev = flat[i - 1];
          if (prev) expect(x.startsDay).toBe(x.date > prev.date);
        });
      }),
    );
  });
});
