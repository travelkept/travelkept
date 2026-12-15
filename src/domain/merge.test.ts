import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canMerge,
  instantFromWallClock,
  mergeCheck,
  mergeLogs,
  timeline,
  type Log,
  type LogId,
  type MergeCheck,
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

  it("a log with photos but no place cannot", () => {
    const noPlace = withLogs({ y14: { placeId: undefined, todo: ["no-place"] } });
    expect(canMerge(noPlace, "y14" as LogId)).toBe(false);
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

  it("refuses logs at different places", () => {
    expect(mergeCheck(trip, L("y12", "tea"))).toEqual({ kind: "different-places" });
  });

  // "the first of these that applies": different places before a log in the way.
  it("says the logs are at different places before naming a log between them", () => {
    expect(mergeCheck(trip, L("y10", "tea"))).toEqual({ kind: "different-places" });
  });

  it("names a log at another place between them", () => {
    expect(mergeCheck(trip, L("y12", "y14"))).toEqual({ kind: "between", logs: L("tea") });
  });

  it("names every log in the way, in timeline order, whatever order they were chosen in", () => {
    expect(mergeCheck(trip, L("y14", "y10"))).toEqual({ kind: "between", logs: L("y11", "y12", "tea") });
  });

  // "A log between them at the same place blocks too, until it is chosen."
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

  it("throws for a log that cannot be merged or is not in the trip", () => {
    expect(() => mergeCheck(trip, L("y10", "note"))).toThrow();
    expect(() => mergeCheck(trip, L("find", "y10"))).toThrow();
    expect(() => mergeCheck(trip, L("y10", "nowhere"))).toThrow();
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

  // "Each photo keeps its own time, coordinates and estimated mark."
  it("leaves each photo as it was apart from its log, the estimated mark included", () => {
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

  it("counts as one whose place the user set when any chosen log was", () => {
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
    expect(() => mergeLogs(trip, L("y12", "tea"))).toThrow();
    expect(() => mergeLogs(trip, L("y12", "y14"))).toThrow();
    expect(() => mergeLogs(trip, L("y10", "note"))).toThrow();
  });
});

// ---- Properties: every order and choice of logs.

/** A trip of logs at three places, each with one to three photos, an hour or so apart. */
const arbitraryTrip = fc
  .array(fc.record({ place: fc.constantFrom(yu, tea, bund), photos: fc.integer({ min: 1, max: 3 }), described: fc.boolean(), setTime: fc.boolean(), titled: fc.boolean() }), { minLength: 2, maxLength: 8 })
  .map((specs): TripContents => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      logs.push(log(id, at(8 + i), { placeId: s.place.id, createdAt: i, ...(s.described ? { description: `Note ${String(i)}` } : {}), ...(s.setTime ? { timeSetByUser: true } : {}), ...(s.titled ? { title: `Title ${String(i)}` } : {}) }));
      for (let k = 0; k < s.photos; k++) photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10), { coords: present(s.place) }));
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

/** The rule, read straight from the spec, against the timeline's order. */
function expectedCheck(contents: TripContents, ids: LogId[]): MergeCheck {
  if (ids.length < 2) return { kind: "too-few" };
  const chosen = contents.logs.filter((l) => ids.includes(l.id));
  if (new Set(chosen.map((l) => l.placeId)).size > 1) return { kind: "different-places" };
  const order = timeline(contents.logs).flatMap((d) => d.entries.map((e) => e.log.id));
  const positions = ids.map((id) => order.indexOf(id));
  const between = order.slice(Math.min(...positions), Math.max(...positions) + 1).filter((id) => !ids.includes(id));
  return between.length === 0 ? { kind: "ok" } : { kind: "between", logs: between };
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
});
