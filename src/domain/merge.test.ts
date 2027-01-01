import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canMerge,
  chosenCover,
  groupsWithStops,
  instantFromWallClock,
  mergeCheck,
  mergeDefaultTime,
  mergeLogs,
  mergeOffered,
  mergePlaces,
  mergeSpread,
  mergeTimes,
  placesToName,
  timeline,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type MergeCheck,
  type MergeTime,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// The rule of merging logs by hand: spec/features/timeline.md, "Merging logs" ("What can be
// merged", "The merged log"); spec/concepts.md, "Invariants" (a photo belongs to exactly one log;
// the merged log counts as one whose photos the user moved); spec/features/photo-import.md,
// "Dealing with the to-do list" (a time the user said was right stays off the to-do list). What a
// user sees of it is in tests/e2e/both-merge-logs.spec.ts.

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;

const at = (hour: number, minute = 0, day = 1) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const yu: Place = { id: "yu" as PlaceId, tripId, lat: 31.2272, lng: 121.4921, name: "Yu Garden", source: "search" };
const tea: Place = { id: "tea" as PlaceId, tripId, lat: 31.2312, lng: 121.4841, name: "Teahouse", source: "search" };
const bund: Place = { id: "bund" as PlaceId, tripId, lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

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
 * - y11, Yu Garden, 11:00, "Zigzag bridge": photos at 11:00 and 11:10, the second estimated;
 * - y12, Yu Garden, 12:00, "Lunch nearby": a photo;
 * - tea, Teahouse, 13:00: a photo;
 * - y14, Yu Garden, 14:00: a photo;
 * - y15, Yu Garden, 15:00 set by the user: a photo at 15:20;
 * - y2, Yu Garden, 9:00 on Day 2: a photo.
 */
const trip: TripContents = {
  trip: { id: tripId, name: "Shanghai", homeZone: plus8 },
  places: [yu, tea, bund],
  logs: [
    log("note", at(8), { placeId: bund.id, description: "Morning walk" }),
    log("find", at(8, 30), { toFind: { name: "Dumpling shop" } }),
    log("y10", at(10), { placeId: yu.id, createdAt: 10 }),
    log("y11", at(11), { placeId: yu.id, description: "Zigzag bridge", createdAt: 11 }),
    log("y12", at(12), { placeId: yu.id, description: "Lunch nearby", createdAt: 12 }),
    log("tea", at(13), { placeId: tea.id }),
    log("y14", at(14), { placeId: yu.id }),
    log("y15", at(15), { placeId: yu.id, timeSetByUser: true }),
    log("y2", at(9, 0, 2), { placeId: yu.id }),
  ],
  photos: [
    photo("f1", "find", at(8, 30), { coords: absent }),
    photo("a1", "y10", at(10)),
    photo("a2", "y10", at(10, 20)),
    photo("b1", "y11", at(11)),
    photo("b2", "y11", at(11, 10), { coords: absent, estimated: "neighbours" }),
    photo("c1", "y12", at(12)),
    photo("t1", "tea", at(13), { coords: present(tea) }),
    photo("d1", "y14", at(14)),
    photo("e1", "y15", at(15, 20)),
    photo("g1", "y2", at(9, 0, 2)),
  ],
};

/** `trip` with some logs changed; a field given as undefined is removed. */
function withLogs(changes: Record<string, { [K in keyof Log]?: Log[K] | undefined }>, base: TripContents = trip): TripContents {
  return {
    ...base,
    logs: base.logs.map((l) => {
      if (!(l.id in changes)) return l;
      const change = changes[l.id] ?? {};
      const next: Record<string, unknown> = { ...l, ...change };
      for (const [k, v] of Object.entries(change)) if (v === undefined) Reflect.deleteProperty(next, k);
      return next as unknown as Log;
    }),
  };
}

const logIn = (c: TripContents, id: string): Log | undefined => c.logs.find((l) => l.id === id);
const photosOf = (c: TripContents, logId: string) => c.photos.filter((p) => p.logId === logId).map((p) => p.id).sort();

/**
 * Logs without a place among logs at places (spec/features/timeline.md, "Merging logs", the
 * Shanghai restaurant case: a log of photos with no place just after a place's log). Same day:
 * - note, The Bund, 8:00, written by hand: no photos; find, a place to find, 8:30: a photo;
 * - hand, no place, 9:40 set by the user, "Breakfast": a note written by hand later given a photo
 *   at 9:50;
 * - y10, Yu Garden, 10:00: photos at 10:00 and 10:20;
 * - y11, Yu Garden, 11:00: photos at 11:00 and 11:10, the second estimated;
 * - lostA, no place, 11:30, on the to-do list for no place and a time from the file: photos at
 *   11:30 (its time from the file) and 11:35;
 * - lostB, no place, 11:45, on the to-do list for no place and a reason this app cannot name: a photo;
 * - tea, Teahouse, 13:00: a photo;
 * - lostC, no place, 13:30, on the to-do list for no place: a photo;
 * - y14, Yu Garden, 14:00: a photo.
 */
const lostTrip: TripContents = {
  trip: { id: tripId, name: "Shanghai, places lost", homeZone: plus8 },
  places: [yu, tea, bund],
  logs: [
    log("note", at(8), { placeId: bund.id, description: "Morning walk" }),
    log("find", at(8, 30), { toFind: { name: "Dumpling shop" } }),
    log("hand", at(9, 40), { timeSetByUser: true, description: "Breakfast", createdAt: 5 }),
    log("y10", at(10), { placeId: yu.id, createdAt: 10 }),
    log("y11", at(11), { placeId: yu.id, createdAt: 11 }),
    log("lostA", at(11, 30), { todo: ["no-place", "time-from-file"], createdAt: 20 }),
    log("lostB", at(11, 45), { todo: ["no-place", "other"], createdAt: 21 }),
    log("tea", at(13), { placeId: tea.id }),
    log("lostC", at(13, 30), { todo: ["no-place"], createdAt: 22 }),
    log("y14", at(14), { placeId: yu.id }),
  ],
  photos: [
    photo("f1", "find", at(8, 30), { coords: absent }),
    photo("h1", "hand", at(9, 50), { coords: absent }),
    photo("a1", "y10", at(10)),
    photo("a2", "y10", at(10, 20)),
    photo("b1", "y11", at(11)),
    photo("b2", "y11", at(11, 10), { coords: absent, estimated: "neighbours" }),
    photo("la1", "lostA", at(11, 30), { coords: absent, timeSource: "file" }),
    photo("la2", "lostA", at(11, 35), { coords: absent }),
    photo("lb1", "lostB", at(11, 45), { coords: absent }),
    photo("t1", "tea", at(13), { coords: present(tea) }),
    photo("lc1", "lostC", at(13, 30), { coords: absent }),
    photo("d1", "y14", at(14)),
  ],
};

describe("which logs can be merged", () => {
  it("a log with a place and a photo can be merged", () => {
    expect(canMerge(trip, "y10" as LogId)).toBe(true);
    expect(canMerge(trip, "tea" as LogId)).toBe(true);
    expect(canMerge(trip, "y15" as LogId)).toBe(true);
  });

  it("a log written by hand, with a place and no photos, cannot", () => {
    expect(canMerge(trip, "note" as LogId)).toBe(false);
  });

  it("a log with a place to find, and photos, cannot", () => {
    expect(canMerge(trip, "find" as LogId)).toBe(false);
  });

  // "A log can be merged when it has at least one photo and does not have a place to find: one
  // with a place, or one without a place, such as a log the to-do list holds for photos with no place."
  it("a log with photos but no place can, as one the to-do list holds for no place", () => {
    const noPlace = withLogs({ y14: { placeId: undefined, todo: ["no-place"] } });
    expect(canMerge(noPlace, "y14" as LogId)).toBe(true);
    expect(canMerge(lostTrip, "lostA" as LogId)).toBe(true);
    expect(canMerge(lostTrip, "lostC" as LogId)).toBe(true);
  });

  it("a log with a place to find and photos still cannot, nor one written by hand without photos", () => {
    expect(canMerge(lostTrip, "find" as LogId)).toBe(false);
    expect(canMerge(lostTrip, "note" as LogId)).toBe(false);
    const placeless = withLogs({ note: { placeId: undefined } });
    expect(canMerge(placeless, "note" as LogId)).toBe(false);
  });

  // A note written by hand, without a place, that photos were later added to ("Editing a log",
  // "Adding photos"): it has photos and no place to find.
  it("a note written by hand without a place that was later given photos can", () => {
    expect(canMerge(lostTrip, "hand" as LogId)).toBe(true);
  });
});

describe("whether the chosen logs can be merged", () => {
  it("is fine for two or more logs at one place, one after another", () => {
    expect(mergeCheck(trip, L("y10", "y11"))).toEqual({ kind: "ok" });
    expect(mergeCheck(trip, L("y10", "y11", "y12"))).toEqual({ kind: "ok" });
  });

  it("needs two or more logs", () => {
    expect(mergeCheck(trip, L())).toEqual({ kind: "too-few" });
    expect(mergeCheck(trip, L("y10"))).toEqual({ kind: "too-few" });
  });

  // "Their places may differ": the Bund case, consecutive logs at different places.
  it("is fine for logs at different places, one after another", () => {
    expect(mergeCheck(trip, L("y12", "tea"))).toEqual({ kind: "ok" });
    expect(mergeCheck(trip, L("y12", "tea", "y14"))).toEqual({ kind: "ok" });
  });

  it("names a log between logs at different places", () => {
    expect(mergeCheck(trip, L("y10", "tea"))).toEqual({ kind: "between", logs: L("y11", "y12") });
  });

  it("names a log at another place between them", () => {
    expect(mergeCheck(trip, L("y12", "y14"))).toEqual({ kind: "between", logs: L("tea") });
  });

  it("names every log in the way, in timeline order, whatever order they were chosen in", () => {
    expect(mergeCheck(trip, L("y14", "y10"))).toEqual({ kind: "between", logs: L("y11", "y12", "tea") });
  });

  // "A log between them blocks whatever its place, until it is chosen."
  it("is blocked by a log at the same place between them until it is chosen", () => {
    expect(mergeCheck(trip, L("y10", "y12"))).toEqual({ kind: "between", logs: L("y11") });
    expect(mergeCheck(trip, L("y10", "y11", "y12"))).toEqual({ kind: "ok" });
  });

  it("is blocked by a log written by hand or a place to find between them, though neither can be chosen", () => {
    const moved = withLogs({ note: { time: at(10, 30) }, find: { time: at(11, 30) } });
    expect(mergeCheck(moved, L("y10", "y11", "y12"))).toEqual({ kind: "between", logs: L("note", "find") });
  });

  it("allows logs on different days", () => {
    expect(mergeCheck(trip, L("y15", "y2"))).toEqual({ kind: "ok" });
  });

  it("names logs in the way across days", () => {
    expect(mergeCheck(trip, L("y12", "y2"))).toEqual({ kind: "between", logs: L("tea", "y14", "y15") });
  });

  // The timeline orders logs at the same instant by when they were made (spec/concepts.md, "Time").
  it("follows the timeline's order for logs at the same time", () => {
    const sameTime = withLogs({
      y10: { time: at(10), createdAt: 1 },
      tea: { time: at(10), createdAt: 2 },
      y11: { time: at(10), createdAt: 3 },
    });
    expect(mergeCheck(sameTime, L("y10", "y11"))).toEqual({ kind: "between", logs: L("tea") });
    expect(mergeCheck(sameTime, L("y11", "y12"))).toEqual({ kind: "ok" });
  });

  // "Choosing": every log gets a checkbox, so a log that cannot be merged can be chosen; the check
  // says so instead of refusing it ("What can be merged", a chosen log that cannot be merged).
  it("names a chosen log written by hand as one that cannot be merged", () => {
    expect(mergeCheck(trip, L("y10", "note"))).toEqual({ kind: "cannot", logs: L("note") });
  });

  it("names a chosen log with a place to find as one that cannot be merged", () => {
    expect(mergeCheck(trip, L("find", "y10"))).toEqual({ kind: "cannot", logs: L("find") });
  });

  it("names every chosen log that cannot be merged, in timeline order, whatever order they were chosen in", () => {
    expect(mergeCheck(trip, L("y10", "find", "note"))).toEqual({ kind: "cannot", logs: L("note", "find") });
  });

  // "the first of these that applies": fewer than two, then a log that cannot be merged, then one between.
  it("asks for two or more before naming a log that cannot be merged", () => {
    expect(mergeCheck(trip, L("note"))).toEqual({ kind: "too-few" });
    expect(mergeCheck(trip, L("find"))).toEqual({ kind: "too-few" });
  });

  it("names a log that cannot be merged before a log between them", () => {
    expect(mergeCheck(trip, L("note", "y12"))).toEqual({ kind: "cannot", logs: L("note") });
    expect(mergeCheck(trip, L("y10", "y14", "find"))).toEqual({ kind: "cannot", logs: L("find") });
  });

  it("names a chosen log that cannot be merged across days", () => {
    expect(mergeCheck(trip, L("note", "y2"))).toEqual({ kind: "cannot", logs: L("note") });
  });

  it("throws for a log that is not in the trip", () => {
    expect(() => mergeCheck(trip, L("y10", "nowhere"))).toThrow();
  });

  // ---- Logs without a place: "no chosen log has a place: 'Choose at least one log with a
  // place'", the last of the reasons, after "fewer than two" and "another log between them".

  it("is fine for a log without a place right after a log at a place", () => {
    expect(mergeCheck(lostTrip, L("y11", "lostA"))).toEqual({ kind: "ok" });
    expect(mergeCheck(lostTrip, L("tea", "lostC"))).toEqual({ kind: "ok" });
  });

  it("is fine for a log without a place right before a log at a place", () => {
    expect(mergeCheck(lostTrip, L("lostC", "y14"))).toEqual({ kind: "ok" });
    expect(mergeCheck(lostTrip, L("lostB", "tea"))).toEqual({ kind: "ok" });
  });

  it("is fine for several logs without a place with one at a place among them", () => {
    expect(mergeCheck(lostTrip, L("lostA", "lostB", "tea"))).toEqual({ kind: "ok" });
    expect(mergeCheck(lostTrip, L("y11", "lostA", "lostB"))).toEqual({ kind: "ok" });
  });

  it("is fine for a log without a place between two logs at places, all chosen", () => {
    expect(mergeCheck(lostTrip, L("tea", "lostC", "y14"))).toEqual({ kind: "ok" });
  });

  it("asks for two or more when only a log without a place is chosen", () => {
    expect(mergeCheck(lostTrip, L("lostA"))).toEqual({ kind: "too-few" });
  });

  it("says no chosen log has a place when only logs without a place are chosen", () => {
    expect(mergeCheck(lostTrip, L("lostA", "lostB"))).toEqual({ kind: "no-place" });
    expect(mergeCheck(lostTrip, L("lostB", "lostA"))).toEqual({ kind: "no-place" });
  });

  // "another log between them" comes before "no chosen log has a place".
  it("names a log at a place between two logs without a place, before saying none has a place", () => {
    expect(mergeCheck(lostTrip, L("lostB", "lostC"))).toEqual({ kind: "between", logs: L("tea") });
    expect(mergeCheck(lostTrip, L("lostA", "lostC"))).toEqual({ kind: "between", logs: L("lostB", "tea") });
  });

  it("names a log without a place between two logs at places until it is chosen", () => {
    expect(mergeCheck(lostTrip, L("tea", "y14"))).toEqual({ kind: "between", logs: L("lostC") });
    expect(mergeCheck(lostTrip, L("y11", "lostB"))).toEqual({ kind: "between", logs: L("lostA") });
  });

  it("is fine for a note written by hand later given photos and the log at a place after it", () => {
    expect(mergeCheck(lostTrip, L("hand", "y10"))).toEqual({ kind: "ok" });
  });

  it("still names a log written by hand without photos, or a place to find, among logs without a place as one that cannot be merged", () => {
    expect(mergeCheck(lostTrip, L("find", "hand")).kind).toBe("cannot");
    expect(mergeCheck(lostTrip, L("note", "find", "hand")).kind).toBe("cannot");
  });
});

// "Either is offered only while the trip has two or more logs that can be merged, at least one of
// them with a place."
describe("whether merging is offered", () => {
  const only = (base: TripContents, ids: string[]): TripContents => ({
    ...base,
    logs: base.logs.filter((l) => ids.includes(l.id)),
    photos: base.photos.filter((p) => ids.includes(p.logId)),
  });

  it("is offered for a trip with logs at places that can be merged", () => {
    expect(mergeOffered(trip)).toBe(true);
    expect(mergeOffered(lostTrip)).toBe(true);
  });

  it("is offered for one log at a place and one without, even with others between them", () => {
    expect(mergeOffered(only(lostTrip, ["tea", "lostC"]))).toBe(true);
    expect(mergeOffered(only(lostTrip, ["y10", "find", "lostC"]))).toBe(true);
  });

  it("is offered for a note later given photos and a log at a place", () => {
    expect(mergeOffered(only(lostTrip, ["hand", "y14"]))).toBe(true);
  });

  it("is not offered with only one log that can be merged", () => {
    expect(mergeOffered(only(lostTrip, ["note", "find", "y10"]))).toBe(false);
    expect(mergeOffered(only(lostTrip, ["note", "find", "lostA"]))).toBe(false);
  });

  it("is not offered when no log that can be merged has a place", () => {
    expect(mergeOffered(only(lostTrip, ["lostA", "lostB"]))).toBe(false);
    expect(mergeOffered(only(lostTrip, ["note", "find", "hand", "lostA", "lostB", "lostC"]))).toBe(false);
  });

  // The note at The Bund has a place but no photos, so it is not one of the logs that can be merged.
  it("is not offered when the only log with a place cannot be merged", () => {
    expect(mergeOffered(only(lostTrip, ["note", "lostA", "lostB"]))).toBe(false);
  });

  it("is not offered for a trip with no logs", () => {
    expect(mergeOffered(only(lostTrip, []))).toBe(false);
  });
});

describe("the merged log", () => {
  const merged = mergeLogs(trip, L("y12", "y10", "y11"));

  // "It is the earliest chosen log, kept, and the other chosen logs are gone."
  it("is the earliest chosen log, keeping its id and when it was made, and the others are gone", () => {
    expect(merged.log.id).toBe("y10");
    expect(merged.log.createdAt).toBe(10);
    expect(logIn(merged.contents, "y11")).toBeUndefined();
    expect(logIn(merged.contents, "y12")).toBeUndefined();
    expect(logIn(merged.contents, "y10")).toEqual(merged.log);
    expect(merged.contents.logs).toHaveLength(trip.logs.length - 2);
  });

  it("holds every photo of the chosen logs, at the place", () => {
    expect(photosOf(merged.contents, "y10")).toEqual(["a1", "a2", "b1", "b2", "c1"]);
    expect(merged.log.placeId).toBe(yu.id);
  });

  // At one place: "Each photo keeps its own time and coordinates" and "marks follow the photos".
  it("leaves each photo as it was apart from its log, the estimated mark included, when the logs were at one place", () => {
    for (const before of trip.photos) {
      const after = merged.contents.photos.find((p: Photo) => p.id === before.id);
      expect(after).toEqual(["y11", "y12"].includes(before.logId) ? { ...before, logId: "y10" } : before);
    }
    expect(merged.contents.photos.find((p: Photo) => p.id === "b2")?.estimated).toBe("neighbours");
  });

  it("changes no other log, place or the trip", () => {
    for (const other of trip.logs.filter((l) => !["y10", "y11", "y12"].includes(l.id))) expect(logIn(merged.contents, other.id)).toEqual(other);
    expect(merged.contents.places).toEqual(trip.places);
    expect(merged.contents.trip).toEqual(trip.trip);
  });

  it("leaves the trip it was given as it was", () => {
    const copy = structuredClone(trip);
    mergeLogs(trip, L("y10", "y11"));
    expect(trip).toEqual(copy);
  });

  it("takes its time from its earliest photo, the earliest chosen log's", () => {
    expect(merged.log.time).toEqual(at(10));
    expect(merged.log.timeSetByUser).toBeUndefined();
  });

  it("keeps a time a later chosen log's user set, as the user's", () => {
    const { log: made } = mergeLogs(trip, L("y14", "y15"));
    expect(made.id).toBe("y14");
    expect(made.time).toEqual(at(15));
    expect(made.timeSetByUser).toBe(true);
  });

  it("keeps the earliest of several times the user set", () => {
    const twoSet = withLogs({ y11: { time: at(11, 30), timeSetByUser: true }, y12: { time: at(10, 45), timeSetByUser: true } });
    const { log: made } = mergeLogs(twoSet, L("y11", "y12"));
    // y12 now comes first in the timeline (10:45), so it is the log kept.
    expect(made.id).toBe("y12");
    expect(made.time).toEqual(at(10, 45));
    expect(made.timeSetByUser).toBe(true);
  });

  it("merges logs on different days into the earlier, at its time", () => {
    const { contents, log: made } = mergeLogs(trip, L("y2", "y15"));
    expect(made.id).toBe("y15");
    expect(made.time).toEqual(at(15));
    expect(photosOf(contents, "y15")).toEqual(["e1", "g1"]);
    expect(logIn(contents, "y2")).toBeUndefined();
  });

  it("joins the descriptions that are not empty, in time order, with a blank line", () => {
    expect(merged.log.description).toBe("Zigzag bridge\n\nLunch nearby");
    const withEmpty = withLogs({ y10: { description: "" }, y12: { description: "Lunch nearby" } });
    expect(mergeLogs(withEmpty, L("y10", "y11", "y12")).log.description).toBe("Zigzag bridge\n\nLunch nearby");
  });

  it("keeps the only description there is", () => {
    expect(mergeLogs(trip, L("y11", "y10")).log.description).toBe("Zigzag bridge");
  });

  it("has no description when no chosen log had one", () => {
    expect(mergeLogs(trip, L("y14", "y15")).log.description ?? "").toBe("");
  });

  // "Its title is the first title of its own among the chosen logs, in time order, or none."
  describe("its title", () => {
    it("is the earliest chosen log's own title when it has one", () => {
      const titled = withLogs({ y10: { title: "Morning in the garden" }, y12: { title: "Lunch" } });
      expect(mergeLogs(titled, L("y12", "y11", "y10")).log.title).toBe("Morning in the garden");
    });

    it("is the first title among the chosen logs in time order, taken from a later log", () => {
      const titled = withLogs({ y11: { title: "On the bridge" }, y12: { title: "Lunch" } });
      const { contents, log: made } = mergeLogs(titled, L("y12", "y10", "y11"));
      expect(made.id).toBe("y10");
      expect(made.title).toBe("On the bridge");
      expect(logIn(contents, "y10")?.title).toBe("On the bridge");
    });

    it("is none when no chosen log has a title of its own", () => {
      expect(merged.log).not.toHaveProperty("title");
    });
  });

  // concepts.md, "Invariants": "the merged log counts as one whose photos the user moved".
  it("counts as a log whose photos the user moved", () => {
    expect(merged.log.photosSetByUser).toBe(true);
  });

  it("counts as one whose place the user set when any chosen log at one place was", () => {
    expect(merged.log.placeSetByUser).toBeUndefined();
    const set = withLogs({ y12: { placeSetByUser: true } });
    expect(mergeLogs(set, L("y10", "y11", "y12")).log.placeSetByUser).toBe(true);
  });

  describe("its 'time may be wrong' reason", () => {
    it("is the earliest chosen log's when it had one", () => {
      const doubted = withLogs({ y10: { todo: ["time-from-file"] } });
      expect(mergeLogs(doubted, L("y10", "y11")).log.todo).toEqual(["time-from-file"]);
    });

    // "a time the user said was right stays off the to-do list".
    it("is not taken from a later chosen log, so a time the user said was right stays off the list", () => {
      const laterDoubted = withLogs({ y11: { todo: ["time-from-file"] } });
      expect(mergeLogs(laterDoubted, L("y10", "y11")).log.todo ?? []).not.toContain("time-from-file");
    });

    it("is gone when the merged log keeps a time the user set", () => {
      const doubted = withLogs({ y14: { todo: ["time-from-file"] } });
      expect(mergeLogs(doubted, L("y14", "y15")).log.todo ?? []).not.toContain("time-from-file");
    });

    it("leaves any other reason a chosen log had", () => {
      const other = withLogs({ y10: { todo: ["time-from-file"] }, y11: { todo: ["other"] } });
      expect([...(mergeLogs(other, L("y10", "y11")).log.todo ?? [])].sort()).toEqual(["other", "time-from-file"]);
      const laterOther = withLogs({ y11: { todo: ["other"] } });
      expect(mergeLogs(laterOther, L("y10", "y11")).log.todo).toEqual(["other"]);
    });

    it("leaves no to-do mark when no chosen log had one", () => {
      expect(merged.log.todo ?? []).toEqual([]);
    });
  });

  it("is refused unless the chosen logs can be merged", () => {
    expect(() => mergeLogs(trip, L("y10"))).toThrow();
    expect(() => mergeLogs(trip, L("y12", "y14"))).toThrow();
    expect(() => mergeLogs(trip, L("y10", "note"))).toThrow();
  });

  // "no chosen log has a place": the merged log needs one to be at.
  it("is refused when no chosen log has a place, whatever place is given", () => {
    expect(() => mergeLogs(lostTrip, L("lostA", "lostB"))).toThrow();
    expect(() => mergeLogs(lostTrip, L("lostA", "lostB"), yu.id)).toThrow();
    expect(() => mergeLogs(lostTrip, L("lostB", "lostC"))).toThrow();
  });
});

// "The merged log" when a chosen log had no place: it joins the place kept.
describe("the merged log with a log without a place", () => {
  // y11 at Yu Garden, then lostA without a place: the restaurant case.
  const merged = () => mergeLogs(lostTrip, L("lostA", "y11"));

  it("is the earliest chosen log at its place, holding every photo, and the log without a place is gone", () => {
    const { contents, log: made } = merged();
    expect(made.id).toBe("y11");
    expect(made.placeId).toBe(yu.id);
    expect(made).not.toHaveProperty("toFind");
    expect(photosOf(contents, "y11")).toEqual(["b1", "b2", "la1", "la2"]);
    expect(logIn(contents, "lostA")).toBeUndefined();
    expect(contents.logs).toHaveLength(lostTrip.logs.length - 1);
  });

  // "A photo whose log had no place joins the place kept without an estimated mark"; "A photo
  // keeps its estimated mark when its log was already at the place kept".
  it("gives the photos of the log without a place no estimated mark, and leaves the marks of photos already at the place", () => {
    const { contents } = merged();
    expect(photoIn(contents, "la1")?.estimated).toBeUndefined();
    expect(photoIn(contents, "la2")?.estimated).toBeUndefined();
    expect(photoIn(contents, "b2")?.estimated).toBe("neighbours");
  });

  it("leaves each photo's time and coordinates as they were", () => {
    const { contents } = merged();
    for (const before of lostTrip.photos) {
      const after = photoIn(contents, before.id);
      expect(after?.time).toEqual(before.time);
      expect(after?.coords).toEqual(before.coords);
      expect(after?.timeSource).toBe(before.timeSource);
    }
  });

  // "except 'no place': it has a place, so a log without one that was on the to-do list for it
  // leaves the list"; a later log's "time may be wrong" is not taken.
  it("drops the 'no place' reason, and takes no 'time may be wrong' from the later log", () => {
    expect(merged().log.todo ?? []).toEqual([]);
  });

  // "any chosen log had no place (the user said where its photos were ...)".
  it("counts as one whose place the user set, though the logs with a place were at one place", () => {
    expect(merged().log.placeSetByUser).toBe(true);
    expect(merged().log.photosSetByUser).toBe(true);
  });

  it("changes no place, no other log and not the trip", () => {
    const { contents } = merged();
    expect(contents.places).toEqual(lostTrip.places);
    expect(contents.trip).toEqual(lostTrip.trip);
    for (const other of lostTrip.logs.filter((l) => !["y11", "lostA"].includes(l.id))) expect(logIn(contents, other.id)).toEqual(other);
  });

  // "It is the earliest chosen log, kept": the log without a place, when it comes first, is the one
  // kept, and is given the place.
  it("keeps the log without a place when it is the earliest, giving it the place", () => {
    const { contents, log: made } = mergeLogs(lostTrip, L("lostC", "y14"));
    expect(made.id).toBe("lostC");
    expect(made.createdAt).toBe(22);
    expect(made.placeId).toBe(yu.id);
    expect(made.time).toEqual(at(13, 30));
    expect(made.timeSetByUser).toBeUndefined();
    expect(made.todo ?? []).toEqual([]);
    expect(made.placeSetByUser).toBe(true);
    expect(photosOf(contents, "lostC")).toEqual(["d1", "lc1"]);
    expect(logIn(contents, "y14")).toBeUndefined();
  });

  // "Its 'time may be wrong' reason is the earliest chosen log's"; "It keeps any other reason a
  // chosen log had, except 'no place'".
  it("keeps the earliest log's 'time may be wrong' and any other reason, but not 'no place'", () => {
    const { log: made } = mergeLogs(lostTrip, L("lostA", "lostB", "tea"));
    expect(made.id).toBe("lostA");
    expect(made.placeId).toBe(tea.id);
    expect(made.time).toEqual(at(11, 30));
    expect([...(made.todo ?? [])].sort()).toEqual(["other", "time-from-file"]);
  });

  // A note written by hand later given photos keeps its time as the user's ("When any chosen log
  // has a time the user set, the earliest of those is kept instead and is the user's").
  it("keeps the time of a note written by hand, without a place, as the user's when it is the earliest", () => {
    const { contents, log: made } = mergeLogs(lostTrip, L("hand", "y10"));
    expect(made.id).toBe("hand");
    expect(made.time).toEqual(at(9, 40));
    expect(made.timeSetByUser).toBe(true);
    expect(made.placeId).toBe(yu.id);
    expect(made.placeSetByUser).toBe(true);
    expect(made.description).toBe("Breakfast");
    expect(photosOf(contents, "hand")).toEqual(["a1", "a2", "h1"]);
  });

  // "offering only the places of chosen logs that have one ... with how many of the chosen logs'
  // photos are there".
  it("offers only the places of chosen logs that have one, counting only their photos", () => {
    expect(mergePlaces(lostTrip, L("y11", "lostA"))).toEqual([{ place: yu, photos: 2 }]);
    expect(mergePlaces(lostTrip, L("lostB", "tea", "lostC", "y14"))).toEqual([
      { place: tea, photos: 1 },
      { place: yu, photos: 1 },
    ]);
  });

  it("measures only the places of chosen logs that have one", () => {
    expect(mergeSpread(lostTrip, L("y11", "lostA"))).toBe(0);
    expectNear(mergeSpread(lostTrip, L("tea", "lostC", "y14")), metresBetween(tea, yu));
  });

  it("joins the place chosen among several, with logs without a place, removing a place it empties", () => {
    const { contents, log: made } = mergeLogs(lostTrip, L("lostB", "tea", "lostC", "y14"), yu.id);
    expect(made.id).toBe("lostB");
    expect(made.placeId).toBe(yu.id);
    expect(made.todo).toEqual(["other"]);
    expect(photosOf(contents, "lostB")).toEqual(["d1", "lb1", "lc1", "t1"]);
    expect(contents.places.some((p) => p.id === tea.id)).toBe(false);
    for (const l of contents.logs) if (l.placeId !== undefined) expect(contents.places.some((p) => p.id === l.placeId)).toBe(true);
  });

  it("throws for a place to keep that no chosen log is at", () => {
    expect(() => mergeLogs(lostTrip, L("y11", "lostA"), tea.id)).toThrow();
  });

  // Merged into a log at a place with no name, it is on the to-do list under "Name places",
  // worked out from the place, rather than "No place" (spec/features/photo-import.md, "No place":
  // "A picked point is a new place with no name, so its row moves to 'Name places'"; "Name places").
  it("at a place with no name, leaves 'No place' and counts for naming that place", () => {
    const lost = log("lost", at(9, 40), { todo: ["no-place"], createdAt: 9 });
    const withLost: TripContents = { ...bundTrip, logs: [...bundTrip.logs, lost], photos: [...bundTrip.photos, photo("x1", "lost", at(9, 40), { coords: absent })] };
    const { contents, log: made } = mergeLogs(withLost, L("s", "lost"));
    expect(made.placeId).toBe(bundS.id);
    expect(made.todo ?? []).not.toContain("no-place");
    expect(contents.logs.filter((l) => (l.todo ?? []).includes("no-place"))).toEqual([]);
    expect(placesToName(contents).map((p) => p.id)).toContain(bundS.id);
    expect(made.title).toBeUndefined();
    expect(photosOf(contents, made.id)).toContain("x1");
  });
});

// ---- Properties: every order and choice of logs.

/**
 * A trip of logs at three places, or without a place (on the to-do list for it, its photos without
 * coordinates), each with one to three photos, an hour or so apart.
 */
const arbitraryTrip = fc
  .array(fc.record({ place: fc.option(fc.constantFrom(yu, tea, bund), { nil: undefined, freq: 3 }), photos: fc.integer({ min: 1, max: 3 }), described: fc.boolean(), setTime: fc.boolean(), titled: fc.boolean() }), { minLength: 2, maxLength: 8 })
  .map((specs): TripContents => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      const where: Partial<Log> = s.place ? { placeId: s.place.id } : { todo: ["no-place"] };
      logs.push(log(id, at(8 + i), { ...where, createdAt: i, ...(s.described ? { description: `Note ${String(i)}` } : {}), ...(s.setTime ? { timeSetByUser: true } : {}), ...(s.titled ? { title: `Title ${String(i)}` } : {}) }));
      for (let k = 0; k < s.photos; k++) photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10), { coords: s.place ? present(s.place) : absent }));
    });
    return { trip: { id: tripId, name: "Generated", homeZone: plus8 }, places: [yu, tea, bund], logs, photos };
  });

