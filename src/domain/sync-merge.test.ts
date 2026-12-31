import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical, correctionOf, deviceRun, onCameraClock, runDevices, tripCopy } from "../../tests/sync-copies";
import {
  changeTime,
  chosenCover,
  correctClock,
  importPhotos,
  mergeTrip,
  stampChanges,
  type ChangeTime,
  type Group,
  type GroupId,
  type LocalTime,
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

// Sync's rule, last edit wins per item: spec/features/sync.md, "Conflicts". Each save stamps what
// it changed against the version the edit started from (stampChanges), and two copies of a trip are
// brought into agreement item by item (mergeTrip). The properties are those of
// spec/implementation-guidelines.md, "Properties" ("Sync merge"). Nothing of it is on screen yet.

const tripId = "trip-1" as TripId;
const plus9: Zone = { kind: "offset", minutes: 540 };
const at = (minutes: number): LocalTime => ({ instant: Date.UTC(2026, 9, 22, 0, 0) + minutes * 60_000, zone: plus9, zoneSource: "metadata" });

/** When the base was saved, and a later moment the edits under test are made at. */
const T0 = Date.UTC(2026, 10, 1, 9, 0);
const NOW = T0 + 3_600_000;
const t = (ms: number): ChangeTime => changeTime(ms);

const place = (id: string, extra: Partial<Place> = {}): Place => ({ id: id as PlaceId, tripId, lat: 34.685, lng: 135.843, source: "search", changedAt: t(T0), ...extra });
const log = (id: string, minutes: number, extra: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: at(minutes), createdAt: T0, changedAt: t(T0), ...extra });
const photo = (id: string, logId: string, minutes: number, hashDigit: string): Photo => ({
  id: id as PhotoId,
  tripId,
  logId: logId as LogId,
  contentHash: hashDigit.repeat(64),
  time: at(minutes),
  timeSource: "metadata",
  coords: { kind: "absent" },
  changedAt: t(T0),
});
const group = (id: string, name: string, logIds: string[], extra: Partial<Group> = {}): Group => ({ id: id as GroupId, tripId, name, logIds: logIds as LogId[], changedAt: t(T0), ...extra });

/**
 * A trip saved at T0: Nara Park (named) and an unnamed place owed a lookup; logs a, b, c with
 * photos, d and e written by hand; group G over a, b and c, group H over d and e.
 */
const base: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: plus9, changedAt: t(T0) },
  places: [place("park", { name: "Nara Park" }), place("temple", { source: "inferred", lookUp: true })],
  logs: [
    log("a", 0, { placeId: "park" as PlaceId }),
    log("b", 60, { placeId: "temple" as PlaceId }),
    log("c", 120),
    log("d", 300, { timeSetByUser: true }),
    log("e", 360, { timeSetByUser: true }),
  ],
  photos: [photo("p1", "a", 0, "1"), photo("p2", "a", 5, "2"), photo("p3", "b", 60, "3"), photo("p4", "c", 120, "4")],
  groups: [group("G", "Tōdai-ji", ["a", "b", "c"]), group("H", "Kasuga", ["d", "e"])],
};

/** An item as an edit makes it, before any stamp. */
function fresh<T extends { changedAt?: ChangeTime }>(item: T): T {
  const copy = { ...item };
  delete copy.changedAt;
  return copy;
}

const placeOf = (c: TripContents, id: string) => c.places.find((p) => p.id === id);
const logOf = (c: TripContents, id: string) => c.logs.find((l) => l.id === id);
const photoOf = (c: TripContents, id: string) => c.photos.find((p) => p.id === id);
const groupOf = (c: TripContents, id: string) => (c.groups ?? []).find((g) => g.id === id);
const removalsOf = (c: TripContents) => c.removed ?? [];
const without = (c: TripContents, logId: string): TripContents => ({ ...c, logs: c.logs.filter((l) => l.id !== logId), photos: c.photos.filter((p) => p.logId !== logId) });
const renamedPlace = (c: TripContents, id: string, name: string): TripContents => ({ ...c, places: c.places.map((p) => (p.id === id ? { ...p, name } : p)) });
const describedLog = (c: TripContents, id: string, description: string): TripContents => ({ ...c, logs: c.logs.map((l) => (l.id === id ? { ...l, description } : l)) });
const movedPhoto = (c: TripContents, id: string, to: string): TripContents => ({ ...c, photos: c.photos.map((p) => (p.id === id ? { ...p, logId: to as LogId } : p)) });

