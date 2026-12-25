import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { changeTime, tripSummary, type KeptHistory, type LogId, type Photo, type PhotoId, type TripContents, type TripId } from "../domain";
import { writeTripFile } from "./trip-file";
import { TripStore, fakeFolder, type Folder } from "./trip-store";

// Recently deleted on the device: spec/features/trips.md, "Deleting a trip" and "Exporting a
// trip"; spec/trip-format.md, "Layout", "deleted.json", "Changing the format", "Replacing" and
// "Deleting"; spec/features/location-history.md, "Deleting the trip". A trip moved to Recently
// deleted stays in its folder, untouched, beside a deleted.json saying when it was deleted and
// restored; Delete now and the removal after 30 days are the removal for good (removeForGood).
// What a user sees of it is in tests/e2e/both-recently-deleted.spec.ts and
// tests/e2e/one-recently-deleted.spec.ts; the time rules are in src/domain/recently-deleted.test.ts.

const DAY = 86_400_000;
const t0 = Date.UTC(2026, 11, 1, 9, 0);
const iso = (ms: number) => new Date(ms).toISOString();

const tripId = "trip-1" as TripId;
const otherId = "trip-2" as TripId;
const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
};
const photoName = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
const contents: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: photo.time, createdAt: 0 }],
  photos: [photo],
};
const other: TripContents = { trip: { id: otherId, name: "Osaka", homeZone: { kind: "iana", name: "Asia/Tokyo" } }, places: [], logs: [], photos: [] };
const kept: KeptHistory = { days: [{ first: "2026-10-22", last: "2026-10-22" }], history: { stays: [], points: [] } };

/** A clock the test moves. */
function clock(start = t0) {
  let at = start;
  return { now: () => at, set: (ms: number) => { at = ms; } };
}

/** A store on `folder` holding Japan (with its photo's copy) and Osaka, reading time from `time`. */
async function storeWith(folder: Folder = fakeFolder(), time = clock()) {
  const store = new TripStore(folder, { now: time.now });
  await store.save({ contents, unknown: new Map() }, undefined);
  await store.savePhoto(photo, new Blob(["jpeg"]));
  await store.save({ contents: other, unknown: new Map() }, undefined);
  return { folder, store, time };
}

const text = async (folder: Folder, path: string) => (await folder.read(path))?.text();
const bytes = async (folder: Folder, path: string) => {
  const blob = await folder.read(path);
  return blob && new Uint8Array(await blob.arrayBuffer());
};
const deletedJson = async (folder: Folder, id: string) => JSON.parse((await text(folder, `${id}/deleted.json`)) ?? "null") as Record<string, unknown> | null;
const listedIds = async (store: TripStore) => (await store.list()).map((t) => t.id).sort();
const binnedIds = async (store: TripStore) => (await store.recentlyDeleted()).map((t) => t.id).sort();

/** A folder that records each write and remove, and fails the ones `fail` picks as a broken disk would. */
function recorded(inner: Folder = fakeFolder(), fail: { write?: (path: string) => "throw" | "empty-then-throw" | undefined; remove?: string } = {}) {
  const ops: string[] = [];
  const folder: Folder = {
    list: (dir) => inner.list(dir),
    read: (path) => inner.read(path),
    rename: (from, to) => inner.rename(from, to),
    async write(path, data) {
      ops.push(`write ${path}`);
      const how = fail.write?.(path);
      if (how === "empty-then-throw") await inner.write(path, new Blob([]));
      if (how) throw new Error("The disk is full (test)");
      await inner.write(path, data);
    },
    async remove(path) {
      ops.push(`remove ${path}`);
      if (path === fail.remove) throw new Error("The folder could not be removed (test)");
      await inner.remove(path);
    },
  };
  return { folder, ops };
}

// ---- Moving to Recently deleted and restoring (trips.md, "Deleting a trip").

