import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importPhotos, type ImportResult, type PhotoReading, type TripContents } from "./import";
import type { Log, LogId, Photo, PhotoId, Place, PlaceId, TripId } from "./model";
import { instantFromWallClock, type Zone } from "./time";

// The rules of spec/features/photo-import.md, "Placing photos", "Duplicates" and "After import".
// What a user sees of them is in tests/e2e/both-import*.spec.ts.

const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const plus9: Zone = { kind: "offset", minutes: 540 };
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const tripId = "trip-1" as TripId;
const empty: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: taipei },
  places: [],
  logs: [],
  photos: [],
};
const NOW = 1_000;

// Nara Park, a spot about 33 m away, and Todai-ji's Great Buddha Hall about 1 km away.
const nara = { kind: "present", lat: 34.685, lng: 135.843 } as const;
const naraNearby = { kind: "present", lat: 34.6853, lng: 135.843 } as const;
/** About `meters` north of Nara Park. */
const north = (meters: number) => ({ kind: "present", lat: 34.685 + meters / 111_195, lng: 135.843 }) as const;
const todaiji = { kind: "present", lat: 34.689, lng: 135.8398 } as const;
const absent = { kind: "absent" } as const;
const stripped = { kind: "stripped" } as const;
const at = (hour: number, minute = 0) => ({ year: 2026, month: 10, day: 1, hour, minute, second: 0 });
/** The instant of `at(hour, minute)` read at +09:00. */
const instantAt = (hour: number, minute = 0) => instantFromWallClock(at(hour, minute), plus9);

function photo(hash: string, overrides: Partial<PhotoReading> = {}): PhotoReading {
  return {
    contentHash: hash,
    capturedAt: at(12),
    offset: plus9,
    coords: nara,
    modifiedAt: Date.UTC(2026, 10, 1),
    ...overrides,
  };
}

/** The trip after applying an import. */
const apply = (c: TripContents, r: ImportResult): TripContents => ({
  ...c,
  places: [...c.places, ...r.places],
  logs: [...c.logs.map((l) => r.updatedLogs.find((u) => u.id === l.id) ?? l), ...r.logs],
  photos: [...c.photos, ...r.photos],
});

/** The log a photo became, new or updated. */
function logOf(r: ImportResult, hash: string, contents: TripContents = empty): Log {
  const p = [...contents.photos, ...r.photos].find((x) => x.contentHash === hash);
  const log = [...r.updatedLogs, ...r.logs, ...contents.logs].find((l) => l.id === p?.logId);
  if (!log) throw new Error(`no log for photo ${hash}`);
  return log;
}

/** What the import left on a log: its place, how it was estimated, why it is on the to-do list. */
const outcome = (log: Log) => ({ placeId: log.placeId, estimated: log.estimated, todo: log.todo ?? [] });
const estimatedAt = (placeId: PlaceId | undefined) => ({ placeId, estimated: "neighbours", todo: [] });
const toPlace = { placeId: undefined, estimated: undefined, todo: ["no-place"] };

// ---- an existing trip, for neighbours that are already in it ----

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 34.685, lng: 135.843, name: "Hotel", source: "search" };
/** A log already in the trip at `hour:minute`, with a photo whose time came from `timeSource`, unless `photoless`. */
function existing(id: string, hour: number, minute: number, fields: Partial<Log> = {}, timeSource: Photo["timeSource"] | "photoless" = "metadata") {
  const log: Log = { id: id as LogId, tripId, time: { instant: instantAt(hour, minute), zone: plus9, zoneSource: "metadata" }, createdAt: 0, ...fields };
  const photos: Photo[] =
    timeSource === "photoless"
      ? []
      : [{ id: `photo-${id}` as PhotoId, tripId, logId: log.id, contentHash: `existing-${id}`, time: log.time, timeSource, coords: absent }];
  return { log, photos };
}
function tripWith(...items: { log: Log; photos: Photo[] }[]): TripContents {
  return { ...empty, places: [hotel], logs: items.map((i) => i.log), photos: items.flatMap((i) => i.photos) };
}