describe("stampChanges", () => {
  it("keeps the stamp of every item the edit did not change", () => {
    const stamped = stampChanges(base, renamedPlace(base, "park", "Deer Park"), NOW);
    expect(stamped.trip.changedAt).toBe(T0);
    expect(placeOf(stamped, "temple")?.changedAt).toBe(T0);
    expect(stamped.logs.map((l) => l.changedAt)).toEqual(base.logs.map(() => T0));
    expect(stamped.photos.map((p) => p.changedAt)).toEqual(base.photos.map(() => T0));
    expect((stamped.groups ?? []).map((g) => g.changedAt)).toEqual([T0, T0]);
    expect(removalsOf(stamped)).toEqual([]);
  });

  it("stamps a changed item with the time of the change", () => {
    const stamped = stampChanges(base, renamedPlace(base, "park", "Deer Park"), NOW);
    expect(placeOf(stamped, "park")).toMatchObject({ name: "Deer Park", changedAt: NOW });
  });

  it("stamps an item the edit adds", () => {
    const added = { ...base, logs: [...base.logs, { id: "f" as LogId, tripId, time: at(400), createdAt: NOW, timeSetByUser: true as const }] };
    expect(logOf(stampChanges(base, added, NOW), "f")?.changedAt).toBe(NOW);
  });

  it("stamps every item of a trip that has no earlier version", () => {
    const unstamped: TripContents = {
      trip: fresh(base.trip),
      places: [fresh(place("park"))],
      logs: [fresh(log("a", 0, { placeId: "park" as PlaceId }))],
      photos: [fresh(photo("p1", "a", 0, "1"))],
    };
    const stamped = stampChanges(undefined, unstamped, NOW);
    expect(stamped.trip.changedAt).toBe(NOW);
    expect(stamped.places.map((p) => p.changedAt)).toEqual([NOW]);
    expect(stamped.logs.map((l) => l.changedAt)).toEqual([NOW]);
    expect(stamped.photos.map((p) => p.changedAt)).toEqual([NOW]);
    expect(removalsOf(stamped)).toEqual([]);
  });

  // A device whose clock is behind must still move an edited item past the version it edited.
  it("stamps just after the item's last change when the device's clock is behind", () => {
    const behind = T0 - 3_600_000;
    expect(placeOf(stampChanges(base, renamedPlace(base, "park", "Deer Park"), behind), "park")?.changedAt).toBe(T0 + 1);
  });

  it("records a removed item, by kind and id, at the time of the change", () => {
    const stamped = stampChanges(base, { ...base, logs: base.logs.filter((l) => l.id !== "d") }, NOW);
    expect(removalsOf(stamped)).toContainEqual({ kind: "log", id: "d", at: NOW });
  });

  it("records a removal just after the item's last change when the device's clock is behind", () => {
    const stamped = stampChanges(base, { ...base, logs: base.logs.filter((l) => l.id !== "d") }, T0 - 3_600_000);
    expect(removalsOf(stamped)).toContainEqual({ kind: "log", id: "d", at: T0 + 1 });
  });

  it("records each photo and the emptied place a deleted log takes with it", () => {
    const after = { ...without(base, "a"), places: base.places.filter((p) => p.id !== "park") };
    const removals = removalsOf(stampChanges(base, after, NOW));
    expect(removals).toEqual(
      expect.arrayContaining([
        { kind: "log", id: "a", at: NOW },
        { kind: "photo", id: "p1", at: NOW },
        { kind: "photo", id: "p2", at: NOW },
        { kind: "place", id: "park", at: NOW },
      ]),
    );
  });

  it.each<[string, (c: TripContents) => TripContents]>([
    ["name", (c) => ({ ...c, trip: { ...c.trip, name: "Nihon" } })],
    ["home zone", (c) => ({ ...c, trip: { ...c.trip, homeZone: { kind: "iana", name: "Asia/Tokyo" } } })],
    ["gap", (c) => ({ ...c, trip: { ...c.trip, unplacedGapMinutes: 0 } })],
  ])("stamps the trip itself when its %s changes, and nothing else", (_, edit) => {
    const stamped = stampChanges(base, edit(base), NOW);
    expect(stamped.trip.changedAt).toBe(NOW);
    expect(stamped.logs.every((l) => l.changedAt === T0)).toBe(true);
  });

  // A points-of-interest lookup answering is the app filling in, not the user: it never overrides
  // a name given on another device.
  it("does not count names a lookup found as an edit of the place", () => {
    const candidates = [{ name: "Tōdai-ji", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W1" }];
    const answered = { ...base, places: [place("park", { name: "Nara Park" }), place("temple", { source: "inferred", candidates })] };
    expect(placeOf(stampChanges(base, answered, NOW), "temple")?.changedAt).toBe(T0);
  });

  // spec/features/sync.md, "Conflicts": "moving photos changes those photos and the logs they leave and join".
  it("stamps a moved photo and both the log it leaves and the log it joins", () => {
    const stamped = stampChanges(base, movedPhoto(base, "p2", "b"), NOW);
    expect(photoOf(stamped, "p2")?.changedAt).toBe(NOW);
    expect(logOf(stamped, "a")?.changedAt).toBe(NOW);
    expect(logOf(stamped, "b")?.changedAt).toBe(NOW);
    expect(photoOf(stamped, "p1")?.changedAt).toBe(T0);
    expect(logOf(stamped, "c")?.changedAt).toBe(T0);
  });

  it("does not stamp a photo's log when only the photo's own fields change", () => {
    const located = { ...base, photos: base.photos.map((p) => (p.id === "p3" ? { ...p, coords: { kind: "present" as const, lat: 34.689, lng: 135.84 } } : p)) };
    const stamped = stampChanges(base, located, NOW);
    expect(photoOf(stamped, "p3")?.changedAt).toBe(NOW);
    expect(logOf(stamped, "b")?.changedAt).toBe(T0);
  });

  // spec/features/sync.md, "Conflicts": a group's recorded stops change when a recorded stop leaves.
  it.each<[string, string[]]>([
    ["still listing it", ["a", "b", "c"]],
    ["no longer listing it", ["a", "b"]],
  ])("stamps a group when one of its listed logs leaves, the edit %s", (_, listed) => {
    const after = { ...without(base, "c"), groups: (base.groups ?? []).map((g) => (g.id === "G" ? { ...g, logIds: listed as LogId[] } : g)) };
    expect(groupOf(stampChanges(base, after, NOW), "G")?.changedAt).toBe(NOW);
  });

  it("stamps a group the user renamed, and records one the user ungrouped", () => {
    const renamed = stampChanges(base, { ...base, groups: (base.groups ?? []).map((g) => (g.id === "G" ? { ...g, name: "Nara temples" } : g)) }, NOW);
    expect(groupOf(renamed, "G")?.changedAt).toBe(NOW);
    const ungrouped = stampChanges(base, { ...base, groups: (base.groups ?? []).filter((g) => g.id !== "G") }, NOW);
    expect(removalsOf(ungrouped)).toContainEqual({ kind: "group", id: "G", at: NOW });
  });

  // spec/trip-format.md, "A group is read from its stops": a listed log the trip no longer has is
  // dropped at the next save, and that is not an edit of the group.
  it("does not stamp a group for a listed log that was already gone before the edit", () => {
    const stale = { ...base, groups: (base.groups ?? []).map((g) => (g.id === "G" ? { ...g, logIds: [...g.logIds, "gone" as LogId] } : g)) };
    const after = { ...stale, trip: { ...stale.trip, name: "Nihon" }, groups: base.groups };
    expect(groupOf(stampChanges(stale, after, NOW), "G")?.changedAt).toBe(T0);
  });

  // spec/trip-format.md, "A group is read from its stops": a group with fewer than two listed logs
  // the trip still has, or with no name, is dropped, and dropping is not an edit (sync.md, "Conflicts").
  // Stamping only stamps: a group the edit still holds stays, unstamped, for the save to drop.
  it.each<[string, (c: TripContents) => TripContents, boolean]>([
    ["left with one listed log, still in the edit", (c) => without(c, "d"), true],
    ["left with one listed log, gone from the edit", (c) => ({ ...without(c, "d"), groups: (c.groups ?? []).filter((g) => g.id !== "H") }), false],
    ["with no name", (c) => ({ ...c, groups: (c.groups ?? []).map((g) => (g.id === "H" ? { ...g, name: "" } : g)) }), true],
  ])("does not stamp or record a group dropped for being %s", (_, edit, inEdit) => {
    const stamped = stampChanges(base, edit(base), NOW);
    expect(removalsOf(stamped).filter((r) => r.kind === "group")).toEqual([]);
    expect(groupOf(stamped, "H")?.changedAt).toBe(inEdit ? T0 : undefined);
    if (!inEdit) expect(groupOf(stamped, "H")).toBeUndefined();
  });

  // spec/features/sync.md, "Conflicts": "A log joining a group's span changes neither the log nor the group".
  it("does not stamp a group when a log comes to lie inside its span", () => {
    const joined = { ...base, logs: [...base.logs, fresh(log("f", 30, { timeSetByUser: true }))] };
    const stamped = stampChanges(base, joined, NOW);
    expect(groupOf(stamped, "G")?.changedAt).toBe(T0);
    expect(logOf(stamped, "f")?.changedAt).toBe(NOW);
  });
});

describe("mergeTrip", () => {
  /** The base with every edit stamped as one device would save it. */
  const edited = (edit: (c: TripContents) => TripContents, now: number) => stampChanges(base, edit(base), now);

  it("keeps the later change of an item, whichever copy is first", () => {
    const early = edited((c) => renamedPlace(c, "park", "Deer Park"), NOW);
    const late = edited((c) => renamedPlace(c, "park", "Nara-kōen"), NOW + 1000);
    expect(placeOf(mergeTrip(early, late), "park")?.name).toBe("Nara-kōen");
    expect(placeOf(mergeTrip(late, early), "park")?.name).toBe("Nara-kōen");
  });

  it("keeps the edits each copy made to different items", () => {
    const x = edited((c) => renamedPlace(c, "park", "Deer Park"), NOW);
    const y = edited((c) => describedLog(c, "a", "Deer bowing"), NOW + 1000);
    const merged = mergeTrip(x, y);
    expect(placeOf(merged, "park")?.name).toBe("Deer Park");
    expect(logOf(merged, "a")?.description).toBe("Deer bowing");
  });

  // spec/features/sync.md, "Conflicts": "Two devices adding different logs to the same trip both keep their logs."
  it("keeps the logs each copy added", () => {
    const add = (id: string) => (c: TripContents) => ({ ...c, logs: [...c.logs, fresh(log(id, 400, { timeSetByUser: true }))] });
    const merged = mergeTrip(edited(add("x1"), NOW), edited(add("y1"), NOW + 5));
    expect(merged.logs.map((l) => l.id)).toEqual(expect.arrayContaining(["x1", "y1"]));
  });

  it("removes an item deleted after the other copy's last edit of it", () => {
    const edit = edited((c) => describedLog(c, "d", "Lanterns"), NOW);
    const del = edited((c) => without(c, "d"), NOW + 1000);
    expect(logOf(mergeTrip(edit, del), "d")).toBeUndefined();
    expect(logOf(mergeTrip(del, edit), "d")).toBeUndefined();
  });

  it("keeps an item edited after the other copy deleted it", () => {
    const del = edited((c) => without(c, "d"), NOW);
    const edit = edited((c) => describedLog(c, "d", "Lanterns"), NOW + 1000);
    expect(logOf(mergeTrip(edit, del), "d")?.description).toBe("Lanterns");
    expect(logOf(mergeTrip(del, edit), "d")?.description).toBe("Lanterns");
  });

  // A tie between an edit and a delete goes to the delete (written into sync.md, "Conflicts").
  it("removes an item edited at the very time the other copy deleted it", () => {
    const edit = edited((c) => describedLog(c, "d", "Lanterns"), NOW);
    const del = edited((c) => without(c, "d"), NOW);
    expect(logOf(mergeTrip(edit, del), "d")).toBeUndefined();
    expect(logOf(mergeTrip(del, edit), "d")).toBeUndefined();
  });

  // spec/features/sync.md, "Conflicts": "an import on one device that only adds logs never overrides a rename on another".
  it("keeps a group's rename on one device when another only added logs inside its span", () => {
    const renamed = edited((c) => ({ ...c, groups: (c.groups ?? []).map((g) => (g.id === "G" ? { ...g, name: "Nara temples" } : g)) }), NOW);
    const imported = edited(
      (c) => ({
        ...c,
        logs: [...c.logs, fresh(log("f", 30))],
        photos: [...c.photos, fresh(photo("p9", "f", 30, "9"))],
      }),
      NOW + 60_000,
    );
    for (const merged of [mergeTrip(renamed, imported), mergeTrip(imported, renamed)]) {
      expect(groupOf(merged, "G")?.name).toBe("Nara temples");
      expect(logOf(merged, "f")).toBeDefined();
    }
  });

  // A photo moved into a log after another device deleted that log stamps the log it joins, so the
  // log and the photo are kept (sync.md, "Conflicts").
  it("keeps a deleted log and the photo moved into it later on another device", () => {
    const del = edited((c) => without(c, "c"), NOW);
    const moved = edited((c) => movedPhoto(c, "p2", "c"), NOW + 1000);
    for (const merged of [mergeTrip(del, moved), mergeTrip(moved, del)]) {
      expect(logOf(merged, "c")).toBeDefined();
      expect(photoOf(merged, "p2")?.logId).toBe("c");
    }
  });

  // The user's later choice of place wins: a place a surviving log points at is kept whatever its
  // removal record says (spec/concepts.md, "Invariants": a value the user set is never re-inferred).
  it("keeps a place a surviving log points at, despite the place's removal record", () => {
    const del = edited((c) => ({ ...without(c, "a"), places: c.places.filter((p) => p.id !== "park") }), NOW + 1000);
    const placed = edited((c) => ({ ...c, logs: c.logs.map((l) => (l.id === "c" ? { ...l, placeId: "park" as PlaceId, placeSetByUser: true as const } : l)) }), NOW);
    for (const merged of [mergeTrip(del, placed), mergeTrip(placed, del)]) {
      expect(logOf(merged, "c")?.placeId).toBe("park");
      expect(placeOf(merged, "park")?.name).toBe("Nara Park");
      expect(logOf(merged, "a")).toBeUndefined();
    }
  });

  // A photo belongs to exactly one log (spec/concepts.md, "Invariants"); editing a photo does not
  // stamp its log, so a later edit of the photo does not keep a deleted log.
  it("removes a photo whose log is gone, even one edited after the delete", () => {
    const del = edited((c) => without(c, "c"), NOW);
    const located = edited((c) => ({ ...c, photos: c.photos.map((p) => (p.id === "p4" ? { ...p, coords: { kind: "present" as const, lat: 34.68, lng: 135.84 } } : p)) }), NOW + 1000);
    for (const merged of [mergeTrip(del, located), mergeTrip(located, del)]) {
      expect(logOf(merged, "c")).toBeUndefined();
      expect(photoOf(merged, "p4")).toBeUndefined();
    }
  });

  // spec/trip-format.md, "trip.json": no two photo records of a trip share one content hash.
  it("keeps the later of two photo records of one file, and the log left without photos", () => {
    const addCopy = (logId: string, photoId: string) => (c: TripContents) => ({
      ...c,
      logs: [...c.logs, fresh(log(logId, 500))],
      photos: [...c.photos, fresh(photo(photoId, logId, 500, "8"))],
    });
    const x = edited(addCopy("x1", "px"), NOW);
    const y = edited(addCopy("y1", "py"), NOW + 1000);
    for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
      expect(merged.photos.filter((p) => p.contentHash === "8".repeat(64)).map((p) => p.id)).toEqual(["py"]);
      expect(logOf(merged, "x1")).toBeDefined();
    }
  });

  it("tells removal records apart by kind as well as id", () => {
    const shared: TripContents = { ...base, places: [...base.places, place("same", { name: "Kasuga" })], logs: [...base.logs, log("same", 420, { timeSetByUser: true })] };
    const del = stampChanges(shared, { ...shared, logs: shared.logs.filter((l) => l.id !== "same") }, NOW + 1000);
    const renamed = stampChanges(shared, renamedPlace(shared, "same", "Kasuga-taisha"), NOW);
    for (const merged of [mergeTrip(del, renamed), mergeTrip(renamed, del)]) {
      expect(logOf(merged, "same")).toBeUndefined();
      expect(placeOf(merged, "same")?.name).toBe("Kasuga-taisha");
    }
  });

  it("keeps the latest removal record of each kind and id from both copies", () => {
    const x: TripContents = { ...base, removed: [{ kind: "log", id: "old", at: t(T0 - 2000) }, { kind: "place", id: "old", at: t(T0 - 500) }] };
    const y: TripContents = { ...base, removed: [{ kind: "log", id: "old", at: t(T0 - 1000) }] };
    for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
      expect(canonical(merged).removed).toEqual([
        { kind: "log", id: "old", at: T0 - 1000 },
        { kind: "place", id: "old", at: T0 - 500 },
      ]);
    }
  });

  // PM answer to "A log's derived time under sync" (recorded in sync.md, "Conflicts"): after a
  // merge, a log whose time the user did not set takes its earliest photo's time.
  it("gives a log the user did not time its earliest photo's time after a merge", () => {
    const moved = edited((c) => {
      const m = movedPhoto(c, "p1", "b");
      return { ...m, logs: m.logs.map((l) => (l.id === "b" ? { ...l, time: at(0) } : l.id === "a" ? { ...l, time: at(5) } : l)) };
    }, NOW);
    const described = edited((c) => describedLog(c, "b", "Great Buddha"), NOW + 1000);
    for (const merged of [mergeTrip(moved, described), mergeTrip(described, moved)]) {
      expect(logOf(merged, "b")?.description).toBe("Great Buddha");
      expect(photoOf(merged, "p1")?.logId).toBe("b");
      expect(logOf(merged, "b")?.time.instant).toBe(at(0).instant);
    }
  });

  it("keeps the time the user set on a log after a merge", () => {
    const moved = edited((c) => {
      const m = movedPhoto(c, "p1", "b");
      return { ...m, logs: m.logs.map((l) => (l.id === "b" ? { ...l, time: at(0) } : l.id === "a" ? { ...l, time: at(5) } : l)) };
    }, NOW);
    const timed = edited((c) => ({ ...c, logs: c.logs.map((l) => (l.id === "b" ? { ...l, time: at(90), timeSetByUser: true as const } : l)) }), NOW + 1000);
    for (const merged of [mergeTrip(moved, timed), mergeTrip(timed, moved)]) {
      expect(photoOf(merged, "p1")?.logId).toBe("b");
      expect(logOf(merged, "b")?.time.instant).toBe(at(90).instant);
    }
  });

  // User decision: trips made apart are never merged.
  it("refuses to merge two different trips", () => {
    const other = { ...base, trip: { ...base.trip, id: "trip-2" as TripId } };
    expect(() => mergeTrip(base, other)).toThrow();
  });
});