describe("TripStore.moveToRecentlyDeleted", () => {
  it("takes the trip out of the list and into Recently deleted, keeping its folder", async () => {
    const { folder, store } = await storeWith();

    await store.moveToRecentlyDeleted(tripId);

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toEqual([{ id: tripId, summary: tripSummary((await loaded(store)).contents), deleted: { deletedAt: changeTime(t0) } }]);
    expect(await text(folder, `trip-1/photos/${photoName}`)).toBe("jpeg");
    expect(await store.load(tripId)).toMatchObject({ ok: true });
  });

  // trip-format.md, "deleted.json": schemaVersion 1, deletedAt as an instant.
  it("writes deleted.json beside trip.json, saying when it was deleted", async () => {
    const { folder, store } = await storeWith();

    await store.moveToRecentlyDeleted(tripId);

    const json = await deletedJson(folder, "trip-1");
    expect(json).toMatchObject({ schemaVersion: 1 });
    expect(Date.parse(String(json?.deletedAt))).toBe(t0);
    expect(json).not.toHaveProperty("restoredAt");
  });

  // "Delete and restore never touch trip.json": a delete is not an edit, so nothing is stamped.
  it("writes only deleted.json, leaving trip.json byte for byte", async () => {
    const { folder: inner } = await storeWith();
    const before = await bytes(inner, "trip-1/trip.json");
    const { folder, ops } = recorded(inner);

    await new TripStore(folder, { now: () => t0 }).moveToRecentlyDeleted(tripId);

    expect(ops).toEqual(["write trip-1/deleted.json"]);
    expect(await bytes(inner, "trip-1/trip.json")).toEqual(before);
  });

  // location-history.md, "Deleting the trip": "the kept part goes when the trip is removed for good".
  it("keeps the trip's kept location history", async () => {
    const { store } = await storeWith();
    await store.keepHistory(tripId, kept);

    await store.moveToRecentlyDeleted(tripId);

    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  // trip-format.md, "deleted.json": the first write that fails removes what it wrote, as kept history does.
  it("leaves the trip in the list and no deleted.json when the first write fails, even if it left an empty file", async () => {
    const { folder: inner } = await storeWith();
    const { folder } = recorded(inner, { write: (path) => (path.endsWith("deleted.json") ? "empty-then-throw" : undefined) });
    const store = new TripStore(folder, { now: () => t0 });

    await expect(store.moveToRecentlyDeleted(tripId)).rejects.toThrow("The disk is full (test)");

    expect(await inner.read("trip-1/deleted.json")).toBeUndefined();
    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  it("refuses a trip the device does not hold, writing nothing", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    const before = await seeded.tripIds();
    const { folder, ops } = recorded(inner);

    await expect(new TripStore(folder).moveToRecentlyDeleted("nowhere" as TripId)).rejects.toThrow();

    expect(ops).toEqual([]);
    expect(await seeded.tripIds()).toEqual(before);
  });

  // trips.md, "Several trips": a trip that cannot be read can be deleted too; it goes to Recently
  // deleted the same way, and its file is never rewritten.
  it.each([
    ["broken", "invalid", "{ half a file"],
    ["from a newer version", "newer-version", null],
  ])("moves a trip whose trip.json is %s, leaving that file as it was", async (_, reason, raw) => {
    const { folder, store } = await storeWith();
    const newer = JSON.stringify({ ...(JSON.parse((await text(folder, "trip-1/trip.json")) ?? "{}") as object), schemaVersion: 2 });
    await folder.write("trip-1/trip.json", new Blob([raw ?? newer]));
    const before = await bytes(folder, "trip-1/trip.json");

    await store.moveToRecentlyDeleted(tripId);

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toEqual([{ id: tripId, error: { reason, detail: expect.any(String) as string }, deleted: { deletedAt: changeTime(t0) } }]);
    expect(await bytes(folder, "trip-1/trip.json")).toEqual(before);
  });
});

describe("TripStore.restore", () => {
  it("brings the trip back to the list as it was, out of Recently deleted", async () => {
    const { store, time } = await storeWith();
    const before = await store.load(tripId);
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 3 * DAY);

    await store.restore(tripId);

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await store.load(tripId)).toEqual(before);
    expect(await (await store.photo(photo))?.text()).toBe("jpeg");
  });

  it("records when it was restored, keeping when it was deleted", async () => {
    const { folder, store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 3 * DAY);

    await store.restore(tripId);

    const json = await deletedJson(folder, "trip-1");
    expect(Date.parse(String(json?.deletedAt))).toBe(t0);
    expect(Date.parse(String(json?.restoredAt))).toBe(t0 + 3 * DAY);
  });

  // markRestored: max(now, deletedAt + 1 ms), so a clock behind the delete still restores.
  it("restores a trip deleted at a time this device's clock has not reached", async () => {
    const { store, time } = await storeWith(fakeFolder(), clock(t0 + DAY));
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0);

    await store.restore(tripId);

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
  });

  it("leaves trip.json byte for byte across the move and the restore", async () => {
    const { folder, store, time } = await storeWith();
    const before = await bytes(folder, "trip-1/trip.json");

    await store.moveToRecentlyDeleted(tripId);
    expect(await bytes(folder, "trip-1/trip.json")).toEqual(before);
    time.set(t0 + DAY);
    await store.restore(tripId);

    expect(await bytes(folder, "trip-1/trip.json")).toEqual(before);
  });

  it("keeps the trip's kept location history", async () => {
    const { store } = await storeWith();
    await store.keepHistory(tripId, kept);
    await store.moveToRecentlyDeleted(tripId);

    await store.restore(tripId);

    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("can move the trip again after a restore, and restore it again", async () => {
    const { store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + DAY);
    await store.restore(tripId);
    time.set(t0 + 2 * DAY);

    await store.moveToRecentlyDeleted(tripId);
    expect(await store.recentlyDeleted()).toMatchObject([{ id: tripId, deleted: { deletedAt: changeTime(t0 + 2 * DAY) } }]);
    expect(await listedIds(store)).toEqual([otherId]);

    time.set(t0 + 3 * DAY);
    await store.restore(tripId);
    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
  });

  it("leaves the trip in Recently deleted, deleted.json as it was, when the write fails", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    await seeded.moveToRecentlyDeleted(tripId);
    const before = await bytes(inner, "trip-1/deleted.json");
    const { folder } = recorded(inner, { write: (path) => (path.endsWith("deleted.json") ? "throw" : undefined) });
    const store = new TripStore(folder, { now: () => t0 + DAY });

    await expect(store.restore(tripId)).rejects.toThrow("The disk is full (test)");

    expect(await bytes(inner, "trip-1/deleted.json")).toEqual(before);
    expect(await binnedIds(store)).toEqual([tripId]);
    expect(await listedIds(store)).toEqual([otherId]);
  });

  it("restores a trip whose trip.json cannot be read, as the list's unreadable row", async () => {
    const { folder, store, time } = await storeWith();
    await folder.write("trip-1/trip.json", new Blob(["{ half a file"]));
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + DAY);

    await store.restore(tripId);

    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await store.list()).toContainEqual({ id: tripId, error: { reason: "invalid", detail: expect.any(String) as string } });
    expect(await text(folder, "trip-1/trip.json")).toBe("{ half a file");
  });
});