const withChoice = arbitraryTrip.chain((contents) =>
  fc.record({
    contents: fc.constant(contents),
    ids: fc.subarray(contents.logs.map((l) => l.id)),
    shuffle: fc.array(fc.nat(), { minLength: contents.logs.length, maxLength: contents.logs.length }),
  }),
);
const reorder = (ids: LogId[], keys: number[]) => ids.map((id, i) => ({ id, k: keys[i] ?? 0 })).sort((a, b) => a.k - b.k).map((x) => x.id);

/**
 * `arbitraryTrip` with some logs made ones that cannot be merged: written by hand (no photos), with
 * a place to find, or with no place.
 */
const withUnmergeable = arbitraryTrip
  .chain((contents) =>
    fc.record({
      contents: fc.constant(contents),
      kinds: fc.array(fc.constantFrom("keep", "hand", "find", "loose"), { minLength: contents.logs.length, maxLength: contents.logs.length }),
    }),
  )
  .map(({ contents, kinds }): TripContents => {
    const kindOf = (id: LogId) => kinds[contents.logs.findIndex((l) => l.id === id)] ?? "keep";
    return {
      ...contents,
      logs: contents.logs.map((l): Log => {
        const rest: Log = { ...l };
        delete rest.placeId;
        const kind = kindOf(l.id);
        if (kind === "find") return { ...rest, toFind: { name: "Shop" } };
        if (kind === "loose") return { ...rest, todo: ["no-place"] };
        return l;
      }),
      photos: contents.photos.filter((p) => kindOf(p.logId) !== "hand"),
    };
  })
  .chain((contents) =>
    fc.record({
      contents: fc.constant(contents),
      ids: fc.subarray(contents.logs.map((l) => l.id)),
      shuffle: fc.array(fc.nat(), { minLength: contents.logs.length, maxLength: contents.logs.length }),
    }),
  );