// ---- gaps the coverage audit found (spec/features/sync.md, "Conflicts") ----

/** A photo as an import adds it: no stamp yet, its id from its file's hash. */
const imported = (hashDigit: string, logId: string, minutes: number, timeSource: Photo["timeSource"] = "metadata"): Photo => ({
  ...fresh(photo(`photo-${hashDigit.repeat(12)}`, logId, minutes, hashDigit)),
  timeSource,
});
const withPhoto = (c: TripContents, p: Photo): TripContents => ({ ...c, photos: [...c.photos, p] });
const retimed = (c: TripContents, id: string, minutes: number, todo?: Log["todo"]): TripContents => ({
  ...c,
  logs: c.logs.map((l) => {
    if (l.id !== id) return l;
    const next: Log = { ...l, time: at(minutes) };
    delete next.todo;
    return todo && todo.length > 0 ? { ...next, todo } : next;
  }),
});
const hasTimeReason = (l: Log | undefined) => (l?.todo ?? []).includes("time-from-file");

/**
 * Whether a log whose time follows its photos is on the to-do list for "time may be wrong", by the
 * rule editing uses (spec/features/timeline.md, "Editing a log"): exactly when its earliest photo's
 * time came from the file.
 */
function timeMayBeWrong(c: TripContents, logId: string): boolean {
  const mine = c.photos.filter((p) => p.logId === logId).sort((x, y) => x.time.instant - y.time.instant);
  return mine[0]?.timeSource === "file";
}

