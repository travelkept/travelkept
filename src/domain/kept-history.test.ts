import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  keepHistory, keptRange, placeFromHistory, tripSummary,
  type HistoryPoint, type HistoryStay, type KeptHistory, type LocationHistory, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type TripContents, type TripId, type Zone,
} from "./index";

// The part of an imported location history kept on the device for a trip:
// spec/features/location-history.md, "What is kept" (which part, when, a later import adds to it,
// later photo imports placing from it, photos outside the kept days). Storing it is in
// src/storage/kept-history.test.ts; what a user sees of it is in tests/e2e/both-kept-history.spec.ts.
//
// Signatures, exported from src/domain/index.ts:
//
//   interface KeptHistory { days: { first: LocalDate; last: LocalDate }[]; history: LocationHistory }
//   keptRange(contents): { first; last; from; to } | undefined
//     first, last: the trip's first and last days as its timeline shows them;
//     from: 00:00 of the first day in the first log's zone, less 24 hours;
//     to: 24:00 of the last day in the last log's zone, plus 24 hours.
//   keepHistory(contents, history, earlier): KeptHistory | undefined

const plus9: Zone = { kind: "offset", minutes: 540 };
const tripId = "trip-1" as TripId;
const NOW = 5_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** The instant of `hour:minute` on `day` October 2026 at +09:00 (day 0 is 30 September). */
const on = (day: number, hour: number, minute = 0) => Date.UTC(2026, 9, day, hour - 9, minute);
/** The instant of `hour:minute` on 1 October 2026 at +09:00. */
const T = (hour: number, minute = 0) => on(1, hour, minute);
const at = (instant: number, zone: Zone = plus9) => ({ instant, zone, zoneSource: "metadata" }) as const;

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 35.0, lng: 135.75, name: "Hotel", source: "search" };
/** A shrine about 5.5 km north of the hotel. */
const shrine = { lat: 35.05, lng: 135.75 };
/** A lake about 9 km east of the hotel. */
const lake = { lat: 35.0, lng: 135.85 };
const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng }) as const;

function log(id: string, instant: number, fields: Partial<Log> = {}, zone: Zone = plus9): Log {
  return { id: id as LogId, tripId, time: at(instant, zone), createdAt: 0, ...fields };
}
function photo(id: string, logId: string, instant: number, fields: Partial<Photo> = {}, zone: Zone = plus9): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time: at(instant, zone), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
}

/** A log at the hotel at `instant`, from a photo with its own coordinates. */
function atHotel(id: string, instant: number, zone: Zone = plus9): { log: Log; photos: Photo[] } {
  return { log: log(id, instant, { placeId: hotel.id }, zone), photos: [photo(`${id}-p`, id, instant, { coords: present(hotel) }, zone)] };
}
/** A row an import left with no place: one log holding one photo without coordinates. */
function row(id: string, instant: number): { log: Log; photos: Photo[] } {
  return { log: log(id, instant, { todo: ["no-place"] }), photos: [photo(`${id}-p`, id, instant)] };
}

