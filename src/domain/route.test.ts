import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { routeSegments, timeline, type Day, type Log, type LogId, type PlaceId, type TripId, type Zone } from "./index";

// spec/features/map.md, "Lines between places": for each consecutive pair of logs that have places,
// a line from the first place to the second; a log without a place does not break the line; each
// day's lines share a color. "Map and timeline together": the current log highlights the segment
// leading to it, for a place visited twice the segment to this visit. So each segment carries the
// log it leads to, and that log's day number for its color.

const trip = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const HOUR = 3_600_000;
const start = Date.UTC(2026, 9, 20, 0, 0); // 09:00 in Tokyo

/** A log `hours` after the start, at `place` or at none. */
function log(id: string, hours: number, place?: string): Log {
  const instant = start + hours * HOUR;
  return {
    id: id as LogId,
    tripId: trip,
    time: { instant, zone: tokyo, zoneSource: "metadata" },
    createdAt: instant,
    ...(place ? { placeId: place as PlaceId } : {}),
  };
}

/** Each segment as "from>to@logId/day". */
const view = (days: Day[]) => routeSegments(days).map((s) => `${s.from}>${s.to}@${s.logId}/${String(s.day)}`);

describe("routeSegments", () => {
  it("joins consecutive places in log order, each segment in the color of the day it leads to", () => {
    const days = timeline([log("a", 0, "P"), log("b", 2, "Q"), log("c", 24, "R")]);
    expect(view(days)).toEqual(["P>Q@b/1", "Q>R@c/2"]);
  });

  it("skips a log without a place, joining the places on either side of it", () => {
    const days = timeline([log("a", 0, "P"), log("note", 1), log("c", 2, "Q")]);
    expect(view(days)).toEqual(["P>Q@c/1"]);
  });

  it("gives a place visited twice the segment to each visit", () => {
    const days = timeline([log("first", 0, "A"), log("b", 1, "B"), log("again", 2, "A")]);
    expect(view(days)).toEqual(["A>B@b/1", "B>A@again/1"]);
  });

  it("counts day numbers as the timeline does, skipping a day with no logs", () => {
    const days = timeline([log("a", 0, "P"), log("b", 72, "Q")]);
    expect(view(days)).toEqual(["P>Q@b/4"]);
  });

  it("draws nothing for a single place, logs without places, or no logs", () => {
    expect(view(timeline([log("note", 0), log("a", 1, "P"), log("note2", 2)]))).toEqual([]);
    expect(view(timeline([log("n1", 0), log("n2", 1)]))).toEqual([]);
    expect(view([])).toEqual([]);
  });

  it("forms one unbroken chain through every placed log, whatever logs lack a place", () => {
    const entry = fc.record({ hours: fc.integer({ min: 0, max: 24 * 10 }), place: fc.option(fc.constantFrom("P", "Q", "R", "S"), { nil: undefined }) });
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 15 }), (entries) => {
        const days = timeline(entries.map((e, i) => log(`l${String(i)}`, e.hours, e.place)));
        const placed = days.flatMap((d) => d.entries.filter((e) => e.log.placeId !== undefined).map((e) => ({ log: e.log, day: d.number })));
        const segments = routeSegments(days);

        expect(segments.map((s) => s.logId)).toEqual(placed.slice(1).map((p) => p.log.id));
        expect(segments.map((s) => s.day)).toEqual(placed.slice(1).map((p) => p.day));
        segments.forEach((s, i) => {
          expect(s.from).toBe(placed[i]?.log.placeId);
          expect(s.to).toBe(placed[i + 1]?.log.placeId);
        });
      }),
    );
  });
});
