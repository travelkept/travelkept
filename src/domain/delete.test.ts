import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  deleteLogs,
  groupsWithStops,
  instantFromWallClock,
  timeline,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// The rule of deleting logs: spec/features/timeline.md, "Choosing logs", "Deleting logs" ("What
// can be deleted", "What goes"); spec/concepts.md, "Invariants" (logs and photos leave a trip only
// when the user merges or deletes logs; a photo belongs to exactly one log). What a user sees of it
// is in tests/e2e/both-delete-logs.spec.ts.

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;

const at = (hour: number, minute = 0, day = 1) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const yu: Place = { id: "yu" as PlaceId, tripId, lat: 31.2272, lng: 121.4921, name: "Yu Garden", source: "search" };
const tea: Place = {
  id: "tea" as PlaceId, tripId, lat: 31.2312, lng: 121.4841, source: "inferred", lookUp: true,
  candidates: [{ name: "Huxinting Teahouse", tag: "amenity=cafe", distanceMeters: 12, providerId: "osm:N1" }],
};
const bund: Place = { id: "bund" as PlaceId, tripId, lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
/** A place no log is at, left by an earlier move: not the delete's to remove. */
const pier: Place = { id: "pier" as PlaceId, tripId, lat: 31.25, lng: 121.5, name: "Old pier", source: "manual" };

const present = (p: Place) => ({ kind: "present" as const, lat: p.lat, lng: p.lng });
const absent = { kind: "absent" } as const;

function photo(id: string, logId: string, time: ReturnType<typeof at>, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time, timeSource: "metadata", coords: present(yu), ...fields };
}
function log(id: string, time: ReturnType<typeof at>, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time, createdAt: 100, ...fields };
}
const L = (...ids: string[]) => ids as LogId[];

/**
 * A day in Shanghai, Thursday 1 October 2026, and the next morning:
 * - note, The Bund, 8:00, written by hand: no photos;
 * - find, a place to find "Dumpling shop", 8:30, one photo without coordinates;
 * - y10, Yu Garden, 10:00: photos at 10:00 and 10:20;
 * - y11, Yu Garden, 11:00: photos at 11:00 and 11:10, the second estimated;
 * - tea, an unnamed place with candidates, 13:00: a photo;
 * - loose, no place, 14:00: a photo, on the to-do list;
 * - y2, Yu Garden, 9:00 on Day 2: a photo.
 * The trip also holds the old pier, which no log is at.
 */
const trip: TripContents = {
  trip: { id: tripId, name: "Shanghai", homeZone: plus8 },
  places: [yu, tea, bund, pier],
  logs: [
    log("note", at(8), { placeId: bund.id, description: "Morning walk", timeSetByUser: true }),
    log("find", at(8, 30), { toFind: { name: "Dumpling shop" } }),
    log("y10", at(10), { placeId: yu.id }),
    log("y11", at(11), { placeId: yu.id, description: "Zigzag bridge" }),
    log("tea", at(13), { placeId: tea.id }),
    log("loose", at(14), { todo: ["no-place"] }),
    log("y2", at(9, 0, 2), { placeId: yu.id }),
  ],
  photos: [
    photo("f1", "find", at(8, 30), { coords: absent }),
    photo("a1", "y10", at(10)),
    photo("a2", "y10", at(10, 20)),
    photo("b1", "y11", at(11)),
    photo("b2", "y11", at(11, 10), { coords: absent, estimated: "neighbours" }),
    photo("t1", "tea", at(13), { coords: present(tea) }),
    photo("z1", "loose", at(14), { coords: absent }),
    photo("g1", "y2", at(9, 0, 2)),
  ],
};

const logIds = (c: TripContents) => c.logs.map((l) => l.id).sort();
const photoIds = (photos: readonly Photo[]) => photos.map((p) => p.id).sort();
const placeIds = (c: TripContents) => c.places.map((p) => p.id).sort();