function tripOf(...items: { log: Log; photos: Photo[] }[]): TripContents {
  return {
    trip: { id: tripId, name: "Kyoto", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
    places: [hotel],
    logs: items.map((i) => i.log),
    photos: items.flatMap((i) => i.photos),
  };
}
/** The hotel at 09:00 and 20:00 on 1 October, with `items` between. */
const day = (...items: { log: Log; photos: Photo[] }[]) => tripOf(atHotel("morning", T(9)), ...items, atHotel("evening", T(20)));

const stay = (start: number, end: number, p: { lat: number; lng: number }): HistoryStay => ({ start, end, lat: p.lat, lng: p.lng });
const point = (instant: number, p: { lat: number; lng: number }): HistoryPoint => ({ instant, lat: p.lat, lng: p.lng });
const history = (stays: HistoryStay[], points: HistoryPoint[] = []): LocationHistory => ({ stays, points });
const oneDay = [{ first: "2026-10-01", last: "2026-10-01" }];

function kept(c: TripContents, h: LocationHistory, earlier?: KeptHistory): KeptHistory {
  const k = keepHistory(c, h, earlier);
  if (!k) throw new Error("nothing was kept");
  return k;
}
const instants = (k: KeptHistory | undefined) => (k?.history.points ?? []).map((p) => p.instant).sort((a, b) => a - b);

function placeOf(c: TripContents, photoId: string): Place | undefined {
  const p = c.photos.find((x) => x.id === photoId);
  const l = c.logs.find((x) => x.id === p?.logId);
  return l?.placeId === undefined ? undefined : c.places.find((x) => x.id === l.placeId);
}

describe("keptRange: the trip's days and one day either side", () => {
  it("runs from 00:00 of the first day less a day to the end of the last day plus a day, in the trip's zone", () => {
    expect(keptRange(day())).toEqual({ first: "2026-10-01", last: "2026-10-01", from: on(0, 0), to: on(3, 0) });
  });

  it("gives a one-day trip one day, with a day either side", () => {
    const r = keptRange(tripOf(atHotel("only", T(14))));
    expect(r).toEqual({ first: "2026-10-01", last: "2026-10-01", from: on(0, 0), to: on(3, 0) });
    expect((r?.to ?? 0) - (r?.from ?? 0)).toBe(72 * HOUR);
  });

  it("takes the days by the logs' own local time, not by UTC", () => {
    // 01:00 on 2 October at +09:00 is still 1 October in UTC.
    const r = keptRange(tripOf(atHotel("late", on(2, 1)), atHotel("next", on(3, 22))));
    expect(r).toMatchObject({ first: "2026-10-02", last: "2026-10-03", from: on(1, 0), to: on(5, 0) });
  });

  it("starts in the first log's zone and ends in the last log's zone", () => {
    const honolulu: Zone = { kind: "offset", minutes: -600 };
    // Tokyo on 1 October, then Honolulu on 3 October at 18:00 local.
    const r = keptRange(tripOf(atHotel("tokyo", T(9)), atHotel("honolulu", Date.UTC(2026, 9, 4, 4), honolulu)));
    expect(r).toEqual({
      first: "2026-10-01",
      last: "2026-10-03",
      from: on(0, 0),
      // 24:00 on 3 October at -10:00 is 10:00 UTC on 4 October; a day later, 5 October.
      to: Date.UTC(2026, 9, 5, 10),
    });
  });

  it("finds midnight of a day the clocks change on in that day's own offset", () => {
    const london: Zone = { kind: "iana", name: "Europe/London" };
    // 25 October 2026, when London goes back from +01:00 to +00:00.
    const r = keptRange(tripOf(atHotel("sunday", Date.UTC(2026, 9, 25, 12), london)));
    expect(r).toEqual({
      first: "2026-10-25",
      last: "2026-10-25",
      // 00:00 on 25 October is 23:00 UTC the day before, in summer time.
      from: Date.UTC(2026, 9, 24, 23) - 24 * HOUR,
      // 24:00 on 25 October is 00:00 UTC on 26 October, in winter time.
      to: Date.UTC(2026, 9, 26, 0) + 24 * HOUR,
    });
  });

  // "A trip with no logs has no days and keeps nothing."
  it("gives nothing for a trip with no logs", () => {
    expect(keptRange(tripOf())).toBeUndefined();
    expect(keptRange({ ...tripOf(), places: [hotel] })).toBeUndefined();
  });

  // "The trip's days are its first and last days as its timeline shows them, the span on its row of the trip list."
  it("has the same days as the trip's row on the list, whatever its logs", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -3 * 24 * 60, max: 6 * 24 * 60 }), { minLength: 1, maxLength: 8 }), (minutes) => {
        const c = tripOf(...minutes.map((m, i) => atHotel(`l${String(i)}`, T(0) + m * MINUTE)));
        const summary = tripSummary(c);
        expect(keptRange(c)).toMatchObject({ first: summary.firstDay, last: summary.lastDay });
      }),
    );
  });
});

