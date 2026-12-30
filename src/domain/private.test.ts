import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tripCopy } from "../../tests/sync-copies";
import {
  changeTime,
  editLog,
  instantFromWallClock,
  keepPrivate,
  mergeLogs,
  stampChanges,
  type Log,
  type LogEdit,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// Marking a log or a photo private: spec/features/timeline.md, "Editing a log", "Private" and
// "Photos" ("It is private when the log was. A photo moved out of a private log into another stays
// private, marked on its own."), and "Merging logs" ("It is private when any chosen log was").
// Like the form's other changes they are edits, stamped when saved (spec/features/sync.md,
// "Conflicts"). What a user sees of them is in tests/e2e/both-private.spec.ts.

const plus9: Zone = { kind: "offset", minutes: 540 };
const tripId = "trip-1" as TripId;
const T0 = Date.UTC(2026, 11, 1);
const NOW = T0 + 3_600_000;

const at = (hour: number, minute = 0) => ({
  instant: instantFromWallClock({ year: 2026, month: 11, day: 20, hour, minute, second: 0 }, plus9),
  zone: plus9,
  zoneSource: "metadata" as const,
});

const temple: Place = { id: "temple" as PlaceId, tripId, lat: 34.9949, lng: 135.785, name: "Kiyomizu-dera", source: "search", changedAt: changeTime(T0) };
const log = (id: string, hour: number, fields: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: at(hour), createdAt: T0, placeId: temple.id, changedAt: changeTime(T0), ...fields });
const photo = (id: string, logId: string, hour: number, minute = 0, fields: Partial<Photo> = {}): Photo => ({
  id: id as PhotoId,
  tripId,
  logId: logId as LogId,
  contentHash: id.padEnd(64, "0"),
  time: at(hour, minute),
  timeSource: "metadata",
  coords: { kind: "absent" },
  changedAt: changeTime(T0),
  ...fields,
});

/** Three logs at the temple, at 9, 10 and 11, the middle one private, each with photos. */
const trip: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: plus9, changedAt: changeTime(T0) },
  places: [temple],
  logs: [log("a", 9), log("b", 10, { private: true }), log("c", 11)],
  photos: [photo("a1", "a", 9), photo("a2", "a", 9, 20), photo("b1", "b", 10), photo("b2", "b", 10, 20), photo("c1", "c", 11)],
};

let made = 0;
const ids = { newPlace: () => `new-place-${String(++made)}` as PlaceId, newLog: () => `new-log-${String(++made)}` as LogId };
const edited = (logId: string, edit: Partial<LogEdit>, contents: TripContents = trip) => {
  made = 0;
  return editLog(contents, { logId: logId as LogId, time: { kind: "kept" }, place: { kind: "kept" }, moves: [], ...edit }, ids, NOW);
};
const logIn = (c: TripContents, id: string) => c.logs.find((l) => l.id === id);
const photoIn = (c: TripContents, id: string) => c.photos.find((p) => p.id === id);
const pids = (...names: string[]) => names as PhotoId[];

describe("the Private switch of a log", () => {
  it("marks the log private", () => {
    expect(logIn(edited("a", { private: true }), "a")).toMatchObject({ private: true });
  });

  it("clears the mark, leaving no mark written", () => {
    expect(logIn(edited("b", { private: false }), "b")).not.toHaveProperty("private");
  });

  it("is left alone when the form does not say", () => {
    expect(logIn(edited("b", {}), "b")).toMatchObject({ private: true });
    expect(logIn(edited("a", {}), "a")).not.toHaveProperty("private");
  });

  it("changes no photo's own mark", () => {
    const after = edited("a", { private: true });
    for (const p of after.photos) expect(p).not.toHaveProperty("private");
  });

  it("is an edit of the log alone, stamped when saved", () => {
    const stamped = stampChanges(trip, edited("a", { private: true }), NOW);
    expect(logIn(stamped, "a")?.changedAt).toBe(NOW);
    expect(logIn(stamped, "c")?.changedAt).toBe(T0);
    expect(stamped.photos.map((p) => p.changedAt)).toEqual(trip.photos.map(() => T0));
    expect(stamped.places[0]?.changedAt).toBe(T0);
  });
});

describe("a photo's private mark", () => {
  it("marks the photos chosen and clears the ones chosen to clear", () => {
    const marked = edited("a", { privatePhotos: { set: pids("a2"), clear: [] } });
    expect(photoIn(marked, "a2")).toMatchObject({ private: true });
    expect(photoIn(marked, "a1")).not.toHaveProperty("private");

    const cleared = edited("a", { privatePhotos: { set: [], clear: pids("a2") } }, marked);
    expect(photoIn(cleared, "a2")).not.toHaveProperty("private");
  });

  it("does not mark the log", () => {
    expect(logIn(edited("a", { privatePhotos: { set: pids("a1"), clear: [] } }), "a")).not.toHaveProperty("private");
  });

  it("is an edit of that photo alone, stamped when saved", () => {
    const stamped = stampChanges(trip, edited("a", { privatePhotos: { set: pids("a2"), clear: [] } }), NOW);
    expect(photoIn(stamped, "a2")?.changedAt).toBe(NOW);
    expect(photoIn(stamped, "a1")?.changedAt).toBe(T0);
    expect(logIn(stamped, "a")?.changedAt).toBe(T0);
  });
});