describe("an import that adds photos to a log", () => {
  // spec/features/sync.md, "Conflicts": "an import that adds photos to a log changes that log".
  // Photo p9 is later than log a's earliest photo, so the log's time and to-do list stay as they were.
  const added = (c: TripContents) => withPhoto(c, imported("9", "a", 10));

  it("stamps the log even when its time and its to-do list do not change", () => {
    const stamped = stampChanges(base, added(base), NOW);
    expect(logOf(stamped, "a")?.time).toEqual(logOf(base, "a")?.time);
    expect(logOf(stamped, "a")?.todo).toEqual(logOf(base, "a")?.todo);
    expect(logOf(stamped, "a")?.changedAt).toBe(NOW);
  });

  // "so photos just imported are never lost to a delete made before the import".
  it("keeps the log and the photo it imported when another copy deleted the log before", () => {
    const del = stampChanges(base, without(base, "a"), NOW - 60_000);
    const imp = stampChanges(base, added(base), NOW);
    for (const merged of [mergeTrip(del, imp), mergeTrip(imp, del)]) {
      expect(logOf(merged, "a")).toBeDefined();
      expect(photoOf(merged, "photo-999999999999")?.logId).toBe("a");
    }
  });
});

// spec/concepts.md, "Invariants": "A deleted photo is not remembered by imports: importing it again
// adds it as new." The same file has the same id, so it meets its own removal record.
describe("an item added again after its removal record", () => {
  const RECORDED = T0 + 5000;
  const behind = T0 - 3_600_000;
  const photoId = "photo-777777777777";
  const recordedPhoto: TripContents = { ...base, removed: [{ kind: "photo", id: photoId, at: t(RECORDED) }] };
  const recordedLog: TripContents = { ...base, removed: [{ kind: "log", id: "f", at: t(RECORDED) }] };
  const againPhoto = (c: TripContents) => withPhoto(c, imported("7", "c", 130));
  const againLog = (c: TripContents) => ({ ...c, logs: [...c.logs, fresh(log("f", 400, { timeSetByUser: true }))] });

  it("stamps a photo imported again later than its removal record, even when the device's clock is behind it", () => {
    const stamped = stampChanges(recordedPhoto, againPhoto(recordedPhoto), behind);
    expect(photoOf(stamped, photoId)?.changedAt).toBeGreaterThan(RECORDED);
  });

  it("keeps a photo imported again when merged with a copy holding its removal record", () => {
    const again = stampChanges(recordedPhoto, againPhoto(recordedPhoto), behind);
    for (const merged of [mergeTrip(again, recordedPhoto), mergeTrip(recordedPhoto, again)]) {
      expect(photoOf(merged, photoId)?.logId).toBe("c");
    }
  });

  it("stamps a log added again later than its removal record, even when the device's clock is behind it", () => {
    const stamped = stampChanges(recordedLog, againLog(recordedLog), behind);
    expect(logOf(stamped, "f")?.changedAt).toBeGreaterThan(RECORDED);
  });

  it("keeps a log added again when merged with a copy holding its removal record", () => {
    const again = stampChanges(recordedLog, againLog(recordedLog), behind);
    for (const merged of [mergeTrip(again, recordedLog), mergeTrip(recordedLog, again)]) {
      expect(logOf(merged, "f")).toBeDefined();
    }
  });
});

// spec/features/sync.md, "Conflicts": "a log merged into another and edited later on another device
// comes back without its photos."
it("brings back a log merged away and edited later elsewhere without its photos, which stay where they joined", () => {
  // Device A merges b into a: b is deleted and its photo p3 moves to a.
  const mergedLogs = stampChanges(base, { ...movedPhoto(base, "p3", "a"), logs: base.logs.filter((l) => l.id !== "b") }, NOW);
  // Device B, apart, describes b later.
  const describedLater = stampChanges(base, describedLog(base, "b", "Great Buddha"), NOW + 1000);
  for (const merged of [mergeTrip(mergedLogs, describedLater), mergeTrip(describedLater, mergedLogs)]) {
    expect(logOf(merged, "b")?.description).toBe("Great Buddha");
    expect(merged.photos.filter((p) => p.logId === "b")).toEqual([]);
    expect(photoOf(merged, "p3")?.logId).toBe("a");
  }
});

// spec/features/sync.md, "Conflicts": a log whose time the user did not set takes the time its
// photos give it, "and is on the to-do list for 'time may be wrong' exactly when that time comes
// from a file" (timeline.md, "Editing a log").
describe("a merge that gives a log the time of its photos", () => {
  it("puts the log on the to-do list when its new earliest photo's time is from the file", () => {
    // Device X imports into b a photo with only a file time, earlier than b's photo p3.
    const x = stampChanges(base, retimed(withPhoto(base, imported("6", "b", 55, "file")), "b", 55, ["time-from-file"]), NOW);
    // Device Y, apart, describes b later, so its b, timed by p3 and not on the list, wins.
    const y = stampChanges(base, describedLog(base, "b", "Great Buddha"), NOW + 1000);
    for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
      const b = logOf(merged, "b");
      expect(b?.description).toBe("Great Buddha");
      expect(b?.time.instant).toBe(at(55).instant);
      expect(timeMayBeWrong(merged, "b")).toBe(true);
      expect(hasTimeReason(b)).toBe(true);
    }
  });

  it("takes the log off the to-do list when its earliest photo's time is no longer from the file", () => {
    // b holds p3 and an earlier photo with only a file time, so b is on the list, beside another reason.
    const filed = imported("6", "b", 55, "file");
    const start = stampChanges(undefined, retimed(withPhoto(base, filed), "b", 55, ["time-from-file", "other"]), T0);
    // Device X removes that photo alone: b follows p3 again and leaves the list for it.
    const x = stampChanges(start, retimed({ ...start, photos: start.photos.filter((p) => p.id !== filed.id) }, "b", 60, ["other"]), NOW);
    // Device Y, apart, describes b later, so its b, still on the list, wins.
    const y = stampChanges(start, describedLog(start, "b", "Great Buddha"), NOW + 1000);
    for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
      const b = logOf(merged, "b");
      expect(b?.description).toBe("Great Buddha");
      expect(photoOf(merged, filed.id)).toBeUndefined();
      expect(b?.time.instant).toBe(at(60).instant);
      expect(timeMayBeWrong(merged, "b")).toBe(false);
      expect(b?.todo ?? []).toEqual(["other"]);
    }
  });
});

