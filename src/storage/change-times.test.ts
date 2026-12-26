import fc from "fast-check";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { deviceRun, runDevices, tripCopy } from "../../tests/sync-copies";
import { changeTime, mergeTrip, type ChangeTime, type GroupId, type Log, type LogId, type Photo, type PhotoId, type PlaceId, type TripContents, type TripId } from "../domain";
import { mergeTripFiles, TripStore } from "./index";
import { readTripFile, writeTripFile, type TripFile } from "./trip-file";
import { fakeFolder, type Folder } from "./trip-store";

// The change times and removal records trip.json carries for sync (spec/trip-format.md,
// "trip.json", "Changing the format"; spec/features/sync.md, "Conflicts"), how each save stamps
// them against the version the edit started from, and how two copies' files are merged. Nothing
// of it is on screen yet.

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
const at = (minutes: number) => ({ instant: Date.UTC(2026, 9, 22, 4, 0) + minutes * 60_000, zone: plus9, zoneSource: "metadata" as const });
/** When the device's version was saved, with milliseconds, and a later moment edits are made at. */
const T0 = Date.UTC(2026, 10, 1, 9, 30, 15) + 123;
const NOW = T0 + 3_600_000;
const t = (ms: number): ChangeTime => changeTime(ms);

const photo = (id: string, logId: string, minutes: number, hashDigit: string, stamp = T0): Photo => ({
  id: id as PhotoId,
  tripId,
  logId: logId as LogId,
  contentHash: hashDigit.repeat(64),
  time: at(minutes),
  timeSource: "metadata",
  coords: { kind: "absent" },
  changedAt: t(stamp),
});
const log = (id: string, minutes: number, extra: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: at(minutes), createdAt: T0, changedAt: t(T0), ...extra });

/** A trip as saved at T0, every item stamped, with records of a log and a photo deleted before. */
const stamped: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: plus9, changedAt: t(T0) },
  places: [{ id: "park" as PlaceId, tripId, lat: 34.685, lng: 135.843, name: "Nara Park", source: "search", changedAt: t(T0) }],
  logs: [log("a", 0, { placeId: "park" as PlaceId }), log("b", 60), log("c", 300, { timeSetByUser: true })],
  photos: [photo("p1", "a", 0, "1"), photo("p2", "b", 60, "2")],
  groups: [{ id: "G" as GroupId, tripId, name: "Tōdai-ji", logIds: ["a", "b"] as LogId[], changedAt: t(T0) }],
  removed: [
    { kind: "log", id: "gone", at: t(T0 - 5000) },
    { kind: "photo", id: "gone-photo", at: t(T0 - 5000) },
  ],
};
const stampedFile: TripFile = { contents: stamped, unknown: new Map() };

/** Contents with no change time anywhere and no removal records, as an older app wrote them. */
function unstamped(c: TripContents): TripContents {
  const strip = <T extends { changedAt?: ChangeTime }>(item: T): T => {
    const copy = { ...item };
    delete copy.changedAt;
    return copy;
  };
  const rest = { ...c };
  delete rest.removed;
  return { ...rest, trip: strip(c.trip), places: c.places.map(strip), logs: c.logs.map(strip), photos: c.photos.map(strip), ...(c.groups && { groups: c.groups.map(strip) }) };
}

type Json = Record<string, unknown>;
const first = (json: Json, list: string) => (json[list] as Json[])[0] ?? {};
const isoInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Writes the stamped trip, lets `edit` change the JSON, and reads it back. */
function roundTrip(edit: (json: Json) => void = () => undefined) {
  const json = JSON.parse(writeTripFile(stampedFile)) as Json;
  edit(json);
  return readTripFile(JSON.stringify(json));
}