/** The rule, read straight from the spec, against the timeline's order. */
function expectedCheck(contents: TripContents, ids: LogId[]): MergeCheck {
  if (ids.length < 2) return { kind: "too-few" };
  const order = timeline(contents.logs).flatMap((d) => d.entries.map((e) => e.log.id));
  const positions = ids.map((id) => order.indexOf(id));
  const between = order.slice(Math.min(...positions), Math.max(...positions) + 1).filter((id) => !ids.includes(id));
  if (between.length > 0) return { kind: "between", logs: between };
  const placed = contents.logs.some((l) => ids.includes(l.id) && l.placeId !== undefined);
  return placed ? { kind: "ok" } : { kind: "no-place" };
}

describe("for every choice of logs", () => {
  it("says whether they can be merged as the rule says, in whatever order they are given", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids, shuffle }) => {
        expect(mergeCheck(contents, ids)).toEqual(expectedCheck(contents, ids));
        expect(mergeCheck(contents, reorder(ids, shuffle))).toEqual(mergeCheck(contents, ids));
      }),
    );
  });

  // "What can be merged": too few, then a chosen log that cannot be merged, then a log between.
  it("names the chosen logs that cannot be merged, in timeline order, after too few and before a log between", () => {
    fc.assert(
      fc.property(withUnmergeable, ({ contents, ids, shuffle }) => {
        const order = timeline(contents.logs).flatMap((d) => d.entries.map((e) => e.log.id));
        const cannot = order.filter((id) => ids.includes(id) && !canMerge(contents, id));
        const expected: MergeCheck = ids.length >= 2 && cannot.length > 0 ? { kind: "cannot", logs: cannot } : expectedCheck(contents, ids);
        expect(mergeCheck(contents, ids)).toEqual(expected);
        expect(mergeCheck(contents, reorder(ids, shuffle))).toEqual(expected);
        if (expected.kind !== "ok") expect(() => mergeLogs(contents, ids)).toThrow();
      }),
    );
  });

  it("merges the same way whatever order the logs are given in", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids, shuffle }) => {
        if (mergeCheck(contents, ids).kind !== "ok") return;
        expect(mergeLogs(contents, reorder(ids, shuffle))).toEqual(mergeLogs(contents, ids));
      }),
    );
  });

  // principles.md: no photo is dropped; concepts.md, "Invariants": a photo belongs to exactly one log.
  it("keeps every photo, each in a log of the trip, and leaves one log where there were several", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        if (mergeCheck(contents, ids).kind !== "ok") {
          expect(() => mergeLogs(contents, ids)).toThrow();
          return;
        }
        const { contents: after, log: made } = mergeLogs(contents, ids);
        expect(after.logs).toHaveLength(contents.logs.length - ids.length + 1);
        expect(after.photos.map((p: Photo) => p.id).sort()).toEqual(contents.photos.map((p) => p.id).sort());
        for (const p of after.photos) expect(after.logs.some((l: Log) => l.id === p.logId)).toBe(true);
        const chosenPhotos = contents.photos.filter((p) => ids.includes(p.logId)).map((p) => p.id).sort();
        expect(photosOf(after, made.id)).toEqual(chosenPhotos);
        expect(ids).toContain(made.id);
        for (const id of ids.filter((x) => x !== made.id)) expect(logIn(after, id)).toBeUndefined();
      }),
    );
  });

  it("gives the merged log the first own title among the chosen logs in time order, or none", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        if (mergeCheck(contents, ids).kind !== "ok") return;
        const order = timeline(contents.logs).flatMap((d) => d.entries.map((e) => e.log));
        const first = order.find((l) => ids.includes(l.id) && l.title !== undefined);
        const { log: made } = mergeLogs(contents, ids);
        expect(made.title).toBe(first?.title);
      }),
    );
  });

  it("gives the merged log the earliest time the user set, else the earliest chosen log's time", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        if (mergeCheck(contents, ids).kind !== "ok") return;
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        const userSet = chosen.filter((l) => l.timeSetByUser === true).map((l) => l.time.instant);
        const { log: made } = mergeLogs(contents, ids);
        const expected = userSet.length > 0 ? Math.min(...userSet) : Math.min(...chosen.map((l) => l.time.instant));
        expect(made.time.instant).toBe(expected);
        expect(made.timeSetByUser === true).toBe(userSet.length > 0);
        expect(made.photosSetByUser).toBe(true);
      }),
    );
  });

  // "One log at the place kept"; "except 'no place': it has a place"; "as one whose place the user
  // set when ... any chosen log had no place".
  it("puts the merged log at a place of a chosen log, off the list for no place, set by the user when a chosen log had none", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        if (mergeCheck(contents, ids).kind !== "ok") return;
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        const { contents: after, log: made } = mergeLogs(contents, ids);
        expect(chosen.map((l) => l.placeId)).toContain(made.placeId);
        expect(made.placeId).toBeDefined();
        expect(made.todo ?? []).not.toContain("no-place");
        if (chosen.some((l) => l.placeId === undefined)) expect(made.placeSetByUser).toBe(true);
        const placeless = new Set(chosen.filter((l) => l.placeId === undefined).map((l) => l.id));
        for (const before of contents.photos.filter((p) => placeless.has(p.logId))) expect(photoIn(after, before.id)?.estimated).toBeUndefined();
      }),
    );
  });

  it("refuses a choice of only logs without a place", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, ids }) => {
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        if (chosen.length < 2 || chosen.some((l) => l.placeId !== undefined)) return;
        expect(["between", "no-place"]).toContain(mergeCheck(contents, ids).kind);
        expect(() => mergeLogs(contents, ids)).toThrow();
      }),
    );
  });
});