describe("private logs and photos when photos move", () => {
  // "It is private when the log was."
  it("makes a new log split off a private log private", () => {
    const after = edited("b", { moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] });
    const split = after.logs.find((l) => !trip.logs.some((o) => o.id === l.id));
    expect(split).toMatchObject({ private: true });
    expect(logIn(after, "b")).toMatchObject({ private: true });
  });

  it("does not make a new log split off a log that is not private private", () => {
    const after = edited("a", { moves: [{ photoIds: pids("a2"), to: { kind: "new" } }] });
    const split = after.logs.find((l) => !trip.logs.some((o) => o.id === l.id));
    expect(split).toBeDefined();
    expect(split).not.toHaveProperty("private");
  });

  // "A photo moved out of a private log into another stays private, marked on its own."
  it("marks a photo moved out of a private log into another log private on its own", () => {
    const after = edited("b", { moves: [{ photoIds: pids("b2"), to: { kind: "log", id: "c" as LogId } }] });
    expect(photoIn(after, "b2")).toMatchObject({ logId: "c", private: true });
    expect(logIn(after, "c")).not.toHaveProperty("private");
    expect(photoIn(after, "b1")).not.toHaveProperty("private");
  });

  it("does not mark a photo moved out of a log that is not private", () => {
    const after = edited("a", { moves: [{ photoIds: pids("a2"), to: { kind: "log", id: "b" as LogId } }] });
    expect(photoIn(after, "a2")).not.toHaveProperty("private");
  });

  it("keeps a photo's own mark when it moves", () => {
    const marked: TripContents = { ...trip, photos: trip.photos.map((p) => (p.id === "a2" ? { ...p, private: true as const } : p)) };
    const after = edited("a", { moves: [{ photoIds: pids("a2"), to: { kind: "log", id: "c" as LogId } }] }, marked);
    expect(photoIn(after, "a2")).toMatchObject({ logId: "c", private: true });
  });
});

// timeline.md, "Merging logs": "It is private when any chosen log was".
describe("merging logs", () => {
  it("makes the merged log private when any chosen log was", () => {
    expect(mergeLogs(trip, ["a", "b"] as LogId[]).log).toMatchObject({ private: true });
    expect(mergeLogs(trip, ["b", "c"] as LogId[]).log).toMatchObject({ private: true });
  });

  it("leaves the merged log unmarked when no chosen log was private", () => {
    const open: TripContents = { ...trip, logs: [log("a", 9), log("b", 10), log("c", 11)] };
    expect(mergeLogs(open, ["a", "b"] as LogId[]).log).not.toHaveProperty("private");
  });

  it("keeps each photo's own mark", () => {
    const marked: TripContents = { ...trip, photos: trip.photos.map((p) => (p.id === "c1" ? { ...p, private: true as const } : p)) };
    const merged = mergeLogs(marked, ["b", "c"] as LogId[]).contents;
    expect(photoIn(merged, "c1")).toMatchObject({ private: true });
    expect(photoIn(merged, "b1")).not.toHaveProperty("private");
  });
});

/** The photos a shared file would leave out. */
const hiddenPhotos = (c: TripContents) => new Set(c.photos.filter((p) => p.private || logIn(c, p.logId)?.private).map((p) => p.id));

// "A photo that leaves a private log by any move" (timeline.md, "Editing a log", "Private"): camera
// clock corrections and imports move photos without the edit form's rules.
describe("keepPrivate", () => {
  const PICKS = 8;
  const marks = fc.array(fc.boolean(), { minLength: PICKS, maxLength: PICKS });
  const marked = fc.tuple(tripCopy(), marks, marks).map(([c, logs, photos]): TripContents => ({
    ...c,
    logs: c.logs.map((l, i) => (logs[i] ? { ...l, private: true as const } : l)),
    photos: c.photos.map((p, i) => (photos[i] ? { ...p, private: true as const } : p)),
  }));

  it("leaves nothing private made public, whatever moves photos or removes logs", () => {
    fc.assert(
      fc.property(marked, marks, fc.array(fc.nat(), { minLength: PICKS, maxLength: PICKS }), (before, gone, to) => {
        const logs = before.logs.filter((_, i) => !gone[i]);
        const photos = before.photos.map((p, i) => ({ ...p, logId: logs[(to[i] ?? 0) % logs.length]?.id ?? p.logId }));
        const hidden = hiddenPhotos(keepPrivate(before, { ...before, logs, photos }));
        for (const id of hiddenPhotos(before)) expect(hidden, id).toContain(id);
      }),
    );
  });

  it("makes public through an edit only what the edit's switch or lock cleared", () => {
    fc.assert(
      fc.property(marked, fc.nat(), fc.nat(), fc.boolean(), fc.option(fc.boolean(), { nil: undefined }), marks, fc.boolean(), (before, from, into, split, toggle, unlock, move) => {
        const source = before.logs[from % Math.max(before.logs.length, 1)];
        if (!source) return;
        const own = before.photos.filter((p) => p.logId === source.id);
        const clear = own.filter((_, i) => unlock[i]).map((p) => p.id);
        const others = before.logs.filter((l) => l.id !== source.id);
        const target = others[into % Math.max(others.length, 1)];
        const photoIds = move ? own.slice(1).map((p) => p.id) : [];
        const after = keepPrivate(
          before,
          edited(source.id, {
            ...(toggle !== undefined && { private: toggle }),
            privatePhotos: { set: [], clear },
            moves: [{ photoIds, to: split || !target ? { kind: "new" } : { kind: "log", id: target.id } }],
          }, before),
        );
        const switchedOff = source.private === true && toggle === false;
        const hidden = hiddenPhotos(after);
        for (const id of hiddenPhotos(before)) {
          const cleared = clear.includes(id) || (switchedOff && own.some((p) => p.id === id));
          if (!cleared) expect(hidden, id).toContain(id);
        }
      }),
    );
  });

  it("does not mark the photos of a log whose switch was turned off", () => {
    expect(keepPrivate(trip, edited("b", { private: false }))).toEqual(edited("b", { private: false }));
  });
});