const ok = <T extends { ok: boolean }>(result: T | undefined) => {
  if (!result?.ok) throw new Error(`not read: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
};

describe("trip.json's change times and removal records", () => {
  it("reads back the change times and removal records it wrote", () => {
    expect(roundTrip()).toEqual({ ok: true, file: stampedFile });
  });

  // spec/trip-format.md, "trip.json": "An instant is an ISO 8601 UTC time".
  it("writes each change time and removal time as an ISO 8601 UTC instant", () => {
    const json = JSON.parse(writeTripFile(stampedFile)) as Json;
    const written = [
      (json.trip as Json).changedAt,
      first(json, "places").changedAt,
      first(json, "logs").changedAt,
      first(json, "photos").changedAt,
      first(json, "groups").changedAt,
      first(json, "removed").at,
    ];
    for (const value of written) {
      expect(value).toMatch(isoInstant);
    }
    expect(Date.parse((json.trip as Json).changedAt as string)).toBe(T0);
    expect(Date.parse(first(json, "removed").at as string)).toBe(T0 - 5000);
    expect(first(json, "removed")).toMatchObject({ kind: "log", id: "gone" });
  });

  // spec/trip-format.md, "Changing the format": fields it does not know are kept "at any depth".
  it("keeps fields it does not know inside a removal record", () => {
    const read = ok(
      roundTrip((j) => {
        Object.assign(first(j, "removed"), { device: { name: "phone", seen: [1, 2] }, note: "by hand" });
      }),
    );
    const again = JSON.parse(writeTripFile(read.file)) as Json;
    expect((again.removed as Json[]).find((r) => r.id === "gone")).toMatchObject({ device: { name: "phone", seen: [1, 2] }, note: "by hand" });
  });

  it("keeps a removal record of a kind it does not know, as written", () => {
    const album = { kind: "album", id: "album-1", at: "2026-11-01T00:00:00Z", by: { app: "newer" } };
    const read = ok(roundTrip((j) => (j.removed as Json[]).push(album)));
    expect((read.file.contents.removed ?? []).map((r) => r.id)).not.toContain("album-1");
    const again = JSON.parse(writeTripFile(read.file)) as Json;
    expect(again.removed as Json[]).toContainEqual(album);
  });

  it.each<[string, (json: Json) => void, string]>([
    ["a trip change time that is not an instant", (j) => Object.assign(j.trip as Json, { changedAt: "yesterday" }), "trip.changedAt"],
    ["a place change time without Z", (j) => Object.assign(first(j, "places"), { changedAt: "2026-11-01T09:30:15" }), "places[0].changedAt"],
    ["a log change time that is a number", (j) => Object.assign(first(j, "logs"), { changedAt: 1_793_000_000_000 }), "logs[0].changedAt"],
    ["a photo change time that is not a date", (j) => Object.assign(first(j, "photos"), { changedAt: "2026-13-45T00:00:00Z" }), "photos[0].changedAt"],
    ["a group change time that is empty", (j) => Object.assign(first(j, "groups"), { changedAt: "" }), "groups[0].changedAt"],
    ["a removal time that is not an instant", (j) => Object.assign(first(j, "removed"), { at: "soon" }), "removed[0].at"],
    ["a removal record without a time", (j) => delete first(j, "removed").at, "removed[0].at"],
    ["a removal record without an identifier", (j) => delete first(j, "removed").id, "removed[0].id"],
    ["a removal record whose kind is not text", (j) => Object.assign(first(j, "removed"), { kind: 4 }), "removed[0].kind"],
    ["removal records that are not a list", (j) => (j.removed = { log: "gone" }), "removed"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const result = roundTrip(edit);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });

  // spec/trip-format.md, "Changing the format": "Adding a field does not change the version", and
  // a missing optional field reads as absent: an older file's items read as never changed.
  it("reads a file with no change times and no removal records as before", () => {
    const old = unstamped(stamped);
    const text = writeTripFile({ contents: old, unknown: new Map() });
    expect(text).not.toContain("changedAt");
    expect(text).not.toContain('"removed"');
    expect(readTripFile(text)).toEqual({ ok: true, file: { contents: old, unknown: new Map() } });
  });
});

/** A store whose clock reads `clock.now`, holding the stamped trip. */
async function storeHolding(contents: TripContents = stamped, folder: Folder = fakeFolder()) {
  const clock = { now: T0 };
  const store = new TripStore(folder, { now: () => clock.now });
  await store.save({ contents, unknown: new Map() }, undefined);
  return { store, clock, folder };
}
const loaded = async (store: TripStore) => ok(await store.load(tripId)).file.contents;
const logOf = (c: TripContents, id: string) => c.logs.find((l) => l.id === id);
const photoOf = (c: TripContents, id: string) => c.photos.find((p) => p.id === id);
const newRemovals = (c: TripContents) => (c.removed ?? []).filter((r) => !(stamped.removed ?? []).some((s) => s.kind === r.kind && s.id === r.id));

describe("TripStore's saves, stamping against the version the edit started from", () => {
  // A trip's first save has no earlier version: everything in it is new.
  it("stamps every item of a trip saved with no earlier version with the store's clock", async () => {
    const { store } = await storeHolding(unstamped(stamped));
    const saved = await loaded(store);
    expect(saved.trip.changedAt).toBe(T0);
    expect([...saved.places, ...saved.logs, ...saved.photos, ...(saved.groups ?? [])].map((i) => i.changedAt)).toEqual(Array(7).fill(T0));
  });

  it("stamps what save changed against the base it is given, and keeps the rest", async () => {
    const { store, clock } = await storeHolding();
    const base = await loaded(store);
    clock.now = NOW;
    const after = { ...base, logs: base.logs.map((l) => (l.id === "b" ? { ...l, description: "Lanterns" } : l)) };
    await store.save({ contents: after, unknown: new Map() }, base);
    const saved = await loaded(store);
    expect(logOf(saved, "b")?.changedAt).toBe(NOW);
    expect(logOf(saved, "a")?.changedAt).toBe(T0);
    expect(saved.trip.changedAt).toBe(T0);
  });

  // Each save stamps against the caller's base, not the file on disk, so two edits started from
  // one version never read each other's additions as deletions.
  it("writes no removal records for two saves started from one base", async () => {
    const { store, clock } = await storeHolding();
    const base = await loaded(store);
    clock.now = NOW;
    const added = { ...base, logs: [...base.logs, { id: "d" as LogId, tripId, time: at(400), createdAt: NOW, timeSetByUser: true as const }] };
    await store.save({ contents: added, unknown: new Map() }, base);
    clock.now = NOW + 1000;
    const renamed = { ...base, trip: { ...base.trip, name: "Nihon" } };
    await store.save({ contents: renamed, unknown: new Map() }, base);
    expect(newRemovals(await loaded(store))).toEqual([]);
  });

  it("records what saveRemovingPhotos removed at the store's clock", async () => {
    const { store, clock } = await storeHolding();
    const base = await loaded(store);
    clock.now = NOW;
    const p2 = photoOf(base, "p2");
    if (!p2) throw new Error("no photo p2");
    const after = { ...base, logs: base.logs.filter((l) => l.id !== "b"), photos: base.photos.filter((p) => p.id !== "p2") };
    await store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [p2], base);
    const saved = await loaded(store);
    expect(newRemovals(saved)).toEqual(
      expect.arrayContaining([
        { kind: "log", id: "b", at: NOW },
        { kind: "photo", id: "p2", at: NOW },
      ]),
    );
    expect(logOf(saved, "a")?.changedAt).toBe(T0);
  });

  it("stamps the photos saveWithPhotoTimes changed and keeps the rest", async () => {
    const { store, clock } = await storeHolding();
    const base = await loaded(store);
    clock.now = NOW;
    const after = {
      ...base,
      trip: { ...base.trip, cameraClocks: [{ camera: "SONY ILCE-6000", offsetMinutes: 60 }] },
      photos: base.photos.map((p) => (p.id === "p1" ? { ...p, camera: "SONY ILCE-6000", time: { ...p.time, instant: p.time.instant + 3_600_000 } } : p)),
    };
    await store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, ["p1" as PhotoId], (copy) => Promise.resolve(copy), base);
    const saved = await loaded(store);
    expect(photoOf(saved, "p1")?.changedAt).toBe(NOW);
    expect(photoOf(saved, "p2")?.changedAt).toBe(T0);
    expect(saved.trip.changedAt).toBe(NOW);
  });

  // spec/features/sync.md, "Conflicts": "an import that adds photos to a log changes that log". An
  // import saves through save, against the version it started from (src/ui/run-import.ts).
  it("stamps a log an import adds a photo to, even when the log's time and to-do list stay", async () => {
    const { store, clock } = await storeHolding();
    const base = await loaded(store);
    clock.now = NOW;
    const added: Photo = { ...photo("photo-333333333333", "a", 10, "3"), tripId };
    delete added.changedAt;
    await store.save({ contents: { ...base, photos: [...base.photos, added] }, unknown: new Map() }, base);
    const saved = await loaded(store);
    expect(logOf(saved, "a")).toMatchObject({ time: logOf(base, "a")?.time, changedAt: NOW });
    expect(logOf(saved, "a")?.todo).toBeUndefined();
    expect(photoOf(saved, "photo-333333333333")?.changedAt).toBe(NOW);
  });

  it("stamps the trip when rename gives it a new name", async () => {
    const { store, clock } = await storeHolding();
    clock.now = NOW;
    await store.rename(tripId, "Nihon");
    const saved = await loaded(store);
    expect(saved.trip).toMatchObject({ name: "Nihon", changedAt: NOW });
    expect(logOf(saved, "a")?.changedAt).toBe(T0);
  });

  it("stamps a trip create makes", async () => {
    const store = new TripStore(fakeFolder(), { now: () => NOW });
    await store.create({ id: tripId, name: "Japan", homeZone: plus9 });
    expect((await loaded(store)).trip.changedAt).toBe(NOW);
  });
});

// ---- importing an archive ----

/** A zip of the trip's folder holding only trip.json, as `exportArchive` writes it for a trip with no photos. */
const archiveOf = (contents: TripContents, unknown = new Map<string, Json>()) =>
  new Blob([new Uint8Array(zipSync({ [`${contents.trip.id}/trip.json`]: strToU8(writeTripFile({ contents, unknown })) }, { level: 0 }))]);

async function readOk(store: TripStore, zip: Blob) {
  const read = await store.readArchive(zip);
  if (!read.ok) throw new Error(`refused: ${read.detail}`);
  return read;
}

/** The device's trip with no photos, so its archive needs no photo files. */
const device: TripContents = { ...stamped, photos: [], removed: [] };
/** The archive: an older export of the trip, edited elsewhere: log a described, log b gone, log d added, all stamped long ago. */
const OLD = T0 - 86_400_000;
const archived: TripContents = {
  ...device,
  logs: [
    log("a", 0, { placeId: "park" as PlaceId, description: "Deer", changedAt: t(OLD) }),
    log("c", 300, { timeSetByUser: true }),
    log("d", 400, { timeSetByUser: true, changedAt: t(OLD) }),
  ],
  groups: [],
};

// The user's "Replace" still holds after the next sync: it is stamped as an edit of the device's
// version (written into spec/trip-format.md, "Replacing").
describe("TripStore.importArchive, stamping", () => {
  it("stamps a replace as an edit of the device's version", async () => {
    const { store, clock } = await storeHolding(device);
    clock.now = NOW;
    await store.importArchive(await readOk(store, archiveOf(archived)), "replace");
    const saved = await loaded(store);
    expect(logOf(saved, "a")).toMatchObject({ description: "Deer", changedAt: NOW });
    expect(logOf(saved, "d")?.changedAt).toBe(NOW);
    expect(logOf(saved, "c")?.changedAt).toBe(T0);
    expect(saved.places[0]?.changedAt).toBe(T0);
    expect(saved.removed ?? []).toEqual(
      expect.arrayContaining([
        { kind: "log", id: "b", at: NOW },
      ]),
    );
  });

  it.each<[string, (folder: Folder) => Promise<void>]>([
    ["cannot be read", (folder) => folder.write("trip-1/trip.json", new Blob(["{ not json"]))],
    ["is a folder a stopped import left", (folder) => folder.write("trip-1/photos/2026-10-22_13-00-00_aaaaaaaaaaaa.jpg", new Blob(["half"]))],
  ])("stamps every item of a replace when the device's trip %s", async (_, leave) => {
    const folder = fakeFolder();
    await leave(folder);
    const store = new TripStore(folder, { now: () => NOW });
    await store.importArchive(await readOk(store, archiveOf(archived)), "replace");
    const saved = await loaded(store);
    expect(saved.trip.changedAt).toBe(NOW);
    expect([...saved.places, ...saved.logs].map((i) => i.changedAt)).toEqual(Array(4).fill(NOW));
  });

  it("keeps the archive's stamps for a trip the device does not hold", async () => {
    const store = new TripStore(fakeFolder(), { now: () => NOW });
    await store.importArchive(await readOk(store, archiveOf(archived)), "new");
    const saved = await loaded(store);
    expect(logOf(saved, "a")?.changedAt).toBe(OLD);
    expect(logOf(saved, "c")?.changedAt).toBe(T0);
  });

  it("keeps the archive's stamps on the items of a copy", async () => {
    const { store } = await storeHolding(device);
    const copyId = "trip-2" as TripId;
    await store.importArchive(await readOk(store, archiveOf(archived)), "copy", copyId);
    const copy = ok(await store.load(copyId)).file.contents;
    expect(logOf(copy, "a")?.changedAt).toBe(OLD);
    expect(logOf(copy, "d")?.changedAt).toBe(OLD);
  });
});

// ---- merging two copies' files ----

/** The stamped trip as a file read from disk, its JSON given unknown fields marked with `mark`. */
function fileWith(contents: TripContents, mark: string, unknownRemovals: Json[] = []): TripFile {
  const json = JSON.parse(writeTripFile({ contents, unknown: new Map() })) as Json;
  json.note = mark;
  Object.assign(json.trip as Json, { note: mark });
  for (const clock of ((json.trip as Json).cameraClocks as Json[] | undefined) ?? []) clock.note = mark;
  for (const l of json.logs as Json[]) Object.assign(l, { note: mark, time: { ...(l.time as Json), note: mark } });
  for (const p of json.places as Json[]) p.note = mark;
  for (const p of (json.photos as Json[] | undefined) ?? []) Object.assign(p, { note: mark, coords: { ...(p.coords as Json), note: mark } });
  for (const g of (json.groups as Json[] | undefined) ?? []) g.note = mark;
  for (const r of (json.removed as Json[] | undefined) ?? []) r.note = mark;
  if (unknownRemovals.length > 0) json.removed = [...((json.removed as Json[] | undefined) ?? []), ...unknownRemovals];
  return ok(readTripFile(JSON.stringify(json))).file;
}

// spec/trip-format.md, "Changing the format": an older app's fields survive a newer one's save; the
// same holds across a merge. Each item's unknown fields come from the copy whose item won; the
// file's own and the trip's come from the copy whose trip won.
describe("mergeTripFiles", () => {
  const cameraClocks = [{ camera: "SONY ILCE-6000", offsetMinutes: 60 }];
  const x: TripContents = {
    ...device,
    trip: { ...device.trip, cameraClocks, changedAt: t(NOW) },
    places: device.places.map((p) => ({ ...p, changedAt: t(T0 - 1) })),
    logs: [...device.logs.map((l) => (l.id === "a" ? { ...l, description: "Deer", changedAt: t(NOW) } : l)), log("x-only", 500, { timeSetByUser: true })],
  };
  const y: TripContents = {
    ...device,
    trip: { ...device.trip, cameraClocks, name: "Nihon", changedAt: t(NOW - 1000) },
    places: device.places.map((p) => ({ ...p, name: "Deer Park", changedAt: t(NOW) })),
    logs: device.logs.map((l) => (l.id === "a" ? { ...l, description: "Bowing", changedAt: t(NOW - 1000) } : l)),
  };

  it("keeps each item's unknown fields from the copy whose item won, whichever copy is first", () => {
    for (const merged of [mergeTripFiles(fileWith(x, "x"), fileWith(y, "y")), mergeTripFiles(fileWith(y, "y"), fileWith(x, "x"))]) {
      const json = JSON.parse(writeTripFile(merged)) as Json;
      const logA = (json.logs as Json[]).find((l) => l.id === "a");
      expect(logA).toMatchObject({ description: "Deer", note: "x", time: { note: "x" } });
      expect((json.logs as Json[]).find((l) => l.id === "x-only")).toMatchObject({ note: "x" });
      expect(first(json, "places")).toMatchObject({ name: "Deer Park", note: "y" });
    }
  });

  it("keeps the file's and the trip's unknown fields from the copy whose trip won, whichever copy is first", () => {
    for (const merged of [mergeTripFiles(fileWith(x, "x"), fileWith(y, "y")), mergeTripFiles(fileWith(y, "y"), fileWith(x, "x"))]) {
      const json = JSON.parse(writeTripFile(merged)) as Json;
      expect(json.note).toBe("x");
      expect(json.trip).toMatchObject({ name: "Japan", note: "x" });
      expect(((json.trip as Json).cameraClocks as Json[])[0]).toMatchObject({ note: "x" });
    }
  });

  it("writes the same file whichever copy is first", () => {
    expect(writeTripFile(mergeTripFiles(fileWith(x, "x"), fileWith(y, "y")))).toBe(writeTripFile(mergeTripFiles(fileWith(y, "y"), fileWith(x, "x"))));
  });

  // The stamped trip, with photos, a group and removal records: x locates photo p1 later than y,
  // y renames group G later than x, and y deleted log "gone" again after x's record of it.
  const px: TripContents = {
    ...stamped,
    photos: stamped.photos.map((p) => (p.id === "p1" ? { ...p, coords: { kind: "present", lat: 34.689, lng: 135.84 }, changedAt: t(NOW) } : p)),
    groups: (stamped.groups ?? []).map((g) => ({ ...g, name: "Nara", changedAt: t(NOW - 1000) })),
  };
  const py: TripContents = {
    ...stamped,
    photos: stamped.photos.map((p) => (p.id === "p1" ? { ...p, changedAt: t(NOW - 1000) } : p)),
    groups: (stamped.groups ?? []).map((g) => ({ ...g, name: "Temples", changedAt: t(NOW) })),
    removed: [{ kind: "log", id: "gone", at: t(T0 - 1000) }],
  };
  const both = () => [mergeTripFiles(fileWith(px, "x"), fileWith(py, "y")), mergeTripFiles(fileWith(py, "y"), fileWith(px, "x"))].map((m) => JSON.parse(writeTripFile(m)) as Json);

  it("keeps a photo's and a group's unknown fields from the copy whose item won, whichever copy is first", () => {
    for (const json of both()) {
      expect((json.photos as Json[]).find((p) => p.id === "p1")).toMatchObject({ note: "x", coords: { kind: "present", note: "x" } });
      expect((json.groups as Json[]).find((g) => g.id === "G")).toMatchObject({ name: "Temples", note: "y" });
    }
  });

  it("keeps a removal record's unknown fields from the later record, whichever copy is first", () => {
    for (const json of both()) {
      const removed = json.removed as Json[];
      expect(removed.filter((r) => r.kind === "log" && r.id === "gone")).toEqual([expect.objectContaining({ at: new Date(T0 - 1000).toISOString(), note: "y" })]);
      // Only x holds the record of photo "gone-photo".
      expect(removed.find((r) => r.kind === "photo" && r.id === "gone-photo")).toMatchObject({ note: "x" });
    }
  });

  // spec/trip-format.md, "trip.json": "A record of a kind the app does not know is kept as it is."
  it("keeps removal records of a kind it does not know, the later of each kind and identifier", () => {
    const early = { kind: "album", id: "album-1", at: "2026-11-01T00:00:00Z", by: "x" };
    const late = { kind: "album", id: "album-1", at: "2026-11-02T00:00:00Z", by: "y" };
    const other = { kind: "album", id: "album-2", at: "2026-10-30T00:00:00Z", by: "y" };
    const sameIdOtherKind = { kind: "map", id: "album-1", at: "2026-10-01T00:00:00Z", by: "x" };
    const fx = fileWith(px, "x", [early, sameIdOtherKind]);
    const fy = fileWith(py, "y", [late, other]);
    for (const merged of [mergeTripFiles(fx, fy), mergeTripFiles(fy, fx)]) {
      const unknownKinds = ((JSON.parse(writeTripFile(merged)) as Json).removed as Json[]).filter((r) => r.kind === "album" || r.kind === "map");
      expect(unknownKinds).toHaveLength(3);
      expect(unknownKinds).toEqual(expect.arrayContaining([late, other, sameIdOtherKind]));
    }
  });
});

// spec/trip-format.md, "Changing the format": every trip.json read is checked. A merge must never
// make a trip that fails the check, or the next device to read it would refuse the trip.
describe("every merge result", () => {
  const passes = (merged: TripContents) => {
    const read = readTripFile(writeTripFile({ contents: merged, unknown: new Map() }));
    expect(read.ok ? "" : read.detail).toBe("");
  };

  it("passes trip.json's check when written and read back, for any two copies", () => {
    fc.assert(fc.property(tripCopy(), tripCopy(), (a, b) => {
        passes(mergeTrip(a, b));
      }));
  });

  it("passes trip.json's check when written and read back, through edits and syncs across three devices", () => {
    fc.assert(
      fc.property(deviceRun, (run) => {
        for (const merged of runDevices(run).merges) passes(merged);
      }),
      { numRuns: 100 },
    );
  });
});