// ---- Logs at different places: "Confirming" (the choice of place and its default, the distance
// between the farthest two) and "The merged log" (the place kept, estimated marks, set by the
// user, removed places); spec/features/map.md, "Editing a place" (merging is the exception that
// removes a place it leaves with no logs).

const bundN: Place = {
  id: "bund-n" as PlaceId, tripId, lat: 31.241, lng: 121.486, source: "inferred",
  candidates: [{ name: "Peace Hotel", tag: "tourism=hotel", distanceMeters: 30, providerId: "osm:W1" }],
};
const bundS: Place = { id: "bund-s" as PlaceId, tripId, lat: 31.24, lng: 121.486, source: "inferred" };
const tower: Place = { id: "tower" as PlaceId, tripId, lat: 31.2335, lng: 121.5055, name: "Shanghai Tower", source: "search" };
const fm1: Place = { id: "fm1" as PlaceId, tripId, lat: 31.2301, lng: 121.4702, name: "FamilyMart", source: "search" };
const fm2: Place = { id: "fm2" as PlaceId, tripId, lat: 31.2289, lng: 121.4755, name: "FamilyMart", source: "search" };

/**
 * By the Bund, Thursday 1 October 2026. The places are listed out of the order the logs visit them,
 * so an order that follows the list is not mistaken for the rule.
 * - n, the north Bund spot (unnamed, with candidates), 9:00: photos at 9:00 and 9:05, the second
 *   estimated;
 * - s, the south Bund spot (unnamed), 9:30: a photo, estimated;
 * - t, Shanghai Tower, 10:30: a photo, estimated;
 * - s2, the south Bund spot again, 12:00: two photos (so the south spot has more photos in the trip
 *   than the north one, but fewer of n and s's);
 * - f1, a FamilyMart, 16:00: a photo; f2, another FamilyMart, 16:30: two photos.
 */