// ---- deleted.json, read with a check (trip-format.md, "deleted.json" and "Changing the format").

describe("deleted.json", () => {
  it("is absent for a trip never deleted, which is listed", async () => {
    const { folder, store } = await storeWith();
    expect(await folder.read("trip-1/deleted.json")).toBeUndefined();
    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  it("reads deletedAt and restoredAt as written by hand", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - DAY), restoredAt: iso(t0 - 2 * DAY) })]));

    expect(await store.recentlyDeleted()).toMatchObject([{ id: tripId, deleted: { deletedAt: changeTime(t0 - DAY), restoredAt: changeTime(t0 - 2 * DAY) } }]);
  });

  it("lists a trip restored after its last delete, and not in Recently deleted", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - 2 * DAY), restoredAt: iso(t0 - DAY) })]));

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  // sync.md, "Conflicts": "at the same time, the delete wins".
  it("puts a trip deleted and restored at the same instant in Recently deleted", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - DAY), restoredAt: iso(t0 - DAY) })]));

    expect(await binnedIds(store)).toEqual([tripId]);
    expect(await listedIds(store)).toEqual([otherId]);
  });

  // "A file that fails the check is reported as an error naming the field at fault."
  it.each([
    ["deletedAt is not an instant", { schemaVersion: 1, deletedAt: "last Tuesday" }, "deletedAt"],
    ["deletedAt is missing", { schemaVersion: 1 }, "deletedAt"],
    ["restoredAt is not an instant", { schemaVersion: 1, deletedAt: iso(t0), restoredAt: 5 }, "restoredAt"],
    ["schemaVersion is missing", { deletedAt: iso(t0) }, "schemaVersion"],
    ["it is not an object", [iso(t0)], ""],
  ])("refuses a deleted.json where %s, naming the field, and keeps the trip in Recently deleted", async (_, json, field) => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify(json)]));

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toEqual([
      { id: tripId, summary: tripSummary((await loaded(store)).contents), deleted: { error: { reason: "invalid", detail: expect.stringContaining(field) as string } } },
    ]);
  });

  // An empty file is what a failed write leaves (trip-format.md, "deleted.json").
  it.each([
    ["not JSON", "{ half a file"],
    ["empty", ""],
  ])("puts a trip whose deleted.json is %s in Recently deleted, with no time to count from", async (_, raw) => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([raw]));

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toMatchObject([{ id: tripId, deleted: { error: { reason: "invalid" } } }]);
  });

  it("refuses a deleted.json from a newer version, and the trip is in Recently deleted", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0), when: "later" })]));

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toMatchObject([{ id: tripId, deleted: { error: { reason: "newer-version" } } }]);
  });

  // "Unknown fields kept, at any depth."
  it("keeps fields it does not know when restoring", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - DAY), by: "phone", note: { why: ["tidy"] } })]));

    await store.restore(tripId);

    const json = await deletedJson(folder, "trip-1");
    expect(json).toMatchObject({ schemaVersion: 1, by: "phone", note: { why: ["tidy"] } });
    expect(Date.parse(String(json?.deletedAt))).toBe(t0 - DAY);
    expect(Date.parse(String(json?.restoredAt))).toBe(t0);
  });

  it("keeps fields it does not know when moving a restored trip again", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - 2 * DAY), restoredAt: iso(t0 - DAY), by: "phone" })]));

    await store.moveToRecentlyDeleted(tripId);

    const json = await deletedJson(folder, "trip-1");
    expect(json).toMatchObject({ by: "phone" });
    expect(Date.parse(String(json?.deletedAt))).toBe(t0);
    expect(Date.parse(String(json?.restoredAt))).toBe(t0 - DAY);
  });

  // trip-format.md, "deleted.json": Restore rewrites one that cannot be read.
  it("restores a trip whose deleted.json cannot be read", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob(["{ half a file"]));

    await store.restore(tripId);

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  // "A newer version is never rewritten: Restore is then not offered, Delete now is."
  it("refuses to restore a trip whose deleted.json is from a newer version, changing nothing", async () => {
    const { folder, store } = await storeWith();
    const newer = JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0) });
    await folder.write("trip-1/deleted.json", new Blob([newer]));

    await expect(store.restore(tripId)).rejects.toThrow();

    expect(await text(folder, "trip-1/deleted.json")).toBe(newer);
    expect(await binnedIds(store)).toEqual([tripId]);
  });

  it("removes for good a trip whose deleted.json is from a newer version", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0) })]));

    await store.removeForGood(tripId);

    expect(await folder.list("trip-1")).toEqual([]);
    expect(await store.recentlyDeleted()).toEqual([]);
  });
});