describe("deleteLogs", () => {
  it("removes the chosen logs and their photos, and gives back the photos it removed", () => {
    const { contents, photos } = deleteLogs(trip, L("y10", "y11"));
    expect(logIds(contents)).toEqual(["find", "loose", "note", "tea", "y2"]);
    expect(photoIds(contents.photos)).toEqual(["f1", "g1", "t1", "z1"]);
    expect(photoIds(photos)).toEqual(["a1", "a2", "b1", "b2"]);
    // The removed photos come back whole, as they were in the trip.
    expect(photos.find((p) => p.id === "b2")).toEqual(trip.photos.find((p) => p.id === "b2"));
  });

  it("leaves every other log, photo and the trip as they were", () => {
    const { contents } = deleteLogs(trip, L("y11"));
    expect(contents.trip).toEqual(trip.trip);
    expect(contents.logs).toEqual(trip.logs.filter((l) => l.id !== "y11"));
    expect(contents.photos).toEqual(trip.photos.filter((p) => p.logId !== "y11"));
  });

  it("leaves the trip it was given as it was", () => {
    const copy = structuredClone(trip);
    deleteLogs(trip, L("y10", "tea", "note"));
    expect(trip).toEqual(copy);
  });

  // "each place one of them was at that no log is at any more is removed, with its name, its
  // candidates and its marks".
  it("removes a place no log is at any more, with its candidates and marks", () => {
    const { contents } = deleteLogs(trip, L("tea"));
    expect(placeIds(contents)).toEqual(["bund", "pier", "yu"]);
  });

  // "a place another log is still at stays".
  it("keeps a place another log is still at", () => {
    const { contents } = deleteLogs(trip, L("y10", "y11"));
    expect(contents.places.find((p) => p.id === "yu")).toEqual(yu);
  });

  it("removes a place once its last log goes, though its logs go in one delete", () => {
    const { contents } = deleteLogs(trip, L("y10", "y11", "y2"));
    expect(placeIds(contents)).toEqual(["bund", "pier", "tea"]);
  });

  // "What can be deleted": logs written by hand, logs without a place and logs with a place to
  // find included.
  it("deletes a log written by hand, which has no photos, and its emptied place", () => {
    const { contents, photos } = deleteLogs(trip, L("note"));
    expect(logIds(contents)).not.toContain("note");
    expect(photos).toEqual([]);
    expect(contents.photos).toEqual(trip.photos);
    expect(placeIds(contents)).toEqual(["pier", "tea", "yu"]);
  });

  it("deletes a log with a place to find, and one without a place, removing no place", () => {
    const { contents, photos } = deleteLogs(trip, L("find", "loose"));
    expect(logIds(contents)).toEqual(["note", "tea", "y10", "y11", "y2"]);
    expect(photoIds(photos)).toEqual(["f1", "z1"]);
    expect(contents.places).toEqual(trip.places);
  });

  it("leaves a place no log was at before the delete", () => {
    const { contents } = deleteLogs(trip, L("y10"));
    expect(contents.places.find((p) => p.id === "pier")).toEqual(pier);
  });

  // "A trip with no log left shows what an empty trip shows."
  it("deletes every log, leaving no log, no photo and none of the places they were at", () => {
    const { contents, photos } = deleteLogs(trip, trip.logs.map((l) => l.id));
    expect(contents.logs).toEqual([]);
    expect(contents.photos).toEqual([]);
    expect(photoIds(photos)).toEqual(photoIds(trip.photos));
    expect(placeIds(contents)).toEqual(["pier"]);
  });

  it("throws for a log that is not in the trip", () => {
    expect(() => deleteLogs(trip, L("nowhere"))).toThrow();
    expect(() => deleteLogs(trip, L("y10", "nowhere"))).toThrow();
  });
});

// ---- Properties: every choice of logs, in any order.

const kinds = ["placed", "hand", "find", "loose"] as const;
/** A trip of logs at three places, some written by hand, some with a place to find or no place. */
const arbitraryTrip = fc
  .array(fc.record({ kind: fc.constantFrom(...kinds), place: fc.constantFrom(yu, tea, bund), photos: fc.integer({ min: 1, max: 3 }) }), { minLength: 1, maxLength: 8 })
  .map((specs): TripContents => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      const where = s.kind === "placed" || s.kind === "hand" ? { placeId: s.place.id } : s.kind === "find" ? { toFind: { name: "Shop" } } : { todo: ["no-place" as const] };
      logs.push(log(id, at(8 + i), { createdAt: i, ...where }));
      if (s.kind !== "hand") for (let k = 0; k < s.photos; k++) photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10)));
    });
    return { trip: { id: tripId, name: "Generated", homeZone: plus8 }, places: [yu, tea, bund, pier], logs, photos };
  });

const withChoice = arbitraryTrip.chain((contents) =>
  fc.record({
    contents: fc.constant(contents),
    ids: fc.subarray(contents.logs.map((l) => l.id)),
    shuffle: fc.array(fc.nat(), { minLength: contents.logs.length, maxLength: contents.logs.length }),
  }),
);
const reorder = (ids: LogId[], keys: number[]) => ids.map((id, i) => ({ id, k: keys[i] ?? 0 })).sort((a, b) => a.k - b.k).map((x) => x.id);