describe("keepHistory: which part is kept", () => {
  it("keeps the file's stays and positions within the trip's days and a day either side, and drops the rest", () => {
    const h = history(
      [stay(T(11), T(13), shrine), stay(on(5, 10), on(5, 12), lake)],
      [point(T(14), lake), point(on(0, 0, 1), lake), point(on(2, 23, 59), lake), point(on(-1, 23, 59), shrine), point(on(3, 0, 1), shrine), point(on(9, 12), shrine)],
    );
    const k = kept(day(), h);
    expect(k.days).toEqual(oneDay);
    expect(instants(k)).toEqual([on(0, 0, 1), T(14), on(2, 23, 59)]);
    expect(k.history.stays).toEqual([stay(T(11), T(13), shrine)]);
  });

  it("keeps positions in the day's margin, beyond the 6 hours a history import reads", () => {
    // 20:00 on 30 September: 13 hours before the first log, within the day kept before the trip.
    const k = kept(day(), history([], [point(T(12), shrine), point(on(0, 20), lake)]));
    expect(instants(k)).toEqual([on(0, 20), T(12)]);
  });

  // "A trip with no logs has no days and keeps nothing."
  it("keeps nothing for a trip with no logs", () => {
    expect(keepHistory(tripOf(), history([stay(T(11), T(13), shrine)], [point(T(12), shrine)]), undefined)).toBeUndefined();
  });

  // "Nothing new is kept when the file holds no position within the trip's span (when the result
  // says 'Your location history has nothing between …')."
  it("keeps nothing when the file has nothing within the trip's span, even in the day either side", () => {
    // 07:00 on 30 September and 08:00 on 2 October: within the kept days, beyond the span's 6 hours.
    const h = history([stay(on(0, 7), on(0, 8), lake)], [point(on(0, 7), lake), point(on(2, 8), shrine)]);
    expect(keepHistory(day(), h, undefined)).toBeUndefined();
  });

  it("leaves what was kept before as it was when the file has nothing within the trip's span", () => {
    const earlier = kept(day(), history([], [point(T(12), shrine)]));
    const far = history([stay(on(20, 9), on(20, 10), lake)], [point(on(20, 9), lake)]);
    expect(keepHistory(day(), far, earlier)).toBe(earlier);
  });

  it("keeps a file that only has stays within the trip's span", () => {
    const k = kept(day(), history([stay(T(11), T(13), shrine)]));
    expect(k.history).toEqual(history([stay(T(11), T(13), shrine)]));
    expect(k.days).toEqual(oneDay);
  });
});

// "A later history import adds to it rather than replacing it: the positions and stays are those of
// both, with exact repeats dropped ... The days it covers are kept as a list of ranges, joined where
// they overlap or touch, so that days never kept are never claimed."
describe("keepHistory: a later import adds to what is kept", () => {
  it("keeps the stays and positions of both files", () => {
    const first = kept(day(), history([stay(T(11), T(12), shrine)], [point(T(10), lake)]));
    const both = kept(day(), history([stay(T(15), T(16), lake)], [point(T(17), shrine)]), first);
    expect(instants(both)).toEqual([T(10), T(17)]);
    expect([...both.history.stays].sort((a, b) => a.start - b.start)).toEqual([stay(T(11), T(12), shrine), stay(T(15), T(16), lake)]);
    expect(both.days).toEqual(oneDay);
  });

  it("drops exact repeats, so the same file kept again changes nothing", () => {
    const h = history([stay(T(11), T(12), shrine)], [point(T(10), lake), point(T(14), shrine)]);
    const once = kept(day(), h);
    expect(kept(day(), h, once)).toEqual(once);
  });

  it("keeps a position once when two files both hold it, and two positions at one moment in different spots", () => {
    const first = kept(day(), history([], [point(T(10), lake), point(T(12), shrine)]));
    const both = kept(day(), history([], [point(T(12), shrine), point(T(12), lake)]), first);
    expect(both.history.points).toHaveLength(3);
  });

  it("keeps what was kept before outside the trip's present days", () => {
    // Kept when the trip was on 20 September; the trip is now on 1 October.
    const earlier: KeptHistory = { days: [{ first: "2026-09-20", last: "2026-09-20" }], history: history([], [point(Date.UTC(2026, 8, 20, 3), lake)]) };
    const both = kept(day(), history([], [point(T(12), shrine)]), earlier);
    expect(instants(both)).toEqual([Date.UTC(2026, 8, 20, 3), T(12)]);
  });

  it("keeps days apart as two ranges, in order", () => {
    const earlier: KeptHistory = { days: [{ first: "2026-10-09", last: "2026-10-12" }], history: history([], [point(on(10, 12), lake)]) };
    const both = kept(day(), history([], [point(T(12), shrine)]), earlier);
    expect(both.days).toEqual([{ first: "2026-10-01", last: "2026-10-01" }, { first: "2026-10-09", last: "2026-10-12" }]);
  });

  it("joins ranges that touch", () => {
    const earlier: KeptHistory = { days: [{ first: "2026-09-28", last: "2026-09-30" }], history: history([], [point(on(0, 12), lake)]) };
    expect(kept(day(), history([], [point(T(12), shrine)]), earlier).days).toEqual([{ first: "2026-09-28", last: "2026-10-01" }]);
  });

  it("joins ranges that overlap, and a range within another", () => {
    const overlapping: KeptHistory = { days: [{ first: "2026-09-30", last: "2026-10-02" }], history: history([], [point(on(2, 12), lake)]) };
    expect(kept(day(), history([], [point(T(12), shrine)]), overlapping).days).toEqual([{ first: "2026-09-30", last: "2026-10-02" }]);
    const wide = tripOf(atHotel("a", on(0, 9)), atHotel("b", on(4, 9)));
    const within: KeptHistory = { days: [{ first: "2026-10-01", last: "2026-10-02" }], history: history([], [point(on(1, 12), lake)]) };
    expect(kept(wide, history([], [point(on(3, 12), shrine)]), within).days).toEqual([{ first: "2026-09-30", last: "2026-10-04" }]);
  });

  it("joins a new range that bridges two kept ones into one", () => {
    const earlier: KeptHistory = {
      days: [{ first: "2026-09-27", last: "2026-09-30" }, { first: "2026-10-02", last: "2026-10-05" }],
      history: history([], [point(on(-1, 12), lake), point(on(3, 12), lake)]),
    };
    expect(kept(day(), history([], [point(T(12), shrine)]), earlier).days).toEqual([{ first: "2026-09-27", last: "2026-10-05" }]);
  });
});