const bundTrip: TripContents = {
  trip: { id: tripId, name: "Bund", homeZone: plus8 },
  places: [fm2, bundS, tower, fm1, bundN, yu],
  logs: [
    log("n", at(9), { placeId: bundN.id, createdAt: 1, description: "North end" }),
    log("s", at(9, 30), { placeId: bundS.id, createdAt: 2, description: "South end" }),
    log("t", at(10, 30), { placeId: tower.id, createdAt: 3 }),
    log("s2", at(12), { placeId: bundS.id, createdAt: 4 }),
    log("f1", at(16), { placeId: fm1.id, createdAt: 5 }),
    log("f2", at(16, 30), { placeId: fm2.id, createdAt: 6 }),
  ],
  photos: [
    photo("n1", "n", at(9), { coords: present(bundN) }),
    photo("n2", "n", at(9, 5), { coords: absent, estimated: "neighbours" }),
    photo("s1", "s", at(9, 30), { coords: absent, estimated: "history" }),
    photo("t1", "t", at(10, 30), { coords: absent, estimated: "neighbours" }),
    photo("s21", "s2", at(12), { coords: present(bundS) }),
    photo("s22", "s2", at(12, 10), { coords: present(bundS) }),
    photo("f11", "f1", at(16), { coords: present(fm1) }),
    photo("f21", "f2", at(16, 30), { coords: present(fm2) }),
    photo("f22", "f2", at(16, 40), { coords: present(fm2) }),
  ],
};

/** A photo without its estimated mark. */
function unmarked(p: Photo): Photo {
  const copy = { ...p };
  Reflect.deleteProperty(copy, "estimated");
  return copy;
}
const placeIds = (c: TripContents) => c.places.map((p) => p.id).sort();
const photoIn = (c: TripContents, id: string) => c.photos.find((p) => p.id === id);

/** Metres between two points on a sphere the size of the Earth, by the haversine formula. */
function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
/** Within half a percent: the radius of the Earth is not one number. */
const expectNear = (actual: number, expected: number) => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(expected * 0.005);
};

describe("the places to choose from", () => {
  it("is one place, with the chosen logs' photos, when the logs are at one place", () => {
    expect(mergePlaces(trip, L("y10", "y11"))).toEqual([{ place: yu, photos: 4 }]);
  });

  // "The choice starts on a named place over an unnamed one."
  it("puts a named place first, though it has fewer photos and the later log", () => {
    expect(mergePlaces(bundTrip, L("n", "s", "t"))).toEqual([
      { place: tower, photos: 1 },
      { place: bundN, photos: 2 },
      { place: bundS, photos: 1 },
    ]);
  });

  // "then the one with the most of those photos": the chosen logs' photos, not the place's in the trip.
  it("puts the place with the most of the chosen logs' photos first among unnamed places", () => {
    expect(mergePlaces(bundTrip, L("n", "s"))).toEqual([
      { place: bundN, photos: 2 },
      { place: bundS, photos: 1 },
    ]);
  });

  it("puts the named place with the most photos first, two places of the same name told apart", () => {
    expect(mergePlaces(bundTrip, L("f1", "f2"))).toEqual([
      { place: fm2, photos: 2 },
      { place: fm1, photos: 1 },
    ]);
  });

  // "then the one whose first chosen log is earliest".
  it("puts the place whose first chosen log is earliest first when photos are even", () => {
    const even = { ...bundTrip, photos: bundTrip.photos.filter((p) => p.id !== "n2") };
    expect(mergePlaces(even, L("n", "s")).map((x) => x.place.id)).toEqual(["bund-n", "bund-s"]);
    const evenNamed = { ...bundTrip, photos: bundTrip.photos.filter((p) => p.id !== "f22") };
    expect(mergePlaces(evenNamed, L("f2", "f1")).map((x) => x.place.id)).toEqual(["fm1", "fm2"]);
  });

  it("is the same whatever order the logs are given in", () => {
    expect(mergePlaces(bundTrip, L("t", "n", "s"))).toEqual(mergePlaces(bundTrip, L("n", "s", "t")));
  });
});

describe("how far apart the places are", () => {
  it("is nothing for one place", () => {
    expect(mergeSpread(trip, L("y10", "y11"))).toBe(0);
  });

  it("is about 110 m for the two Bund spots", () => {
    expectNear(mergeSpread(bundTrip, L("n", "s")), metresBetween(bundN, bundS));
    expect(mergeSpread(bundTrip, L("n", "s"))).toBeGreaterThan(100);
    expect(mergeSpread(bundTrip, L("n", "s"))).toBeLessThan(120);
  });

  // "how far apart the farthest two are".
  it("is the distance between the farthest two of several places", () => {
    const farthest = Math.max(metresBetween(bundN, bundS), metresBetween(bundN, tower), metresBetween(bundS, tower));
    expectNear(mergeSpread(bundTrip, L("n", "s", "t")), farthest);
    expect(mergeSpread(bundTrip, L("n", "s", "t"))).toBeGreaterThan(2000);
  });
});

describe("the merged log at different places", () => {
  // The revision's case: the earliest log at an unnamed place, a later one at a named place.
  describe("with the earliest log at an unnamed place and a later one at a named place", () => {
    // Made in each test, so the file loads before mergeLogs takes logs at different places.
    const merged = () => mergeLogs(bundTrip, L("s", "t"));

    it("keeps the named place by default", () => {
      expect(merged().log.placeId).toBe(tower.id);
    });

    it("is the earliest chosen log, kept, at its time", () => {
      expect(merged().log.id).toBe("s");
      expect(merged().log.createdAt).toBe(2);
      expect(merged().log.time).toEqual(at(9, 30));
      expect(logIn(merged().contents, "t")).toBeUndefined();
      expect(photosOf(merged().contents, "s")).toEqual(["s1", "t1"]);
    });

    // "A photo whose log was at another place loses it"; "photos already at the place kept keep it".
    it("takes the estimated mark off the photo from the other place and leaves it on the photo already at the place kept", () => {
      expect(photoIn(merged().contents, "s1")?.estimated).toBeUndefined();
      expect(photoIn(merged().contents, "t1")?.estimated).toBe("neighbours");
    });

    // "It counts as one ... whose place the user set when the chosen logs were at more than one place."
    it("counts as one whose place the user set, and whose photos the user moved", () => {
      expect(merged().log.placeSetByUser).toBe(true);
      expect(merged().log.photosSetByUser).toBe(true);
    });

    it("keeps the unnamed place, as another log is still at it", () => {
      expect(placeIds(merged().contents)).toEqual(placeIds(bundTrip));
      expect(merged().contents.places.find((p) => p.id === bundS.id)).toEqual(bundS);
    });
  });

  it("keeps the place given, over the default", () => {
    const { log: made } = mergeLogs(bundTrip, L("s", "t"), bundS.id);
    expect(made.placeId).toBe(bundS.id);
    expect(made.placeSetByUser).toBe(true);
  });

  it("keeps the first of the places to choose from when none is given", () => {
    const ids = L("n", "s", "t");
    expect(mergeLogs(bundTrip, ids).log.placeId).toBe(mergePlaces(bundTrip, ids)[0]?.place.id);
    expect(mergeLogs(bundTrip, ids)).toEqual(mergeLogs(bundTrip, ids, mergePlaces(bundTrip, ids)[0]?.place.id));
  });

  it("follows the place kept for every photo's estimated mark", () => {
    const atTower = mergeLogs(bundTrip, L("n", "s", "t"), tower.id).contents;
    expect([photoIn(atTower, "n2")?.estimated, photoIn(atTower, "s1")?.estimated, photoIn(atTower, "t1")?.estimated]).toEqual([undefined, undefined, "neighbours"]);
    const atNorth = mergeLogs(bundTrip, L("n", "s", "t"), bundN.id).contents;
    expect([photoIn(atNorth, "n2")?.estimated, photoIn(atNorth, "s1")?.estimated, photoIn(atNorth, "t1")?.estimated]).toEqual(["neighbours", undefined, undefined]);
  });

  // "Each photo keeps its own time and coordinates, even far from the place kept."
  it("leaves every photo's time and coordinates as they were, even far from the place kept", () => {
    const { contents, log: made } = mergeLogs(bundTrip, L("n", "s", "t"), bundN.id);
    for (const before of bundTrip.photos) {
      const after = photoIn(contents, before.id);
      expect(after && unmarked(after)).toEqual(unmarked(["n", "s", "t"].includes(before.logId) ? { ...before, logId: made.id } : before));
    }
  });

  // "Each other chosen place that no log is at any more is removed, with its name, its candidates
  // and its marks; a place another log is still at stays."
  it("removes another chosen place no log is at any more, and keeps one another log is still at", () => {
    const { contents } = mergeLogs(bundTrip, L("n", "s", "t"), tower.id);
    expect(placeIds(contents)).toEqual(placeIds(bundTrip).filter((id) => id !== bundN.id));
    expect(contents.places.find((p) => p.id === bundS.id)).toEqual(bundS);
  });

  it("removes a named place when an unnamed one is kept", () => {
    const { contents } = mergeLogs(bundTrip, L("s", "t"), bundS.id);
    expect(contents.places.some((p) => p.id === tower.id)).toBe(false);
  });

  // "The place kept keeps its own name, candidates and marks."
  it("leaves the place kept as it was, its candidates included", () => {
    const { contents } = mergeLogs(bundTrip, L("n", "s"), bundN.id);
    expect(contents.places.find((p) => p.id === bundN.id)).toEqual(bundN);
    expect(contents.places.find((p) => p.id === tower.id)).toEqual(tower);
  });

  // A place still owed a lookup (its "lookUp" mark) keeps the mark when kept and goes whole when removed.
  it("keeps the place kept's lookUp mark, and removes a place marked to look up whole", () => {
    const marked = { ...bundTrip, places: bundTrip.places.map((p) => (p.id === bundN.id || p.id === bundS.id ? { ...p, lookUp: true as const } : p)) };
    const kept = mergeLogs(marked, L("n", "s"), bundS.id).contents;
    expect(kept.places.find((p) => p.id === bundS.id)?.lookUp).toBe(true);
    expect(kept.places.some((p) => p.id === bundN.id)).toBe(false);
    const removed = mergeLogs(marked, L("n", "s"), bundN.id).contents;
    expect(removed.places.find((p) => p.id === bundN.id)?.lookUp).toBe(true);
  });

  it("changes no log that was not chosen, nor the trip", () => {
    const { contents } = mergeLogs(bundTrip, L("n", "s", "t"), bundN.id);
    for (const other of bundTrip.logs.filter((l) => !["n", "s", "t"].includes(l.id))) expect(logIn(contents, other.id)).toEqual(other);
    expect(contents.trip).toEqual(bundTrip.trip);
  });

  it("removes no place when the logs were at one place", () => {
    const { contents } = mergeLogs(trip, L("y14", "y15"));
    expect(contents.places).toEqual(trip.places);
  });

  it("joins the descriptions as at one place", () => {
    expect(mergeLogs(bundTrip, L("n", "s"), bundS.id).log.description).toBe("North end\n\nSouth end");
  });

  // A guard: the screens offer only the chosen places.
  it("throws for a place to keep that none of the chosen logs is at", () => {
    expect(() => mergeLogs(bundTrip, L("n", "s"), tower.id)).toThrow();
    expect(() => mergeLogs(bundTrip, L("n", "s"), "nowhere" as PlaceId)).toThrow();
  });
});

// ---- Properties: every choice of logs, and every place kept, across named and unnamed places.