// ---- Removal for good (trips.md, "Deleting a trip": Delete now and after 30 days).

describe("TripStore.removeForGood", () => {
  it("removes a trip in Recently deleted with its folder and its kept location history", async () => {
    const { folder, store } = await storeWith();
    await store.keepHistory(tripId, kept);
    await store.moveToRecentlyDeleted(tripId);

    await store.removeForGood(tripId);

    expect(await folder.list("trip-1")).toEqual([]);
    expect(await store.keptHistory(tripId)).toBeUndefined();
    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await listedIds(store)).toEqual([otherId]);
  });

  // trip-format.md, "Deleting": kept history first, then trip.json, then the folder.
  it("removes the kept history first, then trip.json, then the folder", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    await seeded.keepHistory(tripId, kept);
    await seeded.moveToRecentlyDeleted(tripId);
    const { folder, ops } = recorded(inner);

    await new TripStore(folder).removeForGood(tripId);

    const removes = ops.filter((op) => op.startsWith("remove "));
    expect(removes[0]).toBe("remove .history/trip-1.json");
    expect(removes[1]).toBe("remove trip-1/trip.json");
    expect(removes.at(-1)).toBe("remove trip-1");
  });

  // A stop after trip.json leaves a folder that is not a trip: listed nowhere.
  it("leaves the trip neither listed nor in Recently deleted when removing the folder fails after trip.json", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    await seeded.moveToRecentlyDeleted(tripId);
    const { folder } = recorded(inner, { remove: "trip-1" });
    const store = new TripStore(folder);

    await expect(store.removeForGood(tripId)).rejects.toThrow("The folder could not be removed (test)");

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  it("removes a trip in Recently deleted whose trip.json cannot be read", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/trip.json", new Blob(["{ half a file"]));
    await store.moveToRecentlyDeleted(tripId);

    await store.removeForGood(tripId);

    expect(await folder.list("trip-1")).toEqual([]);
    expect(await store.recentlyDeleted()).toEqual([]);
  });
});