describe("importPhotos", () => {
  it("creates a log at the capture time read in the metadata's offset", () => {
    const result = importPhotos(empty, [photo("a")], NOW);
    expect(result.logs).toHaveLength(1);
    expect(logOf(result, "a")).toMatchObject({
      tripId,
      time: { instant: Date.UTC(2026, 9, 1, 3), zone: plus9, zoneSource: "metadata" },
      createdAt: NOW,
    });
  });

  it("takes the zone from the coordinates when the metadata has no offset, else the trip's", () => {
    const result = importPhotos(empty, [photo("a", { offset: undefined, coordsZone: tokyo }), photo("b", { offset: undefined, coords: absent })], NOW);
    expect([logOf(result, "a").time, logOf(result, "b").time]).toMatchObject([
      { zoneSource: "coordinates", zone: tokyo },
      { zoneSource: "trip", zone: taipei },
    ]);
  });

  it("uses the file's modification time when there is no capture time, and puts the log on the to-do list", () => {
    const modifiedAt = Date.UTC(2026, 10, 5, 8);
    const result = importPhotos(empty, [photo("a", { capturedAt: undefined, modifiedAt })], NOW);
    expect(logOf(result, "a").time.instant).toBe(modifiedAt);
    expect(result.photos[0]?.timeSource).toBe("file");
    expect(logOf(result, "a").todo).toContain("time-from-file");
  });

  it("places a photo with a file time from its own coordinates, still asking about the time", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: undefined })], NOW);
    expect(logOf(result, "a").placeId).toBeDefined();
    expect(logOf(result, "a").todo).toEqual(["time-from-file"]);
    expect(result.summary).toMatchObject({ placed: 1, toPlace: 0 });
  });

  it("keeps a walk across a large site one visit and one inferred place", () => {
    const walk = [0, 40, 80, 120, 160].map((m, i) => photo(`p${String(i)}`, { capturedAt: at(12, i * 5), coords: north(m) }));
    const result = importPhotos(empty, walk, NOW);
    expect(result.places).toHaveLength(1);
    expect(result.places[0]?.source).toBe("inferred");
    expect(new Set(result.logs.map((l) => l.placeId))).toEqual(new Set([result.places[0]?.id]));
  });

  it("starts a new place for a visit farther off", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 5), coords: todaiji })], NOW);
    expect(result.places).toHaveLength(2);
    expect(logOf(result, "a").placeId).not.toBe(logOf(result, "b").placeId);
  });

  it("puts a later visit to the same spot at the same place", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: at(9) }), photo("b", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(20), coords: naraNearby })], NOW);
    expect(result.places).toHaveLength(2);
    expect(logOf(result, "c").placeId).toBe(logOf(result, "a").placeId);
  });

  it("reuses a place the user chose and leaves nothing to look at", () => {
    const result = importPhotos({ ...empty, places: [hotel] }, [photo("a")], NOW);
    expect(result.places).toEqual([]);
    expect(outcome(logOf(result, "a"))).toEqual({ placeId: "hotel", estimated: undefined, todo: [] });
  });

  it("leaves a photo placed from its own coordinates off the to-do list and unmarked", () => {
    const result = importPhotos(empty, [photo("a")], NOW);
    expect(logOf(result, "a").estimated).toBeUndefined();
    expect(logOf(result, "a").todo).toBeUndefined();
  });

  it("tells stripped coordinates apart from missing ones, and with no neighbours places neither", () => {
    const result = importPhotos(empty, [photo("a", { coords: stripped }), photo("b", { coords: absent })], NOW);
    expect(result.photos.map((p) => [p.contentHash, p.coords.kind]).sort()).toEqual([
      ["a", "stripped"],
      ["b", "absent"],
    ]);
    expect([outcome(logOf(result, "a")), outcome(logOf(result, "b"))]).toEqual([toPlace, toPlace]);
  });

  describe("a photo without coordinates", () => {
    it("is estimated at the place its neighbours share when they are within an hour of each other", () => {
      const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40), coords: naraNearby })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(estimatedAt(logOf(result, "a").placeId));
    });

    it("is estimated when its neighbours are exactly an hour apart", () => {
      const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 30), coords: absent }), photo("c", { capturedAt: at(11) })], NOW);
      expect(logOf(result, "b").estimated).toBe("neighbours");
    });

    it("keeps its own zone when estimated, not the place's", () => {
      const result = importPhotos(
        empty,
        // 09:20 in Taipei is 10:20 at +09:00, between the two.
        [photo("a", { capturedAt: at(10), coordsZone: tokyo }), photo("b", { capturedAt: at(9, 20), coords: absent, offset: undefined }), photo("c", { capturedAt: at(10, 40), coordsZone: tokyo })],
        NOW,
      );
      expect(logOf(result, "b").estimated).toBe("neighbours");
      expect(logOf(result, "b").time).toMatchObject({ zone: taipei, zoneSource: "trip" });
    });

    it("goes on the to-do list when its neighbours are at different places", () => {
      const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 5), coords: absent }), photo("c", { capturedAt: at(10, 10), coords: todaiji })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(toPlace);
    });

    it("goes on the to-do list with a neighbour on one side only", () => {
      const before = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: absent })], NOW);
      const after = importPhotos(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect([outcome(logOf(before, "b")), outcome(logOf(after, "b"))]).toEqual([toPlace, toPlace]);
    });

    it("goes on the to-do list when neighbours at one place are more than an hour apart, as the hotel morning and night", () => {
      const result = importPhotos(empty, [photo("a", { capturedAt: at(8) }), photo("b", { capturedAt: at(14), coords: absent }), photo("c", { capturedAt: at(21), coords: naraNearby })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(toPlace);
      const justOver = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 30), coords: absent }), photo("c", { capturedAt: at(11, 1) })], NOW);
      expect(outcome(logOf(justOver, "b"))).toEqual(toPlace);
    });

    it("is judged with the rest of a burst without coordinates, all estimated together", () => {
      const burst = ["b1", "b2", "b3"].map((h, i) => photo(h, { capturedAt: at(10, 10 + i * 10), coords: absent }));
      const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), ...burst, photo("c", { capturedAt: at(10, 45) })], NOW);
      const place = logOf(result, "a").placeId;
      expect(["b1", "b2", "b3"].map((h) => outcome(logOf(result, h)))).toEqual([estimatedAt(place), estimatedAt(place), estimatedAt(place)]);
    });

    it("counts as stripped or missing alike: a stripped photo estimated is not on the to-do list", () => {
      const result = importPhotos(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: stripped }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(estimatedAt(logOf(result, "a").placeId));
    });

    it("is never estimated when its time came from the file", () => {
      const result = importPhotos(
        empty,
        [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: undefined, coords: absent, modifiedAt: instantAt(10, 20) }), photo("c", { capturedAt: at(10, 40) })],
        NOW,
      );
      const log = logOf(result, "b");
      expect(log.placeId).toBeUndefined();
      expect(log.estimated).toBeUndefined();
      expect([...(log.todo ?? [])].sort()).toEqual(["no-place", "time-from-file"]);
    });
  });

  describe("neighbours that vouch for a place", () => {
    it("include logs already in the trip", () => {
      const trip = tripWith(existing("before", 10, 0, { placeId: hotel.id }));
      const result = importPhotos(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(estimatedAt(hotel.id));
    });

    it("include a log the user placed by hand", () => {
      const trip = tripWith(existing("written", 10, 0, { placeId: hotel.id, description: "Breakfast" }, "photoless"));
      const result = importPhotos(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(estimatedAt(hotel.id));
    });

    it("leave out an estimated log, looking past it", () => {
      const trip = tripWith(existing("guessed", 10, 0, { placeId: hotel.id, estimated: "neighbours" }));
      const result = importPhotos(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(toPlace);
    });

    it("leave out a log whose time came from the file", () => {
      const result = importPhotos(
        empty,
        [photo("a", { capturedAt: undefined, modifiedAt: instantAt(10) }), photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })],
        NOW,
      );
      expect(outcome(logOf(result, "b"))).toEqual(toPlace);
    });

    it("leave out an existing log whose photo's time came from the file", () => {
      const trip = tripWith(existing("copied", 10, 0, { placeId: hotel.id, todo: ["time-from-file"] }, "file"));
      const result = importPhotos(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(outcome(logOf(result, "b"))).toEqual(toPlace);
    });
  });

  describe("logs an earlier import left", () => {
    it("are estimated by a later import that brings their missing neighbour", () => {
      const first = importPhotos(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      const trip = apply(empty, first);
      expect(outcome(logOf(first, "b"))).toEqual(toPlace);

      const second = importPhotos(trip, [photo("a", { capturedAt: at(10) })], NOW + 1);
      expect(second.updatedLogs.map((l) => l.id)).toEqual([logOf(first, "b").id]);
      expect(outcome(logOf(second, "b", trip))).toEqual(estimatedAt(logOf(first, "c").placeId));
    });

    // "After import": the summary says how many photos an earlier import left that this one placed.
    it("are counted in the summary of the import that estimated them, apart from its own photos", () => {
      const first = importPhotos(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(first.summary.estimatedEarlier).toBe(0);

      const second = importPhotos(apply(empty, first), [photo("a", { capturedAt: at(10) })], NOW + 1);
      expect(second.summary).toMatchObject({ selected: 1, placed: 1, estimatedEarlier: 1, toPlace: 0 });
    });

    it("end as they would have if all photos were imported together", () => {
      const camera = [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("d", { capturedAt: at(15), coords: absent })];
      const phone = [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) }), photo("e", { capturedAt: at(18), coords: todaiji })];
      const together = apply(empty, importPhotos(empty, [...camera, ...phone], NOW));
      const first = apply(empty, importPhotos(empty, camera, NOW));
      const split = apply(first, importPhotos(first, phone, NOW));
      // Place identifiers depend on which photo made the place; compare what each log was left with.
      const shape = (c: TripContents) =>
        ["a", "b", "c", "d", "e"].map((h) => {
          const log = c.logs.find((l) => l.id === c.photos.find((p) => p.contentHash === h)?.logId);
          return { hasPlace: log?.placeId !== undefined, estimated: log?.estimated, todo: log?.todo ?? [] };
        });
      expect(shape(split)).toEqual(shape(together));
    });

    it("are left alone once the user dealt with them", () => {
      // No marks: a note written by hand, or a log whose to-do the user cleared.
      const trip = tripWith(existing("note", 10, 20, {}, "photoless"), existing("cleared", 10, 25));
      const result = importPhotos(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(result.updatedLogs).toEqual([]);
    });

    it("are left alone when on the list only for a reason other than no place", () => {
      const trip = tripWith(existing("newer", 10, 20, { todo: ["other"] }));
      const result = importPhotos(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(result.updatedLogs).toEqual([]);
    });
  });

  it("creates one log for the same photo selected twice or already in the trip", () => {
    const first = importPhotos(empty, [photo("a"), photo("a")], NOW);
    expect(first.logs).toHaveLength(1);
    expect(first.summary.duplicates).toBe(1);
    const again = importPhotos(apply(empty, first), [photo("a")], NOW);
    expect(again.logs).toEqual([]);
    expect(again.summary.duplicates).toBe(1);
  });

  it("summarizes photos placed from their coordinates, estimated, left to place and already there", () => {
    const result = importPhotos(
      empty,
      [
        photo("a", { capturedAt: at(10) }),
        photo("b", { capturedAt: at(10, 20), coords: stripped }),
        photo("c", { capturedAt: at(10, 40) }),
        photo("d", { capturedAt: at(15), coords: absent }),
        photo("e", { capturedAt: undefined, coords: absent }),
        photo("a", { capturedAt: at(10) }),
      ],
      NOW,
    );
    expect(result.summary).toEqual({ selected: 6, placed: 2, estimated: 1, toPlace: 2, duplicates: 1, estimatedEarlier: 0 });
  });
});

describe("importPhotos properties", () => {
  const coords = fc.oneof(
    fc.record({ kind: fc.constant("present" as const), lat: fc.double({ min: 34.68, max: 34.7, noNaN: true }), lng: fc.double({ min: 135.83, max: 135.85, noNaN: true }) }),
    fc.constant({ kind: "absent" as const }),
    fc.constant({ kind: "stripped" as const }),
  );
  const reading = fc.record({
    contentHash: fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"),
    capturedAt: fc.option(
      fc.record({ year: fc.constant(2026), month: fc.constant(10), day: fc.integer({ min: 1, max: 3 }), hour: fc.integer({ min: 0, max: 23 }), minute: fc.constantFrom(0, 20, 40), second: fc.constant(0) }),
      { nil: undefined },
    ),
    offset: fc.option(fc.constant(plus9), { nil: undefined }),
    coords,
    modifiedAt: fc.integer({ min: Date.UTC(2026, 9, 1), max: Date.UTC(2026, 9, 4) }),
  });
  // Same content means the same file, so the same reading.
  const selection = fc.array(reading, { maxLength: 12 }).map((rs) => [...new Map(rs.map((r) => [r.contentHash, r])).values()]);

  it("changes nothing when the same photos are imported again", () => {
    fc.assert(
      fc.property(selection, (photos) => {
        const once = apply(empty, importPhotos(empty, photos, NOW));
        const again = importPhotos(once, photos, NOW + 1);
        expect([again.places, again.logs, again.updatedLogs, again.photos]).toEqual([[], [], [], []]);
      }),
    );
  });

  it("gives the same result whatever order the photos were selected in", () => {
    fc.assert(
      fc.property(selection.chain((photos) => fc.tuple(fc.constant(photos), fc.shuffledSubarray(photos, { minLength: photos.length }))), ([photos, shuffled]) => {
        expect(importPhotos(empty, shuffled, NOW)).toEqual(importPhotos(empty, photos, NOW));
      }),
    );
  });
});