const spot: Place = { id: "spot" as PlaceId, tripId, lat: 31.235, lng: 121.48, source: "inferred" };
const spot2: Place = { id: "spot2" as PlaceId, tripId, lat: 31.236, lng: 121.481, source: "inferred" };
const manyPlaces = [yu, tea, bund, spot, spot2];

/**
 * Logs at named and unnamed places, or without a place (on the to-do list for it), some photos
 * estimated (only at a place), and a choice of logs one after another.
 */
const placesChoice = fc
  .array(fc.record({ place: fc.option(fc.constantFrom(...manyPlaces), { nil: undefined, freq: 3 }), photos: fc.array(fc.boolean(), { minLength: 1, maxLength: 3 }), placeSet: fc.boolean() }), { minLength: 2, maxLength: 8 })
  .chain((specs) => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      const place = s.place;
      logs.push(log(id, at(8 + i), { ...(place ? { placeId: place.id, ...(s.placeSet ? { placeSetByUser: true as const } : {}) } : { todo: ["no-place" as const] }), createdAt: i }));
      s.photos.forEach((estimated, k) => {
        const where: Partial<Photo> = place && !estimated ? { coords: present(place) } : { coords: absent };
        photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10), { ...where, ...(place && estimated ? { estimated: "neighbours" as const } : {}) }));
      });
    });
    const contents: TripContents = { trip: { id: tripId, name: "Generated", homeZone: plus8 }, places: manyPlaces, logs, photos };
    return fc.record({
      contents: fc.constant(contents),
      // A run of logs one after another, so the choice can be merged.
      range: fc.tuple(fc.nat(logs.length - 1), fc.nat(logs.length - 1)).filter(([a, b]) => a !== b).map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const),
      pick: fc.nat(),
    });
  })
  .map(({ contents, range, pick }) => {
    const ids = contents.logs.slice(range[0], range[1] + 1).map((l) => l.id);
    const offered = mergePlaces(contents, ids);
    const placed = contents.logs.some((l) => ids.includes(l.id) && l.placeId !== undefined);
    return { contents, ids, placed, keep: offered[pick % offered.length]?.place.id };
  });

describe("for every choice of logs one after another, and every place kept", () => {
  // "no chosen log has a place: 'Choose at least one log with a place'".
  it("can merge them when at least one of them has a place, and says none has one otherwise", () => {
    fc.assert(fc.property(placesChoice, ({ contents, ids, placed }) => {
      expect(mergeCheck(contents, ids)).toEqual(placed ? { kind: "ok" } : { kind: "no-place" });
      if (!placed) expect(() => mergeLogs(contents, ids)).toThrow();
    }));
  });

  it("offers each place of the chosen logs once, with all their photos between them, named places first", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, placed }) => {
        if (!placed) return;
        const offered = mergePlaces(contents, ids);
        // A log without a place is at none: only the chosen logs that have one count.
        const atPlaces = contents.logs.filter((l) => ids.includes(l.id) && l.placeId !== undefined);
        expect(offered.map((x) => x.place.id).sort()).toEqual([...new Set(atPlaces.map((l) => l.placeId))].sort());
        expect(offered.reduce((sum, x) => sum + x.photos, 0)).toBe(contents.photos.filter((p) => atPlaces.some((l) => l.id === p.logId)).length);
        const named = offered.map((x) => x.place.name !== undefined);
        expect(named).toEqual([...named].sort((a, b) => Number(b) - Number(a)));
      }),
    );
  });

  // principles.md: no photo is dropped; concepts.md, "Invariants": every log's place is in the trip.
  it("keeps every photo where it was taken, leaves no log at a removed place, and removes only emptied chosen places", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, placed, keep }) => {
        if (!placed) return;
        const { contents: after, log: made } = mergeLogs(contents, ids, keep);
        expect(made.placeId).toBe(keep);
        expect(made.placeId).toBeDefined();
        // Every log with a place is at one of the trip's places; a log not chosen keeps having none.
        for (const l of after.logs) {
          if (l.placeId !== undefined) expect(after.places.some((p) => p.id === l.placeId)).toBe(true);
          else expect(ids).not.toContain(l.id);
        }
        for (const before of contents.photos) expect(photoIn(after, before.id)?.coords).toEqual(before.coords);
        const chosenPlaces = new Set(contents.logs.filter((l) => ids.includes(l.id)).flatMap((l) => (l.placeId === undefined ? [] : [l.placeId])));
        for (const place of contents.places) {
          const stays = after.places.find((p) => p.id === place.id);
          const used = after.logs.some((l) => l.placeId === place.id);
          if (chosenPlaces.size > 1 && chosenPlaces.has(place.id) && !used) expect(stays).toBeUndefined();
          else expect(stays).toEqual(place);
        }
      }),
    );
  });

  it("keeps a photo's estimated mark only when its log was already at the place kept", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, placed, keep }) => {
        if (!placed) return;
        const { contents: after } = mergeLogs(contents, ids, keep);
        // A log without a place is never at the place kept, so its photos join without a mark.
        const placeOf = new Map(contents.logs.map((l) => [l.id, l.placeId]));
        for (const before of contents.photos.filter((p) => ids.includes(p.logId))) {
          expect(photoIn(after, before.id)?.estimated).toBe(placeOf.get(before.logId) === keep ? before.estimated : undefined);
        }
      }),
    );
  });

  it("counts the merged log as one whose place the user set when the places differed, any chosen log had none, or any chosen log's was set", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, placed, keep }) => {
        if (!placed) return;
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        const places = new Set(chosen.flatMap((l) => (l.placeId === undefined ? [] : [l.placeId])));
        const expected = places.size > 1 || chosen.some((l) => l.placeId === undefined) || chosen.some((l) => l.placeSetByUser === true);
        expect(mergeLogs(contents, ids, keep).log.placeSetByUser === true).toBe(expected);
      }),
    );
  });

  it("measures the farthest two places, the same in any order, nothing for one place", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, placed }) => {
        if (!placed) return;
        const places = mergePlaces(contents, ids).map((x) => x.place);
        const farthest = Math.max(0, ...places.flatMap((a) => places.map((b) => metresBetween(a, b))));
        const spread = mergeSpread(contents, ids);
        if (places.length === 1) expect(spread).toBe(0);
        else expectNear(spread, farthest);
        expect(mergeSpread(contents, [...ids].reverse())).toBe(spread);
      }),
    );
  });
});

// ---- Groups: spec/features/timeline.md, "When stops change", "Merging": "The merged log is a stop
// of the group whose span its time falls in, else of the first group, in time order, that a chosen
// log was a stop of, and is recorded in that group only"; merged-away logs leave the record, an
// end replaced by the stop next to it. What groups are is in groups.test.ts.