describe("TripStore.removeExpired", () => {
  it("removes for good a trip in Recently deleted for 30 days, with its kept history", async () => {
    const { folder, store, time } = await storeWith();
    await store.keepHistory(tripId, kept);
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 30 * DAY);

    await store.removeExpired();

    expect(await folder.list("trip-1")).toEqual([]);
    expect(await store.keptHistory(tripId)).toBeUndefined();
    expect(await listedIds(store)).toEqual([otherId]);
  });

  it("keeps a trip in Recently deleted for a moment less than 30 days", async () => {
    const { store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 30 * DAY - 1);

    await store.removeExpired();

    expect(await binnedIds(store)).toEqual([tripId]);
  });

  it("leaves listed trips, and trips restored long ago, alone", async () => {
    const { folder, store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + DAY);
    await store.restore(tripId);
    time.set(t0 + 90 * DAY);

    await store.removeExpired();

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await folder.read("trip-1/trip.json")).toBeDefined();
  });

  // "An expired entry is never listed even before removal runs."
  it("never lists an expired trip, in the list or in Recently deleted, before it is removed", async () => {
    const { store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 30 * DAY);

    expect(await listedIds(store)).toEqual([otherId]);
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  it("removes a trip in Recently deleted whose trip.json cannot be read once 30 days have passed", async () => {
    const { folder, store, time } = await storeWith();
    await folder.write("trip-1/trip.json", new Blob(["{ half a file"]));
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + 31 * DAY);

    await store.removeExpired();

    expect(await folder.list("trip-1")).toEqual([]);
  });

  // trip-format.md, "deleted.json": with no time to count from, it never expires.
  it.each([
    ["cannot be read", "{ half a file"],
    ["is empty", ""],
    ["is from a newer version", JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0 - 400 * DAY) })],
  ])("never removes a trip whose deleted.json %s", async (_, raw) => {
    const { folder, store, time } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([raw]));
    time.set(t0 + 400 * DAY);

    await store.removeExpired();

    expect(await binnedIds(store)).toEqual([tripId]);
    expect(await folder.read("trip-1/trip.json")).toBeDefined();
  });

  it("gives Recently deleted's entries each its own deletedAt, whatever order they were moved in", async () => {
    const { store, time } = await storeWith();
    await store.moveToRecentlyDeleted(otherId);
    time.set(t0 + 2 * DAY);
    await store.moveToRecentlyDeleted(tripId);

    const entries = await store.recentlyDeleted();

    expect(entries.find((e) => e.id === otherId)).toMatchObject({ deleted: { deletedAt: changeTime(t0) } });
    expect(entries.find((e) => e.id === tripId)).toMatchObject({ deleted: { deletedAt: changeTime(t0 + 2 * DAY) } });
  });
});