// spec/trip-format.md, "trip.json": a change time absent in older files "reads as never changed",
// so any stamped version of the item is later.
describe("a stamped item against the same item unstamped", () => {
  const unstampedItem = (c: TripContents, kind: string, id: string): TripContents => ({
    ...c,
    trip: kind === "trip" ? fresh(c.trip) : c.trip,
    places: c.places.map((p) => (kind === "place" && p.id === id ? fresh(p) : p)),
    logs: c.logs.map((l) => (kind === "log" && l.id === id ? fresh(l) : l)),
    photos: c.photos.map((p) => (kind === "photo" && p.id === id ? fresh(p) : p)),
    groups: (c.groups ?? []).map((g) => (kind === "group" && g.id === id ? fresh(g) : g)),
  });
  it.each<[string, string, (c: TripContents) => TripContents, (c: TripContents) => unknown, unknown]>([
    ["trip", "trip-1", (c) => ({ ...c, trip: { ...c.trip, name: "Nihon" } }), (c) => c.trip.name, "Nihon"],
    ["place", "park", (c) => renamedPlace(c, "park", "Deer Park"), (c) => placeOf(c, "park")?.name, "Deer Park"],
    ["log", "d", (c) => describedLog(c, "d", "Lanterns"), (c) => logOf(c, "d")?.description, "Lanterns"],
    ["photo", "p3", (c) => ({ ...c, photos: c.photos.map((p) => (p.id === "p3" ? { ...p, coords: { kind: "present" as const, lat: 34.689, lng: 135.84 } } : p)) }), (c) => photoOf(c, "p3")?.coords.kind, "present"],
    ["group", "H", (c) => ({ ...c, groups: (c.groups ?? []).map((g) => (g.id === "H" ? { ...g, name: "Kasuga-taisha" } : g)) }), (c) => groupOf(c, "H")?.name, "Kasuga-taisha"],
  ])("keeps the stamped %s, whichever copy is first", (kind, id, edit, read, expected) => {
    const stamped = stampChanges(base, edit(base), NOW);
    const older = unstampedItem(base, kind, id);
    for (const merged of [mergeTrip(stamped, older), mergeTrip(older, stamped)]) {
      expect(read(merged)).toBe(expected);
    }
  });
});

describe("mergeTrip, for every pair of copies", () => {
  it("changes nothing when a copy is merged with itself", () => {
    fc.assert(
      fc.property(tripCopy(), (a) => {
        expect(canonical(mergeTrip(a, a))).toEqual(canonical(a));
      }),
    );
  });

  it("gives the same trip whichever copy comes first", () => {
    fc.assert(
      fc.property(tripCopy(), tripCopy(), (a, b) => {
        expect(canonical(mergeTrip(a, b))).toEqual(canonical(mergeTrip(b, a)));
      }),
    );
  });

  it("refuses copies of two different trips", () => {
    const id = fc.stringMatching(/^[A-Za-z0-9_-]{1,12}$/);
    fc.assert(
      fc.property(
        fc.tuple(id, id).filter(([x, y]) => x !== y),
        ([x, y]) => {
          const a = { ...base, trip: { ...base.trip, id: x as TripId } };
          const b = { ...base, trip: { ...base.trip, id: y as TripId } };
          expect(() => mergeTrip(a, b)).toThrow();
        },
      ),
    );
  });

  // spec/features/sync.md, "Conflicts": "Deletions win over edits made before the deletion and lose
  // to edits made after it"; a tie goes to the delete.
  it("lets a delete beat edits made up to its time and lose to edits made after", () => {
    // Items no other rule keeps or removes: a place no log is at, a log with no photos and in no
    // group, a photo whose log both copies keep, a group whose logs both copies keep.
    const rest: TripContents = {
      ...base,
      places: [...base.places, place("lone", { name: "Isuien" })],
      logs: [...base.logs, log("k", 420, { timeSetByUser: true })],
      photos: [...base.photos, photo("p5", "b", 61, "5")],
    };
    const items = [
      { kind: "place" as const, id: "lone", drop: (c: TripContents) => ({ ...c, places: c.places.filter((p) => p.id !== "lone") }), find: (c: TripContents) => placeOf(c, "lone") },
      { kind: "log" as const, id: "k", drop: (c: TripContents) => ({ ...c, logs: c.logs.filter((l) => l.id !== "k") }), find: (c: TripContents) => logOf(c, "k") },
      { kind: "photo" as const, id: "p5", drop: (c: TripContents) => ({ ...c, photos: c.photos.filter((p) => p.id !== "p5") }), find: (c: TripContents) => photoOf(c, "p5") },
      { kind: "group" as const, id: "H", drop: (c: TripContents) => ({ ...c, groups: (c.groups ?? []).filter((g) => g.id !== "H") }), find: (c: TripContents) => groupOf(c, "H") },
    ];
    fc.assert(
      fc.property(fc.constantFrom(...items), fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 4 }), (item, editedAt, deletedAt) => {
        const stampItem = <T extends { id: string }>(xs: T[]) => xs.map((x) => (x.id === item.id ? { ...x, changedAt: t(T0 + editedAt * 1000) } : x));
        const kept: TripContents = {
          ...rest,
          places: item.kind === "place" ? stampItem(rest.places) : rest.places,
          logs: item.kind === "log" ? stampItem(rest.logs) : rest.logs,
          photos: item.kind === "photo" ? stampItem(rest.photos) : rest.photos,
          groups: item.kind === "group" ? stampItem(rest.groups ?? []) : rest.groups,
        };
        const deleted: TripContents = { ...item.drop(rest), removed: [{ kind: item.kind, id: item.id, at: t(T0 + deletedAt * 1000) }] };
        for (const merged of [mergeTrip(kept, deleted), mergeTrip(deleted, kept)]) {
          expect(item.find(merged) !== undefined).toBe(editedAt > deletedAt);
        }
      }),
    );
  });

  // spec/implementation-guidelines.md, "Properties": any sequence of edits, deletes and syncs across
  // several devices, some offline, ends with every device in the same state once all have synced.
  it("brings three devices with skewed clocks to one trip once all have synced", () => {
    fc.assert(
      fc.property(deviceRun, (run) => {
        const [first, ...others] = runDevices(run).devices.map(canonical);
        for (const other of others) expect(other).toEqual(first);
      }),
      { numRuns: 200 },
    );
  });
});

// ---- a camera's clock correction under sync ----
// spec/features/photo-import.md, "Correcting a camera's clock"; spec/trip-format.md, "trip.json"
// (photos, cameraClocks); spec/features/sync.md, "Conflicts"; spec/open-questions.md, "A clock
// correction under sync". Each camera's entry carries its own change time and merges per camera;
// each photo on its camera's clock records the correction applied to its time (`clockApplied`, in
// whole minutes, as `offsetMinutes`), and a merge moves a photo whose recorded correction is not its
// camera's merged one by the difference, as part of keeping the trip whole: no edit, no stamp.

const SONY = "SONY ILCE-6000";
const CANON = "Canon EOS R5";
const atPark = { kind: "present", lat: 34.685, lng: 135.843 } as const;
const elsewhere = { kind: "present", lat: 34.689, lng: 135.84 } as const;