describe("merging stops of a group", () => {
  const group = (id: string, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name: `Group ${id}`, logIds: L(...logIds) });
  const grouped = (base: TripContents, ...groups: Group[]): TripContents => ({ ...base, groups });
  const recorded = (c: TripContents) => (c.groups ?? []).map((g) => [g.id, g.logIds]);
  const shown = (c: TripContents) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);

  it("grows the group to the merged log when merging across its start", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y11", "y12", "tea")), L("y10", "y11"));
    expect(recorded(contents)).toEqual([["g", L("y10", "y12", "tea")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y12", "tea")]]);
  });

  it("keeps the merged log in the group when merging across its end", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y10", "y11")), L("y11", "y12"));
    expect(recorded(contents)).toEqual([["g", L("y10", "y11")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y11")]]);
    expect(photosOf(contents, "y11")).toEqual(["b1", "b2", "c1"]);
  });

  // The merged log takes the later log's time the user set, after the group's end.
  it("keeps the merged log in the group when merging across its end takes a later time the user set", () => {
    const { contents, log: merged } = mergeLogs(grouped(trip, group("g", "y12", "tea", "y14")), L("y14", "y15"));
    expect(merged.time).toEqual(at(15));
    expect(recorded(contents)).toEqual([["g", L("y12", "tea", "y14")]]);
    expect(shown(contents)).toEqual([["g", L("y12", "tea", "y14")]]);
  });

  // "chosen logs from two groups, the end of one and the start of the next, make a stop of the
  // earlier group, and the later one loses its first stop".
  it("makes the end of one group and the start of the next a stop of the earlier, recorded there only", () => {
    const { contents } = mergeLogs(grouped(trip, group("a", "y10", "y11"), group("b", "y12", "tea", "y14")), L("y11", "y12"));
    expect(recorded(contents)).toEqual([
      ["a", L("y10", "y11")],
      ["b", L("tea", "y14")],
    ]);
    expect(shown(contents)).toEqual([
      ["a", L("y10", "y11")],
      ["b", L("tea", "y14")],
    ]);
  });

  it("drops the merged-away stop from the record when merging within a group", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y10", "y11", "y12", "tea")), L("y11", "y12"));
    expect(recorded(contents)).toEqual([["g", L("y10", "y11", "tea")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y11", "tea")]]);
  });

  // "when it was the first or last recorded stop, the stop next to it inside the span is recorded
  // in its place, so the logs that had joined stay": y11 lay in the span, never recorded.
  it("records the merged log when a recorded last stop merges into a log that had joined", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y10", "y12")), L("y11", "y12"));
    expect(recorded(contents)).toEqual([["g", L("y10", "y11")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y11")]]);
  });

  it("keeps the logs that had joined when a recorded first stop merges with a log before the group", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y11", "tea")), L("y10", "y11"));
    expect(recorded(contents)).toEqual([["g", L("y10", "tea")]]);
    expect(shown(contents)).toEqual([["g", L("y10", "y12", "tea")]]);
  });

  it("drops a group left with fewer than two recorded stops", () => {
    const { contents } = mergeLogs(grouped(trip, group("g", "y10", "y11")), L("y10", "y11"));
    expect(contents.groups ?? []).toEqual([]);
  });
});

// ---- The time the merged log keeps: spec/features/timeline.md, "Merging logs", "Confirming" (the
// paragraph "When more than one time is offered": the times offered, equal times offered once, time
// order, the default) and "The merged log" (its time; its "time may be wrong" reason). The words
// each choice reads as are in src/ui/merge-words.test.ts; what a user sees in
// tests/e2e/both-merge-time.spec.ts.

/** `trip` with some photos changed. */
function withPhotos(changes: Record<string, Partial<Photo>>, base: TripContents = trip): TripContents {
  return { ...base, photos: base.photos.map((p) => (p.id in changes ? { ...p, ...changes[p.id] } : p)) };
}
/** Each offered time as "HH:MM" on its own clock, with its marks, for reading at a glance. */
const plain = (times: readonly MergeTime[]) => times.map((t) => ({ instant: t.time.instant, setByUser: t.setByUser, firstPhoto: t.firstPhoto }));
const offered = (instant: number, setByUser: boolean, firstPhoto: boolean) => ({ instant, setByUser, firstPhoto });
const plus9: Zone = { kind: "offset", minutes: 540 };

describe("the times the merged log can keep", () => {
  // "The times offered are each chosen log's time".
  it("offers each chosen log's time, the earliest log's marked as the first photo's", () => {
    const times = mergeTimes(trip, L("y12", "y10", "y11"));
    expect(plain(times)).toEqual([offered(at(10).instant, false, true), offered(at(11).instant, false, false), offered(at(12).instant, false, false)]);
    expect(times.map((t) => t.logs)).toEqual([L("y10"), L("y11"), L("y12")]);
    expect(times[0]?.time).toEqual(at(10));
  });

  it("marks a time the user set on a chosen log", () => {
    const times = mergeTimes(trip, L("y14", "y15"));
    expect(plain(times)).toEqual([offered(at(14).instant, false, true), offered(at(15).instant, true, false)]);
    expect(times[1]?.logs).toEqual(L("y15"));
  });

  // "... and the time of the earliest photo of all the chosen logs when no chosen log has it".
  it("adds the earliest photo's time when no chosen log has it, belonging to no log", () => {
    const earlier = withLogs({ y14: { time: at(13, 50), timeSetByUser: true } });
    const times = mergeTimes(earlier, L("y14", "y15"));
    expect(plain(times)).toEqual([offered(at(13, 50).instant, true, false), offered(at(14).instant, false, true), offered(at(15).instant, true, false)]);
    expect(times[1]?.logs).toEqual([]);
    expect(times[1]?.time).toEqual(at(14));
  });

  it("adds the earliest photo's time for a note written by hand whose time the user set before its photo", () => {
    // lostTrip's "hand": 9:40 set by the user, its photo at 9:50.
    const times = mergeTimes(lostTrip, L("hand", "y10"));
    expect(plain(times)).toEqual([offered(at(9, 40).instant, true, false), offered(at(9, 50).instant, false, true), offered(at(10).instant, false, false)]);
  });

  it("does not add the first photo's time again when a chosen log's time is it", () => {
    expect(mergeTimes(trip, L("y10", "y11"))).toHaveLength(2);
  });

  // The first photo is the earliest photo of all the chosen logs, not the earliest log's time.
  it("marks the earliest photo's time, not a later log's, when the earliest photo is in a log whose time the user set", () => {
    const later = withLogs({ y14: { time: at(14, 30), timeSetByUser: true }, y15: { time: at(15, 20), timeSetByUser: undefined } });
    const times = mergeTimes(later, L("y14", "y15"));
    expect(plain(times)).toEqual([offered(at(14).instant, false, true), offered(at(14, 30).instant, true, false), offered(at(15, 20).instant, false, false)]);
    expect(times[2]?.logs).toEqual(L("y15"));
  });

  // "equal times (the same instant) are offered once, as the first of them in this order: a time the
  // user set, then the earliest photo's, then the first log's in the timeline".
  it("offers a time the user set that is also the earliest photo's once, as set by the user", () => {
    const same = withLogs({ y14: { createdAt: 1 }, y15: { time: at(14), createdAt: 2 } });
    const times = mergeTimes(same, L("y14", "y15"));
    expect(plain(times)).toEqual([offered(at(14).instant, true, true)]);
    expect(times[0]?.logs).toContain("y15");
  });

  it("offers a time the user set that is also another log's once, as set by the user, in that log's zone", () => {
    // y11 at 11:00 from its photos; y12 set by the user to the same instant, read in +09:00 (12:00 there).
    const same = withLogs({ y12: { time: { ...at(11), zone: plus9 }, timeSetByUser: true } });
    const times = mergeTimes(same, L("y10", "y11", "y12"));
    expect(plain(times)).toEqual([offered(at(10).instant, false, true), offered(at(11).instant, true, false)]);
    expect(times[1]?.time.zone).toEqual(plus9);
    expect(times[1]?.logs[0]).toBe("y12");
  });

  it("offers two logs' equal times once, as the first log's in the timeline, in its zone", () => {
    // y11 and y12 both at 11:00 (y12 made later, so after y11 in the timeline), y12 read in +09:00.
    const same = withPhotos({ c1: { time: { ...at(11), zone: plus9 } } }, withLogs({ y12: { time: { ...at(11), zone: plus9 } } }));
    const times = mergeTimes(same, L("y10", "y11", "y12"));
    expect(plain(times)).toEqual([offered(at(10).instant, false, true), offered(at(11).instant, false, false)]);
    expect(times[1]?.time.zone).toEqual(plus8);
    expect(times[1]?.logs[0]).toBe("y11");
  });

  it("offers one time when every chosen log is at the same instant", () => {
    const same = withPhotos({ c1: { time: at(11) } }, withLogs({ y12: { time: at(11) } }));
    expect(plain(mergeTimes(same, L("y11", "y12")))).toEqual([offered(at(11).instant, false, true)]);
  });

  // "They are in time order".
  it("lists the times in time order across days, whatever order the logs are given in", () => {
    const times = mergeTimes(trip, L("y2", "y15"));
    expect(plain(times)).toEqual([offered(at(15).instant, true, false), offered(at(15, 20).instant, false, true), offered(at(9, 0, 2).instant, false, false)]);
    expect(mergeTimes(trip, L("y15", "y2"))).toEqual(times);
  });
});

describe("the time the choice starts on", () => {
  // "the choice starts where the merged log's time would be without asking".
  it("is the first photo's when no chosen log's time was set by the user", () => {
    expect(mergeDefaultTime(trip, L("y10", "y11", "y12"))).toBe(at(10).instant);
  });

  it("is the time the user set, over the first photo's", () => {
    expect(mergeDefaultTime(trip, L("y14", "y15"))).toBe(at(15).instant);
  });

  it("is the earliest of several times the user set", () => {
    const twoSet = withLogs({ y14: { time: at(14, 30), timeSetByUser: true } });
    expect(mergeDefaultTime(twoSet, L("y14", "y15"))).toBe(at(14, 30).instant);
  });

  it("is a time the user set before the first photo, for a note written by hand", () => {
    expect(mergeDefaultTime(lostTrip, L("hand", "y10"))).toBe(at(9, 40).instant);
  });
});

describe("the merged log at the time chosen", () => {
  it("is as without a choice when the time chosen is the one the choice starts on", () => {
    for (const ids of [L("y10", "y11", "y12"), L("y14", "y15"), L("y2", "y15")]) {
      expect(mergeLogs(trip, ids, undefined, mergeDefaultTime(trip, ids))).toEqual(mergeLogs(trip, ids));
    }
  });

  // "The first photo's time keeps following the earliest photo".
  it("at the first photo's time, follows the earliest photo and is not the user's", () => {
    const { log: made } = mergeLogs(trip, L("y14", "y15"), undefined, at(14).instant);
    expect(made.id).toBe("y14");
    expect(made.time).toEqual(at(14));
    expect(made.timeSetByUser).toBeUndefined();
    expect(made.photosSetByUser).toBe(true);
  });

  it("at the first photo's time when no log has it, takes that photo's time and is not the user's", () => {
    const earlier = withLogs({ y14: { time: at(13, 50), timeSetByUser: true } });
    const { log: made } = mergeLogs(earlier, L("y14", "y15"), undefined, at(14).instant);
    expect(made.time).toEqual(at(14));
    expect(made.timeSetByUser).toBeUndefined();
  });

  it("at a time the user set, is the user's", () => {
    const twoSet = withLogs({ y14: { time: at(13, 50), timeSetByUser: true } });
    const { log: made } = mergeLogs(twoSet, L("y14", "y15"), undefined, at(15).instant);
    expect(made.id).toBe("y14");
    expect(made.time).toEqual(at(15));
    expect(made.timeSetByUser).toBe(true);
  });

  // "Any other time chosen is the user's, ... one that followed that log's photos".
  it("at a later log's time that followed its photos, is the user's", () => {
    const { contents, log: made } = mergeLogs(trip, L("y10", "y11", "y12"), undefined, at(11).instant);
    expect(made.id).toBe("y10");
    expect(made.time).toEqual(at(11));
    expect(made.timeSetByUser).toBe(true);
    expect(logIn(contents, "y10")).toEqual(made);
  });

  // "unless the user set that same time on a chosen log ('set by you' in the choice): it stays the user's".
  it("at a time the user set that is also the first photo's, stays the user's", () => {
    const same = withLogs({ y14: { createdAt: 1 }, y15: { time: at(14), createdAt: 2 } });
    const { log: made } = mergeLogs(same, L("y14", "y15"), undefined, at(14).instant);
    expect(made.time.instant).toBe(at(14).instant);
    expect(made.timeSetByUser).toBe(true);
  });

  it("keeps the zone of the time offered", () => {
    const same = withLogs({ y12: { time: { ...at(11), zone: plus9 }, timeSetByUser: true } });
    expect(mergeLogs(same, L("y10", "y11", "y12"), undefined, at(11).instant).log.time.zone).toEqual(plus9);
  });

  it("changes nothing but the time and whether it is the user's", () => {
    const titled = withLogs({ y11: { title: "On the bridge" } });
    const without = mergeLogs(titled, L("y10", "y11", "y12"));
    const chosen = mergeLogs(titled, L("y10", "y11", "y12"), undefined, at(12).instant);
    expect({ ...chosen.log, time: without.log.time, timeSetByUser: undefined }).toEqual({ ...without.log, timeSetByUser: undefined });
    expect(chosen.contents.photos).toEqual(without.contents.photos);
    expect(chosen.contents.places).toEqual(without.contents.places);
    expect(chosen.contents.logs.filter((l) => l.id !== "y10")).toEqual(without.contents.logs.filter((l) => l.id !== "y10"));
  });

  it("works with a place kept as well", () => {
    const { log: made } = mergeLogs(bundTrip, L("n", "s"), "bund-n" as PlaceId, mergeTimes(bundTrip, L("n", "s")).at(-1)?.time.instant);
    expect(made.placeId).toBe("bund-n");
    expect(made.time.instant).toBe(mergeTimes(bundTrip, L("n", "s")).at(-1)?.time.instant);
  });

  it("throws for a time that is not offered", () => {
    // 10:20 is a photo's, but not the earliest; 13:00 is a log's, but not a chosen one.
    expect(() => mergeLogs(trip, L("y10", "y11"), undefined, at(10, 20).instant)).toThrow();
    expect(() => mergeLogs(trip, L("y10", "y11"), undefined, at(13).instant)).toThrow();
    expect(() => mergeLogs(trip, L("y10", "y11"), undefined, at(11).instant + 1)).toThrow();
  });

  // "The merged log": "When its time follows the earliest photo, its 'time may be wrong' reason is
  // that of the chosen log holding that photo ...; when that log's time was the user's, it has the
  // reason exactly when that photo's time came from the file ... With a time the user set it has none."
  describe("its 'time may be wrong' reason", () => {
    it("at the first photo's time, is the reason of the log holding that photo", () => {
      const doubted = withLogs({ y14: { todo: ["time-from-file"] } });
      expect(mergeLogs(doubted, L("y14", "y15"), undefined, at(14).instant).log.todo).toEqual(["time-from-file"]);
      const notDoubted = withLogs({ y15: { todo: ["time-from-file"] } });
      expect(mergeLogs(notDoubted, L("y14", "y15"), undefined, at(14).instant).log.todo ?? []).not.toContain("time-from-file");
    });

    it("at the first photo's time held by a log whose time the user set, is there exactly when that photo's time came from the file", () => {
      // y14's time set by the user to 14:30, its photo d1 at 14:00 the earliest; y15 follows its photo at 15:20.
      const later = withLogs({ y14: { time: at(14, 30), timeSetByUser: true }, y15: { time: at(15, 20), timeSetByUser: undefined, todo: ["time-from-file"] } });
      const fromFile = withPhotos({ d1: { timeSource: "file" } }, later);
      expect(mergeLogs(fromFile, L("y14", "y15"), undefined, at(14).instant).log.todo).toEqual(["time-from-file"]);
      expect(mergeLogs(later, L("y14", "y15"), undefined, at(14).instant).log.todo ?? []).not.toContain("time-from-file");
    });

    it("at a time the user set, is gone", () => {
      const doubted = withLogs({ y14: { todo: ["time-from-file"] }, y15: { todo: ["time-from-file"] } });
      expect(mergeLogs(doubted, L("y14", "y15"), undefined, at(15).instant).log.todo ?? []).not.toContain("time-from-file");
    });

    it("at a later log's time, now the user's, is gone, though that log had it", () => {
      const doubted = withLogs({ y10: { todo: ["time-from-file"] }, y11: { todo: ["time-from-file"] } });
      expect(mergeLogs(doubted, L("y10", "y11"), undefined, at(11).instant).log.todo ?? []).not.toContain("time-from-file");
    });

    it("leaves any other reason a chosen log had, whatever time is chosen", () => {
      const other = withLogs({ y11: { todo: ["other"] } });
      expect(mergeLogs(other, L("y10", "y11"), undefined, at(11).instant).log.todo).toEqual(["other"]);
    });
  });
});

/**
 * Logs one after another, at places or without one, each with one to three photos ten minutes apart
 * from the hour, some photos' times from the file; a log's time is its first photo's unless the user
 * set it, up to 25 minutes either side; some logs on the to-do list for a time from the file. A run of
 * them is chosen.
 */
const timesChoice = fc
  .array(
    fc.record({
      place: fc.option(fc.constantFrom(yu, tea, bund), { nil: undefined, freq: 3 }),
      photos: fc.array(fc.boolean(), { minLength: 1, maxLength: 3 }),
      set: fc.option(fc.integer({ min: -25, max: 25 }), { nil: undefined }),
      doubted: fc.boolean(),
    }),
    { minLength: 2, maxLength: 7 },
  )
  .chain((specs) => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      const where: Partial<Log> = s.place ? { placeId: s.place.id } : {};
      const time = s.set === undefined ? at(8 + i) : { ...at(8 + i), instant: at(8 + i).instant + s.set * 60_000 };
      const todo: Log["todo"] = [...(s.place ? [] : ["no-place" as const]), ...(s.doubted ? ["time-from-file" as const] : [])];
      logs.push(log(id, time, { ...where, createdAt: i, ...(s.set === undefined ? {} : { timeSetByUser: true }), ...(todo.length > 0 ? { todo } : {}) }));
      s.photos.forEach((fromFile, k) => {
        photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10), { coords: s.place ? present(s.place) : absent, timeSource: fromFile ? "file" : "metadata" }));
      });
    });
    const contents: TripContents = { trip: { id: tripId, name: "Generated", homeZone: plus8 }, places: [yu, tea, bund], logs, photos };
    return fc.record({
      contents: fc.constant(contents),
      range: fc.tuple(fc.nat(logs.length - 1), fc.nat(logs.length - 1)).filter(([a, b]) => a !== b).map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const),
      pick: fc.nat(),
      shuffle: fc.array(fc.nat(), { minLength: logs.length, maxLength: logs.length }),
    });
  })
  .map(({ contents, range, pick, shuffle }) => ({ contents, ids: contents.logs.slice(range[0], range[1] + 1).map((l) => l.id), pick, shuffle }))
  .filter(({ contents, ids }) => mergeCheck(contents, ids).kind === "ok");