// ---- Exporting and importing (trips.md, "Exporting a trip"; trip-format.md, "deleted.json":
// "Left out of exports; ignored on import"; "Replacing"; "Keeping both").

/** A zip of the trip's folder, with `extra` files beside trip.json. */
function archive(trip: TripContents, extra: Record<string, string> = {}): Blob {
  const id = trip.trip.id;
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: strToU8(writeTripFile({ contents: trip, unknown: new Map() })) };
  for (const p of trip.photos) entries[`${id}/photos/${photoName}`] = strToU8(`copy of ${p.id}`);
  for (const [name, body] of Object.entries(extra)) entries[`${id}/${name}`] = strToU8(body);
  return new Blob([new Uint8Array(zipSync(entries, { level: 0 }))]);
}

async function readOk(store: TripStore, zip: Blob) {
  const read = await store.readArchive(zip);
  if (!read.ok) throw new Error(`refused: ${read.detail}`);
  return read;
}

async function loaded(store: TripStore) {
  const result = await store.load(tripId);
  if (!result?.ok) throw new Error("trip-1 does not load");
  return result.file;
}

const later: TripContents = { ...contents, trip: { ...contents.trip, name: "Japan again" } };
const binnedFile = JSON.stringify({ schemaVersion: 1, deletedAt: iso(t0 - DAY) });