// "Each history import ... keeps the file's part within those days": a stay that crosses an edge of
// the kept days overlaps them, so it is in the part within them, as a history import reads a stay
// that overlaps the trip's span. A photo in the day either side, during the stay, is then placed from it.
describe("keepHistory: stays crossing the edge of the kept days", () => {
  // The kept days run from 00:00 on 30 September to 24:00 on 2 October (on(0, 0) to on(3, 0)).
  const intoRange = stay(on(-1, 20), on(0, 10), lake);
  const outOfRange = stay(on(2, 18), on(3, 8), shrine);
  const file = history([intoRange, outOfRange], [point(T(12), shrine)]);

  it("keeps a stay that starts before the kept days and ends within them", () => {
    const k = kept(day(), file);
    const kept1 = k.history.stays.filter((s) => s.lat === lake.lat && s.lng === lake.lng);
    expect(kept1).toHaveLength(1);
    expect(kept1[0]?.start).toBeLessThanOrEqual(on(0, 9));
    expect(kept1[0]?.end).toBe(on(0, 10));
  });

  it("keeps a stay that starts within the kept days and ends after them", () => {
    const k = kept(day(), file);
    const kept2 = k.history.stays.filter((s) => s.lat === shrine.lat && s.lng === shrine.lng);
    expect(kept2).toHaveLength(1);
    expect(kept2[0]?.start).toBe(on(2, 18));
    expect(kept2[0]?.end).toBeGreaterThanOrEqual(on(2, 20));
  });

  it("does not keep a stay wholly outside the kept days", () => {
    const k = kept(day(), history([stay(on(-2, 8), on(-1, 23, 59), lake), stay(on(3, 0, 1), on(3, 9), lake)], [point(T(12), shrine)]));
    expect(k.history.stays).toEqual([]);
  });

  it("places a photo of the day before the trip, during a stay that began before the kept days, from what is kept", () => {
    const k = kept(day(), file);
    // Imported later: a photo without coordinates at 09:00 on 30 September.
    const later = tripOf(row("early", on(0, 9)), atHotel("morning", T(9)), atHotel("evening", T(20)));
    const placed = placeFromHistory(later, k.history, NOW).contents;
    expect(placeOf(placed, "early-p")?.lat).toBeCloseTo(lake.lat, 5);
    expect(placeOf(placed, "early-p")?.lng).toBeCloseTo(lake.lng, 5);
  });

  it("places a photo of the day after the trip, during a stay that ends after the kept days, from what is kept", () => {
    const k = kept(day(), file);
    // Imported later: a photo without coordinates at 20:00 on 2 October.
    const later = tripOf(atHotel("morning", T(9)), atHotel("evening", T(20)), row("late", on(2, 20)));
    const placed = placeFromHistory(later, k.history, NOW).contents;
    expect(placeOf(placed, "late-p")?.lat).toBeCloseTo(shrine.lat, 5);
    expect(placeOf(placed, "late-p")?.lng).toBeCloseTo(shrine.lng, 5);
  });
});

// "Photos outside the kept days, as when the trip's dates have moved since, are simply not placed from it."
describe("placing from what is kept after the trip's dates move", () => {
  it("places a photo within the kept days and not one taken days later, though the file held both", () => {
    const file = history([stay(T(11), T(13), shrine), stay(on(5, 11), on(5, 13), lake)]);
    const k = kept(day(), file);
    // Photos imported later: one at noon on 1 October, one at noon on 5 October, beside a log on 6 October.
    const later = tripOf(atHotel("morning", T(9)), row("noon", T(12)), atHotel("evening", T(20)), row("fifth", on(5, 12)), atHotel("sixth", on(6, 9)));
    const placed = placeFromHistory(later, k.history, NOW).contents;
    expect(placeOf(placed, "noon-p")?.lat).toBeCloseTo(shrine.lat, 5);
    expect(placeOf(placed, "fifth-p")).toBeUndefined();
    // The file itself would have placed it: what is kept is all that is used.
    expect(placeOf(placeFromHistory(later, file, NOW).contents, "fifth-p")?.lng).toBeCloseTo(lake.lng, 5);
  });
});