/** A photo with coordinates of its own, so a correction moves its time and never its log. */
const shot = (id: string, logId: string, minutes: number, hashDigit: string, extra: Partial<Photo> = {}): Photo => ({ ...photo(id, logId, minutes, hashDigit), coords: atPark, ...extra });

/**
 * A trip saved at T0. The SONY was never corrected: x1 in log a with the phone's n1 (no camera),
 * x2 and x4 in log c, xf in log f with a time from the file. The Canon was corrected by −30: y1 in
 * log b, whose time the user set.
 */
const clockBase: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: plus9, changedAt: t(T0), cameraClocks: [{ camera: CANON, offsetMinutes: -30, changedAt: t(T0) }] },
  places: [place("park", { name: "Nara Park" })],
  logs: [log("a", 0, { placeId: "park" as PlaceId }), log("b", 100, { timeSetByUser: true }), log("c", 200), log("f", 400, { todo: ["time-from-file"] })],
  photos: [
    shot("x1", "a", 0, "1", { camera: SONY, clockApplied: 0 }),
    shot("n1", "a", 30, "2"),
    shot("y1", "b", 110, "3", { camera: CANON, clockApplied: -30 }),
    shot("x2", "c", 200, "4", { camera: SONY, clockApplied: 0 }),
    shot("x4", "c", 215, "5", { camera: SONY, clockApplied: 0 }),
    shot("xf", "f", 400, "6", { camera: SONY, timeSource: "file" }),
  ],
};
const SONY_IDS = ["x1", "x2", "x4"];

/** Device A's copy: it corrects the SONY by `minutes` at `now`, saved as the app saves it. */
const corrected = (minutes: number, now: number, from: TripContents = clockBase) => stampChanges(from, correctClock(from, SONY, minutes, now), now);
/** Device B's copy: `edit` saved at `now`. */
const editedAt = (edit: (c: TripContents) => TripContents, now: number) => stampChanges(clockBase, edit(clockBase), now);
const bothOrders = (x: TripContents, y: TripContents) => [mergeTrip(x, y), mergeTrip(y, x)];
const timeOf = (c: TripContents, id: string) => photoOf(c, id)?.time.instant;
const clockOf = (c: TripContents, camera: string) => c.trip.cameraClocks?.find((k) => k.camera === camera);
/** A log's time is its earliest photo's: what a log the user did not time takes. */
const earliestOf = (c: TripContents, logId: string) => Math.min(...c.photos.filter((p) => p.logId === logId).map((p) => p.time.instant));
/** A log as an edit of its photos leaves it: its earliest photo's time, when the user did not set one. */
const followingPhotos = (c: TripContents, logId: string): TripContents => ({ ...c, logs: c.logs.map((l) => (l.id === logId && !l.timeSetByUser ? { ...l, time: { ...l.time, instant: earliestOf(c, logId) } } : l)) });
const atMinute = (m: number) => at(m).instant;

describe("a camera's clock correction, saved", () => {
  it("records on each photo it moves the correction now applied to its time", () => {
    const after = correctClock(clockBase, SONY, 60, NOW);
    for (const id of SONY_IDS) expect(photoOf(after, id)?.clockApplied, id).toBe(60);
    expect(photoOf(correctClock(after, SONY, 90, NOW), "x1")).toMatchObject({ time: { instant: atMinute(90) }, clockApplied: 90 });
  });

  it("stamps the camera's entry and every photo it moves with the time of the correction", () => {
    const stamped = corrected(60, NOW);
    expect(clockOf(stamped, SONY)).toEqual({ camera: SONY, offsetMinutes: 60, changedAt: NOW });
    for (const id of SONY_IDS) expect(photoOf(stamped, id), id).toMatchObject({ clockApplied: 60, changedAt: NOW });
  });

  it("stamps neither the trip, nor another camera's entry, nor a photo it does not move", () => {
    const stamped = corrected(60, NOW);
    expect(stamped.trip.changedAt).toBe(T0);
    expect(clockOf(stamped, CANON)).toEqual({ camera: CANON, offsetMinutes: -30, changedAt: T0 });
    for (const id of ["n1", "y1", "xf"]) expect(photoOf(stamped, id)?.changedAt, id).toBe(T0);
    expect(logOf(stamped, "b")?.changedAt).toBe(T0);
    expect(removalsOf(stamped)).toEqual([]);
  });

  // spec/features/photo-import.md, "The to-do list's 'Camera clock may be wrong' group": "Clock is
  // right" records a correction of none.
  it("stamps the camera's entry but no photo when the clock is said to be right", () => {
    const stamped = corrected(0, NOW);
    expect(clockOf(stamped, SONY)).toEqual({ camera: SONY, offsetMinutes: 0, changedAt: NOW });
    expect(stamped.photos.map((p) => p.changedAt)).toEqual(clockBase.photos.map(() => T0));
  });

  it("stamps the camera's entry just after its last change when the device's clock is behind", () => {
    const once = corrected(60, NOW);
    const again = corrected(90, NOW - 2 * 3_600_000, once);
    expect(clockOf(again, SONY)).toMatchObject({ offsetMinutes: 90, changedAt: NOW + 1 });
  });

  it("gives no correction to a photo with no camera or with a time from the file, and moves neither", () => {
    const after = correctClock(clockBase, SONY, 60, NOW);
    for (const id of ["n1", "xf"]) {
      expect(photoOf(after, id), id).not.toHaveProperty("clockApplied");
      expect(timeOf(after, id), id).toBe(timeOf(clockBase, id));
    }
  });
});