describe("for every choice of logs to delete", () => {
  it("removes exactly the chosen logs and their photos, and gives back those photos", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        const { contents: after, photos } = deleteLogs(contents, ids);
        expect(after.logs).toEqual(contents.logs.filter((l) => !ids.includes(l.id)));
        expect(after.photos).toEqual(contents.photos.filter((p) => !ids.includes(p.logId)));
        expect(photoIds(photos)).toEqual(photoIds(contents.photos.filter((p) => ids.includes(p.logId))));
      }),
    );
  });

  // concepts.md, "Invariants": a photo belongs to exactly one log; no photo is dropped but those deleted.
  it("leaves every photo left in a log left, and every photo either left or given back", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        const { contents: after, photos } = deleteLogs(contents, ids);
        const left = new Set(after.logs.map((l) => l.id));
        for (const p of after.photos) expect(left.has(p.logId)).toBe(true);
        expect(after.photos.length + photos.length).toBe(contents.photos.length);
      }),
    );
  });

  it("removes only the places a chosen log was at that no log left is at, and leaves every log left at a place the trip has", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        const { contents: after } = deleteLogs(contents, ids);
        const chosenAt = new Set(contents.logs.filter((l) => ids.includes(l.id)).map((l) => l.placeId));
        const stillAt = new Set(after.logs.map((l) => l.placeId));
        expect(after.places).toEqual(contents.places.filter((p) => !chosenAt.has(p.id) || stillAt.has(p.id)));
        const kept = new Set(after.places.map((p) => p.id));
        for (const l of after.logs) if (l.placeId !== undefined) expect(kept.has(l.placeId)).toBe(true);
      }),
    );
  });

  it("deletes the same way whatever order the logs are given in", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids, shuffle }) => {
        const a = deleteLogs(contents, ids);
        const b = deleteLogs(contents, reorder(ids, shuffle));
        expect(b.contents).toEqual(a.contents);
        expect(photoIds(b.photos)).toEqual(photoIds(a.photos));
      }),
    );
  });
});

// ---- Groups: spec/features/timeline.md, "When stops change": "Deleting stops leaves the group
// with the rest; it does not split it"; a recorded first or last stop that goes is replaced by the
// stop next to it inside the span, so the logs that had joined stay; a group with fewer than two
// recorded stops left goes. What groups are is in groups.test.ts.

describe("deleting stops of a group", () => {
  const group = (id: string, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name: `Group ${id}`, logIds: L(...logIds) });
  const grouped = (...groups: Group[]): TripContents => ({ ...trip, groups });
  const recorded = (c: TripContents) => (c.groups ?? []).map((g) => [g.id, g.logIds]);
  const shown = (c: TripContents) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);

  it("leaves one group with the rest when a stop in its middle goes", () => {
    const { contents } = deleteLogs(grouped(group("g", "y10", "y11", "tea", "loose")), L("y11"));
    expect(recorded(contents)).toEqual([["g", L("y10", "tea", "loose")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "tea", "loose")]]);
  });

  it("leaves one group when several stops go, whichever they are", () => {
    const { contents } = deleteLogs(grouped(group("g", "find", "y10", "y11", "tea", "loose")), L("y10", "tea"));
    expect(shown(contents)).toEqual([["g", L("find", "y11", "loose")]]);
  });

  // y11 and tea had joined by lying in the span; only the ends were recorded.
  it("records the stop next to a recorded first stop deleted, so the logs that had joined stay", () => {
    const { contents } = deleteLogs(grouped(group("g", "y10", "loose")), L("y10"));
    expect(recorded(contents)).toEqual([["g", L("y11", "loose")]]);
    expect(shown(contents)).toEqual([["g", L("y11", "tea", "loose")]]);
  });

  it("records the stop next to a recorded last stop deleted, a log that had joined", () => {
    const { contents } = deleteLogs(grouped(group("g", "y10", "loose")), L("loose"));
    expect(recorded(contents)).toEqual([["g", L("y10", "tea")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y11", "tea")]]);
  });

  it("removes a group left with fewer than two recorded stops, leaving its other log as it was", () => {
    const { contents } = deleteLogs(grouped(group("g", "y10", "y11"), group("h", "tea", "loose")), L("y11"));
    expect(recorded(contents)).toEqual([["h", L("tea", "loose")]]);
    expect(contents.logs.find((l) => l.id === "y10")).toEqual(trip.logs.find((l) => l.id === "y10"));
  });

  it("leaves a group none of whose stops is deleted as it was", () => {
    const groups = [group("g", "y10", "y11")];
    expect(deleteLogs(grouped(...groups), L("note", "loose")).contents.groups).toEqual(groups);
  });

  // For every lone group and every choice: the stops left are the stops before less those deleted,
  // in one group, as long as two are left.
  it("for every choice, leaves a lone group's stops less those deleted, in one group, or none when fewer than two are left", () => {
    fc.assert(
      fc.property(
        withChoice.chain(({ contents, ids }) =>
          fc.record({ contents: fc.constant(contents), ids: fc.constant(ids), recorded: contents.logs.length < 2 ? fc.constant<LogId[]>([]) : fc.subarray(contents.logs.map((l) => l.id), { minLength: 2 }) }),
        ),
        ({ contents, ids, recorded: rec }) => {
          if (rec.length < 2) return;
          const before = { ...contents, groups: [group("g", ...rec)] };
          const order = timeline(contents.logs).flatMap((d) => d.entries.map((e) => e.log.id));
          const idx = rec.map((id) => order.indexOf(id));
          const left = order.slice(Math.min(...idx), Math.max(...idx) + 1).filter((id) => !ids.includes(id));
          const after = deleteLogs(before, ids).contents;
          expect(shown(after)).toEqual(left.length >= 2 ? [["g", left]] : []);
          expect((after.groups ?? []).length).toBe(left.length >= 2 ? 1 : 0);
        },
      ),
    );
  });
});