describe("keepHistory properties", () => {
  // A day of photos without coordinates in rows between the hotel at 09:00 and 20:00, and files
  // whose stays and positions run from two days before to two days after it.
  const minute = fc.integer({ min: 0, max: 10 * 60 });
  const wide = fc.integer({ min: -3 * 24 * 60, max: 3 * 24 * 60 });
  const spot = fc.record({ lat: fc.double({ min: 34.9, max: 35.1, noNaN: true }), lng: fc.double({ min: 135.6, max: 135.9, noNaN: true }) });
  const photos = fc.uniqueArray(minute, { minLength: 1, maxLength: 6 }).map((ms) => ms.sort((a, b) => a - b).map((m, i) => row(`u${String(i)}`, T(9, 30) + m * MINUTE)));
  const stays = fc.array(fc.tuple(wide, fc.integer({ min: 0, max: 3 * 24 * 60 }), spot).map(([m, length, p]) => stay(T(9, 30) + m * MINUTE, T(9, 30) + (m + length) * MINUTE, p)), { maxLength: 4 });
  const points = fc.array(fc.tuple(fc.oneof(minute, wide), spot).map(([m, p]) => point(T(9, 30) + m * MINUTE, p)), { maxLength: 12 });
  const files = fc.tuple(stays, points).map(([s, p]) => history(s, p));
  const shuffled = (h: LocationHistory) => fc.tuple(fc.shuffledSubarray(h.stays, { minLength: h.stays.length }), fc.shuffledSubarray(h.points, { minLength: h.points.length })).map(([s, p]) => history(s, p));

  it("changes nothing when the same file is kept again", () => {
    fc.assert(
      fc.property(photos, files, (rows, h) => {
        const c = day(...rows);
        const once = keepHistory(c, h, undefined);
        expect(keepHistory(c, h, once)).toEqual(once);
      }),
    );
  });

  it("keeps the same whatever order the file lists its stays and positions in", () => {
    fc.assert(
      fc.property(photos, files.chain((h) => fc.tuple(fc.constant(h), shuffled(h))), (rows, [h, s]) => {
        const c = day(...rows);
        expect(keepHistory(c, s, undefined)).toEqual(keepHistory(c, h, undefined));
      }),
    );
  });

  it("keeps the same whichever of two files is imported first", () => {
    fc.assert(
      fc.property(photos, files, files, (rows, a, b) => {
        const c = day(...rows);
        expect(keepHistory(c, b, keepHistory(c, a, undefined))).toEqual(keepHistory(c, a, keepHistory(c, b, undefined)));
      }),
    );
  });

  // "Later photo imports place from it ... by the rules of 'What the app does'": what is kept covers
  // all a history import reads for the trip, so it places the trip's photos as the file does.
  it("places the trip's photos as the whole file does", () => {
    fc.assert(
      fc.property(photos, files, (rows, h) => {
        const c = day(...rows);
        const k = keepHistory(c, h, undefined);
        const fromFile = placeFromHistory(c, h, NOW);
        if (k === undefined) expect(fromFile.summary.fromHistory).toBe(0);
        else expect(placeFromHistory(c, k.history, NOW).contents).toEqual(fromFile.contents);
      }),
    );
  });

  // An import using a kept history, done twice, changes nothing the second time.
  it("changes nothing when what is kept places the same trip again", () => {
    fc.assert(
      fc.property(photos, files, (rows, h) => {
        const c = day(...rows);
        const k = keepHistory(c, h, undefined);
        if (k === undefined) return;
        const once = placeFromHistory(c, k.history, NOW).contents;
        expect(placeFromHistory(once, k.history, NOW + 1).contents).toEqual(once);
      }),
    );
  });

  it("places the same whichever of two files was kept first", () => {
    fc.assert(
      fc.property(photos, files, files, (rows, a, b) => {
        const c = day(...rows);
        const ab = keepHistory(c, b, keepHistory(c, a, undefined));
        const ba = keepHistory(c, a, keepHistory(c, b, undefined));
        if (ab === undefined || ba === undefined) return;
        expect(placeFromHistory(c, ab.history, NOW)).toEqual(placeFromHistory(c, ba.history, NOW));
      }),
    );
  });
});