describe("for every choice of logs one after another, and every time kept", () => {
  it("offers each chosen log's time and the earliest photo's, each instant once, in time order, the same in any order", () => {
    fc.assert(
      fc.property(timesChoice, ({ contents, ids, shuffle }) => {
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        const firstPhoto = Math.min(...contents.photos.filter((p) => ids.includes(p.logId)).map((p) => p.time.instant));
        const instants = [...new Set([...chosen.map((l) => l.time.instant), firstPhoto])].sort((a, b) => a - b);
        const times = mergeTimes(contents, ids);
        expect(times.map((t) => t.time.instant)).toEqual(instants);
        for (const t of times) {
          expect(t.firstPhoto).toBe(t.time.instant === firstPhoto);
          expect(t.setByUser).toBe(chosen.some((l) => l.timeSetByUser === true && l.time.instant === t.time.instant));
          for (const id of t.logs) expect(chosen.find((l) => l.id === id)?.time.instant).toBe(t.time.instant);
        }
        expect(mergeTimes(contents, reorder(ids, shuffle))).toEqual(times);
      }),
    );
  });

  it("starts on the earliest time the user set, else the first photo's, and keeping it is the same as not choosing", () => {
    fc.assert(
      fc.property(timesChoice, ({ contents, ids }) => {
        const times = mergeTimes(contents, ids);
        const userSet = times.find((t) => t.setByUser);
        const expected = userSet ? userSet.time.instant : times.find((t) => t.firstPhoto)?.time.instant;
        expect(mergeDefaultTime(contents, ids)).toBe(expected);
        expect(mergeLogs(contents, ids, undefined, mergeDefaultTime(contents, ids))).toEqual(mergeLogs(contents, ids));
      }),
    );
  });

  it("gives the merged log the time chosen, the user's unless it is only the first photo's, and changes nothing else", () => {
    fc.assert(
      fc.property(timesChoice, ({ contents, ids, pick }) => {
        const times = mergeTimes(contents, ids);
        const choice = times[pick % times.length];
        if (!choice) return;
        const without = mergeLogs(contents, ids);
        const { contents: after, log: made } = mergeLogs(contents, ids, undefined, choice.time.instant);
        expect(made.time).toEqual(choice.time);
        expect(made.timeSetByUser === true).toBe(choice.setByUser || !choice.firstPhoto);
        if (made.timeSetByUser === true) expect(made.todo ?? []).not.toContain("time-from-file");
        expect({ ...made, time: undefined, timeSetByUser: undefined, todo: undefined }).toEqual({ ...without.log, time: undefined, timeSetByUser: undefined, todo: undefined });
        expect((made.todo ?? []).filter((r) => r !== "time-from-file")).toEqual((without.log.todo ?? []).filter((r) => r !== "time-from-file"));
        expect(after.photos).toEqual(without.contents.photos);
        expect(after.places).toEqual(without.contents.places);
      }),
    );
  });

  // "When its time follows the earliest photo, its 'time may be wrong' reason is that of the chosen
  // log holding that photo; when that log's time was the user's, it has the reason exactly when
  // that photo's time came from the file."
  it("at the first photo's time, not set by the user, has a 'time may be wrong' reason as the log holding that photo says", () => {
    fc.assert(
      fc.property(timesChoice, ({ contents, ids }) => {
        const choice = mergeTimes(contents, ids).find((t) => t.firstPhoto && !t.setByUser);
        if (!choice) return;
        const earliest = contents.photos.filter((p) => ids.includes(p.logId)).sort((a, b) => a.time.instant - b.time.instant)[0];
        const holder = contents.logs.find((l) => l.id === earliest?.logId);
        const expected = holder?.timeSetByUser === true ? earliest?.timeSource === "file" : (holder?.todo ?? []).includes("time-from-file");
        const { log: made } = mergeLogs(contents, ids, undefined, choice.time.instant);
        expect((made.todo ?? []).includes("time-from-file")).toBe(expected);
      }),
    );
  });

  it("refuses a time not offered", () => {
    fc.assert(
      fc.property(timesChoice, fc.integer({ min: -600, max: 600 }), ({ contents, ids }, minutes) => {
        const instant = at(8).instant + minutes * 60_000 + 1;
        fc.pre(!mergeTimes(contents, ids).some((t) => t.time.instant === instant));
        expect(() => mergeLogs(contents, ids, undefined, instant)).toThrow();
      }),
    );
  });
});

// spec/features/timeline.md, "The merged log": "Its cover is the kept log's chosen cover, when it
// had one whose photo is among the merged log's photos. Any other chosen log's chosen cover is
// dropped, so without the kept log's the merged log's cover follows the rule".
describe("the merged log's cover", () => {
  const P = (id: string) => id as PhotoId;

  it("is the kept log's chosen cover", () => {
    const { log: merged } = mergeLogs(withLogs({ y10: { cover: P("a2") }, y11: { cover: P("b1") } }), L("y11", "y10"));
    expect(merged.id).toBe("y10");
    expect(merged.cover).toBe("a2");
  });

  it("drops another chosen log's chosen cover, following the rule when the kept log had none", () => {
    const { log: merged, contents } = mergeLogs(withLogs({ y11: { cover: P("b1") }, y12: { cover: P("c1") } }), L("y10", "y11", "y12"));
    expect(merged.cover).toBeUndefined();
    expect(logIn(contents, "y10")?.cover).toBeUndefined();
  });

  it("keeps the kept log's chosen cover when merging logs at different places", () => {
    const { log: merged } = mergeLogs(withLogs({ y12: { cover: P("c1") }, tea: { cover: P("t1") } }), L("y12", "tea"), yu.id);
    expect(merged.cover).toBe("c1");
  });

  it("leaves the chosen cover of every log not merged as it was", () => {
    const { contents } = mergeLogs(withLogs({ tea: { cover: P("t1") } }), L("y10", "y11"));
    expect(logIn(contents, "tea")?.cover).toBe("t1");
  });

  // timeline.md, "A group's own cover": the group's cover follows the rule when its photo's log is
  // "merged into a log of another group" (a merged log is a stop when any chosen log was).
  describe("and a group's cover", () => {
    const group = (id: string, cover: string | undefined, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name: `Group ${id}`, logIds: L(...logIds), ...(cover ? { cover: P(cover) } : {}) });
    // The group's chosen cover as it is read: one naming a photo not in its stops is ignored
    // (spec/trip-format.md, "A cover is read from its photos").
    const coverOf = (c: TripContents, id: string) => chosenCover(c, { group: id as GroupId });

    it("stays when its photo's log merges with another stop of the same group", () => {
      const { contents } = mergeLogs({ ...trip, groups: [group("g", "c1", "y10", "y11", "y12", "tea")] }, L("y11", "y12"));
      expect(coverOf(contents, "g")).toBe("c1");
    });

    it("goes when its photo's log merges into a stop of another group", () => {
      const { contents } = mergeLogs({ ...trip, groups: [group("a", undefined, "y10", "y11"), group("b", "c1", "y12", "tea", "y14")] }, L("y11", "y12"));
      expect(coverOf(contents, "b")).toBeUndefined();
      expect(coverOf(contents, "a")).toBeUndefined();
    });
  });
});
