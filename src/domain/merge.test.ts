import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canMerge,
  instantFromWallClock,
  mergeCheck,
  mergeLogs,
  mergePlaces,
  mergeSpread,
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

  it("names a chosen log with a place to find, or with no place, as one that cannot be merged", () => {
    expect(mergeCheck(trip, L("find", "y10"))).toEqual({ kind: "cannot", logs: L("find") });
    const noPlace = withLogs({ y14: { placeId: undefined, todo: ["no-place"] } });
    expect(mergeCheck(noPlace, L("y14", "y15"))).toEqual({ kind: "cannot", logs: L("y14") });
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

/** Logs at named and unnamed places, some photos estimated, and a choice of logs one after another. */
const placesChoice = fc
  .array(fc.record({ place: fc.constantFrom(...manyPlaces), photos: fc.array(fc.boolean(), { minLength: 1, maxLength: 3 }), placeSet: fc.boolean() }), { minLength: 2, maxLength: 8 })
  .chain((specs) => {
    const logs: Log[] = [];
    const photos: Photo[] = [];
    specs.forEach((s, i) => {
      const id = `l${String(i)}`;
      logs.push(log(id, at(8 + i), { placeId: s.place.id, createdAt: i, ...(s.placeSet ? { placeSetByUser: true } : {}) }));
      s.photos.forEach((estimated, k) => {
        photos.push(photo(`${id}-p${String(k)}`, id, at(8 + i, k * 10), estimated ? { coords: absent, estimated: "neighbours" } : { coords: present(s.place) }));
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
    return { contents, ids, keep: offered[pick % offered.length]?.place.id };
  });

describe("for every choice of logs one after another, and every place kept", () => {
  it("can merge them", () => {
    fc.assert(fc.property(placesChoice, ({ contents, ids }) => {
      expect(mergeCheck(contents, ids)).toEqual({ kind: "ok" });
    }));
  });

  it("offers each place of the chosen logs once, with all their photos between them, named places first", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids }) => {
        const offered = mergePlaces(contents, ids);
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        expect(offered.map((x) => x.place.id).sort()).toEqual([...new Set(chosen.map((l) => l.placeId))].sort());
        expect(offered.reduce((sum, x) => sum + x.photos, 0)).toBe(contents.photos.filter((p) => ids.includes(p.logId)).length);
        const named = offered.map((x) => x.place.name !== undefined);
        expect(named).toEqual([...named].sort((a, b) => Number(b) - Number(a)));
      }),
    );
  });

  // principles.md: no photo is dropped; concepts.md, "Invariants": every log's place is in the trip.
  it("keeps every photo where it was taken, leaves no log at a removed place, and removes only emptied chosen places", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, keep }) => {
        const { contents: after, log: made } = mergeLogs(contents, ids, keep);
        expect(made.placeId).toBe(keep);
        for (const l of after.logs) expect(after.places.some((p) => p.id === l.placeId)).toBe(true);
        for (const before of contents.photos) expect(photoIn(after, before.id)?.coords).toEqual(before.coords);
        const chosenPlaces = new Set(contents.logs.filter((l) => ids.includes(l.id)).map((l) => l.placeId));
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
      fc.property(placesChoice, ({ contents, ids, keep }) => {
        const { contents: after } = mergeLogs(contents, ids, keep);
        const placeOf = new Map(contents.logs.map((l) => [l.id, l.placeId]));
        for (const before of contents.photos.filter((p) => ids.includes(p.logId))) {
          expect(photoIn(after, before.id)?.estimated).toBe(placeOf.get(before.logId) === keep ? before.estimated : undefined);
        }
      }),
    );
  });

  it("counts the merged log as one whose place the user set when the places differed or any chosen log's was", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids, keep }) => {
        const chosen = contents.logs.filter((l) => ids.includes(l.id));
        const expected = new Set(chosen.map((l) => l.placeId)).size > 1 || chosen.some((l) => l.placeSetByUser === true);
        expect(mergeLogs(contents, ids, keep).log.placeSetByUser === true).toBe(expected);
      }),
    );
  });

  it("measures the farthest two places, the same in any order, nothing for one place", () => {
    fc.assert(
      fc.property(placesChoice, ({ contents, ids }) => {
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