describe("exporting and importing a trip and its deleted.json", () => {
  it("leaves deleted.json out of an export", async () => {
    const { store, time } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + DAY);
    await store.restore(tripId);

    const entries = unzipSync(new Uint8Array(await (await store.exportArchive(tripId)).arrayBuffer()));

    expect(Object.keys(entries).filter((name) => !name.endsWith("/")).sort()).toEqual([`trip-1/photos/${photoName}`, "trip-1/trip.json"]);
  });

  it("ignores a deleted.json in an archive, so the trip imported is listed", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder, { now: () => t0 });

    await store.importArchive(await readOk(store, archive(contents, { "deleted.json": binnedFile })), "new");

    expect(await listedIds(store)).toEqual([tripId]);
    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await folder.read("trip-1/deleted.json")).toBeUndefined();
  });

  it("ignores a deleted.json in an archive kept as a copy", async () => {
    const { folder, store } = await storeWith();

    await store.importArchive(await readOk(store, archive(contents, { "deleted.json": binnedFile })), "copy", "trip-3" as TripId);

    expect(await listedIds(store)).toContain("trip-3");
    expect(await folder.read("trip-3/deleted.json")).toBeUndefined();
  });

  it("ignores a deleted.json in an archive replacing a trip that is listed", async () => {
    const { store } = await storeWith();

    await store.importArchive(await readOk(store, archive(later, { "deleted.json": binnedFile })), "replace");

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  // "A trip the device already holds": one in Recently deleted is held too.
  it("tells a trip in Recently deleted as held, with its summary", async () => {
    const { store } = await storeWith();
    await store.moveToRecentlyDeleted(tripId);

    expect(await store.readArchive(archive(later))).toMatchObject({ ok: true, existing: "readable", existingSummary: tripSummary((await loaded(store)).contents) });
  });

  // trip-format.md, "Replacing": after trip.json is written, restoredAt is written.
  it("brings a trip in Recently deleted back to the list when an archive replaces it", async () => {
    const { folder, store, time } = await storeWith();
    await store.keepHistory(tripId, kept);
    await store.moveToRecentlyDeleted(tripId);
    time.set(t0 + DAY);

    await store.importArchive(await readOk(store, archive(later)), "replace");

    expect(await listedIds(store)).toEqual([otherId, tripId].sort());
    expect(await store.recentlyDeleted()).toEqual([]);
    expect((await loaded(store)).contents.trip.name).toBe("Japan again");
    const json = await deletedJson(folder, "trip-1");
    expect(Date.parse(String(json?.deletedAt))).toBe(t0);
    expect(Date.parse(String(json?.restoredAt))).toBe(t0 + DAY);
    // location-history.md: "Replacing a trip from an archive keeps the device's kept part."
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("writes restoredAt only after trip.json when replacing a trip in Recently deleted", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    await seeded.moveToRecentlyDeleted(tripId);
    const { folder, ops } = recorded(inner);
    const store = new TripStore(folder, { now: () => t0 + DAY });
    const read = await readOk(store, archive(later));
    ops.length = 0;

    await store.importArchive(read, "replace");

    const tripJsonAt = ops.lastIndexOf("write trip-1/trip.json");
    const deletedAt = ops.lastIndexOf("write trip-1/deleted.json");
    expect(tripJsonAt).toBeGreaterThan(-1);
    expect(deletedAt).toBeGreaterThan(tripJsonAt);
  });

  // "A stop between leaves the new trip whole, still in Recently deleted."
  it("leaves the new trip whole, still in Recently deleted, when writing restoredAt fails", async () => {
    const { folder: inner, store: seeded } = await storeWith();
    await seeded.moveToRecentlyDeleted(tripId);
    const { folder } = recorded(inner, { write: (path) => (path.endsWith("deleted.json") ? "throw" : undefined) });
    const store = new TripStore(folder, { now: () => t0 + DAY });

    await store.importArchive(await readOk(store, archive(later)), "replace").catch(() => undefined);

    expect((await loaded(store)).contents.trip.name).toBe("Japan again");
    expect(await binnedIds(store)).toEqual([tripId]);
    expect(await listedIds(store)).toEqual([otherId]);
  });

  // "Replace is not offered when the trip's deleted.json is a newer version; the choice says why
  // and Keep both stays, as for a newer trip.json."
  it("tells a trip whose deleted.json is from a newer version as one Replace is not offered for", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0) })]));

    expect(await store.readArchive(archive(later))).toMatchObject({ ok: true, existing: "newer-version", detail: expect.stringContaining("deleted.json") as string });
  });

  it("refuses to replace a trip whose deleted.json is from a newer version, changing nothing", async () => {
    const { folder, store } = await storeWith();
    const newer = JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0) });
    await folder.write("trip-1/deleted.json", new Blob([newer]));
    const before = await bytes(folder, "trip-1/trip.json");
    const read = await readOk(store, archive(later));

    await expect(store.importArchive(read, "replace")).rejects.toThrow();

    expect(await bytes(folder, "trip-1/trip.json")).toEqual(before);
    expect(await text(folder, "trip-1/deleted.json")).toBe(newer);
  });

  it("keeps both when the trip's deleted.json is from a newer version", async () => {
    const { folder, store } = await storeWith();
    await folder.write("trip-1/deleted.json", new Blob([JSON.stringify({ schemaVersion: 2, deletedAt: iso(t0) })]));

    await store.importArchive(await readOk(store, archive(later)), "copy", "trip-3" as TripId);

    expect(await listedIds(store)).toContain("trip-3");
    expect(await binnedIds(store)).toEqual([tripId]);
  });

  // "Keep both: names in Recently deleted are taken."
  it("counts the names of trips in Recently deleted as taken when keeping both", async () => {
    const { store } = await storeWith();
    await store.save({ contents: { ...other, trip: { ...other.trip, id: "trip-4" as TripId, name: "Japan (copy)" } }, unknown: new Map() }, undefined);
    await store.moveToRecentlyDeleted("trip-4" as TripId);

    await store.importArchive(await readOk(store, archive(contents)), "copy", "trip-3" as TripId);

    expect(await store.load("trip-3" as TripId)).toMatchObject({ ok: true, file: { contents: { trip: { name: "Japan (copy 2)" } } } });
  });
});