describe("merging a camera's clock correction", () => {
  const LATER = NOW + 1000;
  const EARLIER = NOW - 1000;

  it("keeps each camera's latest correction, whichever device's trip wins", () => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => correctClock(c, CANON, 15, LATER), LATER);
    for (const merged of bothOrders(a, b)) {
      expect(clockOf(merged, SONY)).toEqual({ camera: SONY, offsetMinutes: 60, changedAt: NOW });
      expect(clockOf(merged, CANON)).toEqual({ camera: CANON, offsetMinutes: 15, changedAt: LATER });
      expect(timeOf(merged, "x1")).toBe(atMinute(60));
      // y1's clock showed 140; it was at −30 and is now at +15.
      expect(photoOf(merged, "y1")).toMatchObject({ time: { instant: atMinute(155) }, clockApplied: 15 });
    }
  });

  it.each([
    ["the other device's is later", LATER, 30],
    ["this device's is later", EARLIER, 60],
  ])("keeps the later of two corrections of one camera, every photo of it at that correction, when %s", (_, otherAt, expected) => {
    const a = corrected(60, NOW);
    const b = corrected(30, otherAt);
    for (const merged of bothOrders(a, b)) {
      expect(clockOf(merged, SONY)).toMatchObject({ offsetMinutes: expected });
      expect(photoOf(merged, "x1")).toMatchObject({ time: { instant: atMinute(expected) }, clockApplied: expected });
      expect(timeOf(merged, "x2")).toBe(atMinute(200 + expected));
      expect(timeOf(merged, "x4")).toBe(atMinute(215 + expected));
    }
  });

  // The trip's own change time no longer carries the cameras' corrections with it.
  it.each([
    ["after", LATER],
    ["before", EARLIER],
  ])("keeps a correction when another device renamed the trip %s it, in the same gap", (_, renamedAt) => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => ({ ...c, trip: { ...c.trip, name: "Nihon" } }), renamedAt);
    for (const merged of bothOrders(a, b)) {
      expect(merged.trip.name).toBe("Nihon");
      expect(clockOf(merged, SONY)).toMatchObject({ offsetMinutes: 60 });
      expect(clockOf(merged, CANON)).toMatchObject({ offsetMinutes: -30 });
      for (const [id, at0] of [["x1", 0], ["x2", 200], ["x4", 215]] as const) expect(timeOf(merged, id), id).toBe(atMinute(at0 + 60));
    }
  });

  it.each([
    ["after", LATER],
    ["before", EARLIER],
  ])("ends a photo moved to another log on the other device %s the correction at the corrected time", (_, movedAt) => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => followingPhotos(movedPhoto(c, "x2", "b"), "c"), movedAt);
    for (const merged of bothOrders(a, b)) {
      expect(photoOf(merged, "x2")).toMatchObject({ logId: movedAt > NOW ? "b" : "c", time: { instant: atMinute(260) }, clockApplied: 60 });
      expect(logOf(merged, "c")?.time.instant).toBe(earliestOf(merged, "c"));
      // Log b's time the user set.
      expect(logOf(merged, "b")?.time.instant).toBe(atMinute(100));
    }
  });

  it.each([
    ["after", LATER],
    ["before", EARLIER],
  ])("ends a photo edited on the other device %s the correction at the corrected time", (_, editedTime) => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => ({ ...c, photos: c.photos.map((p) => (p.id === "x2" ? { ...p, coords: elsewhere } : p)) }), editedTime);
    for (const merged of bothOrders(a, b)) {
      expect(photoOf(merged, "x2")).toMatchObject({ coords: editedTime > NOW ? elsewhere : atPark, time: { instant: atMinute(260) }, clockApplied: 60 });
    }
  });

  // spec/features/photo-import.md, "What a correction does": "later imports shift the camera's new
  // photos by it". Another device that has not seen the correction imports at the old one.
  it.each([
    ["after", LATER],
    ["before", EARLIER],
  ])("moves photos another device imported %s the correction, at the old one, by the new one", (_, importedAt) => {
    const a = corrected(60, NOW);
    // 14:00 on the SONY's clock, 300 minutes after the trip's first photo at 09:00 (+09:00).
    const reading = { contentHash: "7".repeat(64), capturedAt: { year: 2026, month: 10, day: 22, hour: 14, minute: 0, second: 0 }, offset: plus9, coords: elsewhere, modifiedAt: atMinute(300), camera: SONY };
    const b = editedAt((c) => importPhotos(c, [reading], importedAt).contents, importedAt);
    const x9 = b.photos.find((p) => p.contentHash === reading.contentHash);
    if (!x9) throw new Error("the import added no photo");
    expect(x9.time.instant).toBe(atMinute(300));
    for (const merged of bothOrders(a, b)) {
      const moved = photoOf(merged, x9.id);
      expect(moved).toMatchObject({ time: { instant: atMinute(360) }, clockApplied: 60 });
      expect(logOf(merged, x9.logId)?.time.instant).toBe(atMinute(360));
    }
  });

  it("never moves a photo with no camera or with a time from the file, nor gives it a correction", () => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => ({ ...c, photos: c.photos.map((p) => (p.id === "n1" || p.id === "xf" ? { ...p, coords: elsewhere } : p)) }), LATER);
    for (const merged of bothOrders(a, b)) {
      for (const id of ["n1", "xf"]) {
        expect(timeOf(merged, id), id).toBe(timeOf(clockBase, id));
        expect(photoOf(merged, id), id).not.toHaveProperty("clockApplied");
      }
    }
  });

  // spec/features/sync.md, "Conflicts": a log the user did not time takes the time its photos give
  // it, from their times once each is at its camera's correction.
  it("gives a log the user did not time its photos' time after they move to their camera's correction", () => {
    const a = corrected(60, NOW);
    // Log n holds a SONY photo at 300, at the old correction, and the phone's at 330: 300 first.
    const b = editedAt(
      (c) => ({
        ...c,
        logs: [...c.logs, fresh(log("n", 300))],
        photos: [...c.photos, fresh(shot("x9", "n", 300, "7", { camera: SONY, clockApplied: 0 })), fresh(shot("n2", "n", 330, "8"))],
      }),
      LATER,
    );
    for (const merged of bothOrders(a, b)) {
      expect(timeOf(merged, "x9")).toBe(atMinute(360));
      expect(logOf(merged, "n")?.time.instant).toBe(atMinute(330));
      expect(logOf(merged, "b")?.time.instant).toBe(atMinute(100));
    }
  });

  // spec/open-questions.md, "A clock correction under sync": the recorded limit.
  it("moves only the time of a photo another device placed by estimate at the old time", () => {
    const a = corrected(60, NOW);
    const estimated = fresh(shot("x9", "n", 300, "7", { camera: SONY, clockApplied: 0, coords: { kind: "absent" }, estimated: "neighbours" }));
    const b = editedAt((c) => ({ ...c, logs: [...c.logs, fresh(log("n", 300, { placeId: "park" as PlaceId }))], photos: [...c.photos, estimated] }), LATER);
    for (const merged of bothOrders(a, b)) {
      expect(photoOf(merged, "x9")).toMatchObject({ logId: "n", estimated: "neighbours", coords: { kind: "absent" }, time: { instant: atMinute(360) } });
      expect(logOf(merged, "n")?.placeId).toBe("park");
    }
  });

  it("leaves groups as they were when it moves their stops' times", () => {
    const grouped: TripContents = { ...clockBase, groups: [{ id: "g" as GroupId, tripId, name: "Temples", logIds: ["a", "c"] as LogId[], changedAt: t(T0) }] };
    const a = corrected(60, NOW, grouped);
    const b = stampChanges(grouped, { ...grouped, logs: [...grouped.logs, log("n", 300)], photos: [...grouped.photos, shot("x9", "n", 300, "7", { camera: SONY, clockApplied: 0 })] }, LATER);
    for (const merged of bothOrders(a, b)) {
      expect(timeOf(merged, "x9")).toBe(atMinute(360));
      expect(logOf(merged, "c")?.time.instant).toBe(atMinute(260));
      expect(merged.groups).toEqual(grouped.groups);
    }
  });

  it("stamps nothing when it moves a photo to its camera's correction", () => {
    const a = corrected(60, NOW);
    const b = editedAt((c) => ({ ...c, logs: [...c.logs, fresh(log("n", 300))], photos: [...c.photos, fresh(shot("x9", "n", 300, "7", { camera: SONY, clockApplied: 0 }))] }), LATER);
    for (const merged of bothOrders(a, b)) {
      expect(photoOf(merged, "x9")?.changedAt).toBe(LATER);
      expect(logOf(merged, "n")?.changedAt).toBe(LATER);
      expect(clockOf(merged, SONY)?.changedAt).toBe(NOW);
    }
  });
});

describe("mergeTrip and cameras' corrections, for every pair of copies", () => {
  /** The time a photo's own clock showed: its time less the correction applied to it. */
  const shown = (p: Photo) => p.time.instant - (p.clockApplied ?? 0) * 60_000;

  it("puts every photo on its camera's clock at its camera's merged correction, at the time its clock showed", () => {
    fc.assert(
      fc.property(tripCopy(), tripCopy(), (a, b) => {
        const merged = mergeTrip(a, b);
        for (const p of merged.photos.filter(onCameraClock)) {
          expect(p.clockApplied ?? 0).toBe(correctionOf(merged, p.camera));
          const versions = [photoOf(a, p.id), photoOf(b, p.id)].flatMap((v) => (v ? [shown(v)] : []));
          expect(versions).toContain(shown(p));
        }
      }),
    );
  });

  it("never moves, nor gives a correction to, a photo with no camera or with a time from the file", () => {
    fc.assert(
      fc.property(tripCopy(), tripCopy(), (a, b) => {
        const merged = mergeTrip(a, b);
        for (const p of merged.photos.filter((q) => !onCameraClock(q))) {
          expect(p).not.toHaveProperty("clockApplied");
          expect([photoOf(a, p.id)?.time.instant, photoOf(b, p.id)?.time.instant]).toContain(p.time.instant);
        }
      }),
    );
  });

  // Corrections are among the edits (tests/sync-copies.ts, "correct-clock"); every merge on the way
  // leaves each photo at its camera's correction and each log the user did not time at its photos' time.
  it("keeps the trip whole after every merge through edits, corrections and syncs across three devices", () => {
    fc.assert(
      fc.property(deviceRun, (run) => {
        for (const merged of runDevices(run).merges) {
          for (const p of merged.photos) {
            if (onCameraClock(p)) expect(p.clockApplied ?? 0).toBe(correctionOf(merged, p.camera));
            else expect(p).not.toHaveProperty("clockApplied");
          }
          for (const l of merged.logs) {
            if (l.timeSetByUser || !merged.photos.some((p) => p.logId === l.id)) continue;
            expect(l.time.instant).toBe(earliestOf(merged, l.id));
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

// spec/features/sync.md, "Conflicts": "choosing a log's cover, or going back to its automatic one,
// changes the log, and doing so for a group changes the group"; "A merge then keeps the trip whole":
// a cover naming a duplicate dropped follows the kept copy when it is in that log or group's stops.
describe("covers the user chose, merged", () => {
  const edited = (edit: (c: TripContents) => TripContents, now: number, from: TripContents = base) => stampChanges(from, edit(from), now);
  const coveredLog = (id: string, cover: string | undefined) => (c: TripContents): TripContents => ({
    ...c,
    logs: c.logs.map((l) => {
      if (l.id !== id) return l;
      const next = { ...l };
      if (cover === undefined) delete next.cover;
      else next.cover = cover as PhotoId;
      return next;
    }),
  });
  const coveredGroup = (id: string, cover: string) => (c: TripContents): TripContents => ({ ...c, groups: (c.groups ?? []).map((g) => (g.id === id ? { ...g, cover: cover as PhotoId } : g)) });

  it("stamps the log whose cover is chosen, and nothing else", () => {
    const stamped = edited(coveredLog("a", "p2"), NOW);
    expect(logOf(stamped, "a")).toMatchObject({ cover: "p2", changedAt: NOW });
    expect(stamped.logs.filter((l) => l.id !== "a").map((l) => l.changedAt)).toEqual(base.logs.filter((l) => l.id !== "a").map(() => T0));
    expect(stamped.photos.map((p) => p.changedAt)).toEqual(base.photos.map(() => T0));
    expect((stamped.groups ?? []).map((g) => g.changedAt)).toEqual([T0, T0]);
  });

  it("stamps the group whose cover is chosen, and no log", () => {
    const stamped = edited(coveredGroup("G", "p3"), NOW);
    expect(groupOf(stamped, "G")).toMatchObject({ cover: "p3", changedAt: NOW });
    expect(stamped.logs.map((l) => l.changedAt)).toEqual(base.logs.map(() => T0));
  });

  // Whole-item rule: the later edit of the log wins, its cover with it.
  it("keeps the cover of the later edit of a log, whichever copy is first", () => {
    const chosen = edited(coveredLog("a", "p2"), NOW + 1000);
    const described = edited((c) => describedLog(c, "a", "Deer bowing"), NOW);
    for (const merged of [mergeTrip(chosen, described), mergeTrip(described, chosen)]) {
      expect(logOf(merged, "a")?.cover).toBe("p2");
      expect(logOf(merged, "a")?.description).toBeUndefined();
    }
    const laterDescribed = edited((c) => describedLog(c, "a", "Deer bowing"), NOW + 2000);
    for (const merged of [mergeTrip(chosen, laterDescribed), mergeTrip(laterDescribed, chosen)]) {
      expect(logOf(merged, "a")?.cover).toBeUndefined();
    }
  });

  it("keeps going back to the automatic cover when it is the later edit", () => {
    const chosen = edited(coveredLog("a", "p2"), NOW);
    const automatic = edited(coveredLog("a", undefined), NOW + 1000, chosen);
    for (const merged of [mergeTrip(chosen, automatic), mergeTrip(automatic, chosen)]) expect(logOf(merged, "a")?.cover).toBeUndefined();
  });

  it("keeps a cover chosen on one device beside another device's edit of another item", () => {
    const x = edited(coveredLog("a", "p2"), NOW);
    const y = edited(coveredGroup("G", "p3"), NOW + 1000);
    const z = edited((c) => renamedPlace(c, "park", "Deer Park"), NOW + 2000);
    const merged = mergeTrip(mergeTrip(x, y), z);
    expect(chosenCover(merged, { log: "a" as LogId })).toBe("p2");
    expect(chosenCover(merged, { group: "G" as GroupId })).toBe("p3");
    expect(placeOf(merged, "park")?.name).toBe("Deer Park");
  });

  // sync.md, "Conflicts": "A cover dropped because its photo is no longer in its log or group is not an edit".
  it("reads a cover whose photo another device moved to another log as the automatic one", () => {
    const moved = edited((c) => movedPhoto(c, "p2", "b"), NOW);
    const chosen = edited(coveredLog("a", "p2"), NOW + 1000);
    for (const merged of [mergeTrip(moved, chosen), mergeTrip(chosen, moved)]) {
      expect(photoOf(merged, "p2")?.logId).toBe("b");
      expect(chosenCover(merged, { log: "a" as LogId })).toBeUndefined();
    }
  });

  describe("when both copies imported the same photo", () => {
    /** Log d, written by hand, gets the file of hash 8 as `photoId`. */
    const addCopy = (logId: string, photoId: string) => (c: TripContents): TripContents => ({ ...c, photos: [...c.photos, fresh(photo(photoId, logId, 300, "8"))] });

    it("makes a log's cover naming the copy dropped name the copy kept, in the same log, without an edit", () => {
      const xAdded = edited(addCopy("d", "px"), NOW);
      const x = edited(coveredLog("d", "px"), NOW + 2000, xAdded);
      const y = edited(addCopy("d", "py"), NOW + 1000);
      for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
        expect(merged.photos.filter((p) => p.contentHash === "8".repeat(64)).map((p) => p.id)).toEqual(["py"]);
        expect(logOf(merged, "d")?.cover).toBe("py");
        expect(logOf(merged, "d")?.changedAt).toBe(NOW + 2000);
      }
    });

    it("drops a log's cover naming the copy dropped when the copy kept is in another log", () => {
      const xAdded = edited(addCopy("d", "px"), NOW);
      const x = edited(coveredLog("d", "px"), NOW + 2000, xAdded);
      const y = edited(addCopy("e", "py"), NOW + 1000);
      for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
        expect(chosenCover(merged, { log: "d" as LogId })).toBeUndefined();
      }
    });

    it("makes a group's cover naming the copy dropped name the copy kept, in one of its stops", () => {
      const xAdded = edited(addCopy("d", "px"), NOW);
      const x = edited(coveredGroup("H", "px"), NOW + 2000, xAdded);
      const y = edited(addCopy("e", "py"), NOW + 1000);
      for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
        expect(groupOf(merged, "H")?.cover).toBe("py");
        expect(groupOf(merged, "H")?.changedAt).toBe(NOW + 2000);
      }
    });

    it("drops a group's cover naming the copy dropped when the copy kept is not in its stops", () => {
      const xAdded = edited(addCopy("d", "px"), NOW);
      const x = edited(coveredGroup("H", "px"), NOW + 2000, xAdded);
      const y = edited(addCopy("a", "py"), NOW + 1000);
      for (const merged of [mergeTrip(x, y), mergeTrip(y, x)]) {
        expect(chosenCover(merged, { group: "H" as GroupId })).toBeUndefined();
      }
    });
  });
});
