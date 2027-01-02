import { describe, expect, it } from "vitest";
import { changeTime, type TripId } from "../src/domain";
import { fakeRemoteTrips } from "../src/providers";
import {
  answerQuestion, countWaiting, hasSynced, hasSyncedTo, keptOnDevice, lastAccount, newSyncState, noteBinned, pendingQuestion, readSyncState, saveSyncState, signingIn, syncedAt, TripStore,
} from "../src/storage";
import {
  addTrip, allFiles, ana, bo, clock, contentsOf, copyOf, DAY, device, driveFiles, edit, logOf, nameOf, photoOf, T0, tripFiles, writesIn,
} from "./sync-devices";

// The sync run (spec/features/sync.md: "Overview", "Signing in", "What is stored in Drive",
// "Conflicts", "Failure", "Deleting a trip"; spec/trip-format.md: "Layout", "trip.json",
// "deleted.json", "Changing the format"), with the plan's settled decisions for PR 3b. Each device
// is a TripStore over an in-memory folder; Drive is `fakeRemoteTrips()`, whose contract with the real
// Drive code is src/providers/remote-trips.test.ts. What a user sees of it is in
// tests/e2e/both-sync.spec.ts and one-sync.spec.ts; the run over every sequence of edits, deletes
// and syncs is in tests/sync-converge.test.ts. The surface is listed in tests/sync-devices.ts.

const t1 = "trip-1";
const t2 = "trip-2";
const t3 = "trip-3";
const ids = (list: { id: string }[]) => list.map((t) => t.id).sort();
const listed = async (dev: ReturnType<typeof device>) => ids(await dev.store.list());
const binned = async (dev: ReturnType<typeof device>) => ids(await dev.store.recentlyDeleted());
const synced = { kind: "synced", skipped: [] };
/** The item at `i`, failing the test when there is none. */
function nth<T>(list: readonly T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`nothing at ${String(i)}`);
  return item;
}
const kept = { days: [{ first: "2026-10-22", last: "2026-10-22" }], history: { stays: [], points: [] } };

/** Two devices of one account that both hold trip-1 (two photos) and trip-2, synced. */
async function twoSynced() {
  const time = clock();
  const drive = fakeRemoteTrips();
  const a = device("a", time);
  const b = device("b", time);
  await addTrip(a, t1, "Japan", 2);
  await addTrip(a, t2, "Osaka");
  expect(await a.sync(drive)).toEqual(synced);
  expect(await b.sync(drive)).toEqual(synced);
  drive.calls.length = 0;
  return { time, drive, a, b };
}

describe("uploading and downloading", () => {
  // The user's decision (replacing the plan's "Recently deleted included"): a trip already in
  // Recently deleted at the first sign-in stays on the device only; see "trips in Recently deleted
  // never uploaded" below.
  it("uploads every trip on a first sync, with its photos, leaving Recently deleted and the kept history on the device", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const japan = await addTrip(a, t1, "Japan", 2);
    await addTrip(a, t2, "Osaka");
    await addTrip(a, t3, "Lisbon");
    await a.store.moveToRecentlyDeleted(t3 as TripId);
    await a.store.keepHistory(t1 as TripId, kept);

    expect(await a.sync(drive)).toEqual(synced);

    // spec/trip-format.md, "Where the folders live": the kept location history never leaves the device.
    expect(drive.paths()).toEqual(
      [`${t1}/photos/${nameOf(nth(japan.photos, 0))}`, `${t1}/photos/${nameOf(nth(japan.photos, 1))}`, `${t1}/trip.json`, `${t2}/trip.json`].sort(),
    );
    const onDevice = await tripFiles(a);
    for (const [path, text] of Object.entries(await driveFiles(drive))) expect(text, path).toBe(onDevice[path]);
  });

  it("records that the device has synced to the account, and when", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan");
    expect(hasSyncedTo(a.state, ana)).toBe(false);
    expect(syncedAt(a.state, ana)).toBeUndefined();
    await a.sync(drive);
    expect(hasSyncedTo(a.state, ana)).toBe(true);
    expect(hasSyncedTo(a.state, bo)).toBe(false);
    expect(lastAccount(a.state)).toBe(ana);
    expect(syncedAt(a.state, ana)).toBeGreaterThan(T0);
    expect(syncedAt(a.state, ana)).toBeLessThanOrEqual(time.peek());
  });

  // spec/features/sync.md, "Signing in": a download counts as much as an upload, since a delete
  // here then reaches Drive and the other devices, and the confirms have to say so.
  it("counts a device that has only downloaded as synced to the account", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await a.sync(drive);

    const b = device("b", time);
    drive.calls.length = 0;
    await b.sync(drive);
    expect(writesIn(drive.calls)).toEqual([]);
    expect(hasSyncedTo(b.state, ana)).toBe(true);
    expect(hasSynced(b.state)).toBe(true);
  });

  // spec/features/sync.md, "Failure": "Signing in on a new device pulls everything."
  it("brings every trip down to a device that has none, as the other device holds it, a synced trip in Recently deleted included", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, t1, "Japan", 2);
    await addTrip(a, t2, "Osaka");
    await a.sync(drive);
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    await a.sync(drive);

    expect(await b.sync(drive)).toEqual(synced);
    expect(await tripFiles(b)).toEqual(await tripFiles(a));
    expect(await listed(b)).toEqual([t1]);
    expect(await binned(b)).toEqual([t2]);
  });

  // spec/features/sync.md, "Signing in": "Trips made apart are never merged."
  it("keeps trips made apart on two devices as two trips, even with the same name", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, "kyoto-a", "Kyoto");
    await addTrip(b, "kyoto-b", "Kyoto");
    await a.sync(drive);
    await b.sync(drive);
    await a.sync(drive);
    expect(await listed(a)).toEqual(["kyoto-a", "kyoto-b"]);
    expect(await listed(b)).toEqual(["kyoto-a", "kyoto-b"]);
  });

  it("brings a deletion and a restore to the other device", async () => {
    const { drive, a, b } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    await a.sync(drive);
    await b.sync(drive);
    expect(await binned(b)).toEqual([t2]);

    await b.store.restore(t2 as TripId);
    await b.sync(drive);
    await a.sync(drive);
    expect(await binned(a)).toEqual([]);
    expect(await listed(a)).toEqual([t1, t2]);
  });

  it("reports its progress in trips, ending with every trip done", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka");
    await addTrip(a, t3, "Lisbon");
    const seen: [number, number][] = [];
    await a.sync(drive, { onProgress: (done, total) => { seen.push([done, total]); } });
    expect(seen.at(-1)).toEqual([3, 3]);
    expect(seen.every(([, total]) => total === 3)).toBe(true);
    expect(seen.map(([done]) => done)).toEqual([...seen.map(([done]) => done)].sort((x, y) => x - y));
  });
});

describe("merging", () => {
  // spec/features/sync.md, "Conflicts": "Two devices adding different logs to the same trip both keep their logs."
  it("merges a trip both devices changed apart, item by item, to one copy everywhere", async () => {
    const { drive, a, b } = await twoSynced();
    await edit(a, t2, (c) => ({ ...c, logs: [...c.logs, logOf(t2, "from-a", 100)] }));
    await edit(b, t2, (c) => ({ ...c, logs: [...c.logs, logOf(t2, "from-b", 200)] }));
    await a.sync(drive);
    await b.sync(drive);
    await a.sync(drive);

    expect((await contentsOf(a, t2)).logs.map((l) => l.id).sort()).toEqual(["from-a", "from-b"]);
    const files = await tripFiles(a);
    expect(await tripFiles(b)).toEqual(files);
    expect((await driveFiles(drive))[`${t2}/trip.json`]).toBe(files[`${t2}/trip.json`]);
  });

  it("reads and writes nothing when nothing changed on either side", async () => {
    const { drive, a } = await twoSynced();
    expect(await a.sync(drive)).toEqual(synced);
    expect(drive.calls.filter((c) => /^(read|write|remove|rename)/.test(c))).toEqual([]);
  });

  // The plan: Drive's changes are found by checksum in the listing, so only changed trips are read.
  it("reads only the trips Drive changed", async () => {
    const { drive, a, b } = await twoSynced();
    await a.store.rename(t2 as TripId, "Osaka again");
    await a.sync(drive);
    drive.calls.length = 0;
    await b.sync(drive);
    expect(drive.calls).toContain(`readRecord ${t2}`);
    expect(drive.calls.filter((c) => c.includes(t1))).toEqual([]);
    expect((await contentsOf(b, t2)).trip.name).toBe("Osaka again");
  });
});

describe("photos", () => {
  // spec/features/sync.md, "Failure" and the plan: a trip.json never names a photo Drive lacks.
  it("uploads a trip's photos before its trip.json", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 3);
    await a.sync(drive);
    const record = drive.calls.indexOf(`writeRecord ${t1}`);
    const photos = drive.calls.flatMap((c, i) => (c.startsWith(`writePhoto ${t1} `) ? [i] : []));
    expect(photos).toHaveLength(3);
    expect(record).toBeGreaterThan(Math.max(...photos));
  });

  it("writes a downloaded trip's photos on the device before its trip.json", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 2);
    await a.sync(drive);

    const b = device("b", time);
    const writes: string[] = [];
    const write = b.folder.write.bind(b.folder);
    b.folder.write = (path, data) => {
      writes.push(path);
      return write(path, data);
    };
    await b.sync(drive);
    const record = writes.indexOf(`${t1}/trip.json`);
    expect(record).toBeGreaterThan(-1);
    expect(writes.slice(record + 1).filter((p) => p.startsWith(`${t1}/photos/`))).toEqual([]);
    expect(writes.filter((p) => p.startsWith(`${t1}/photos/`))).toHaveLength(2);
  });

  // spec/trip-format.md, "Layout": photos are found "by the hash at the end of the name, never by
  // the whole name"; "Renaming moves no data, in Drive or on the device". The plan (rev 3, 4, 5): a
  // name that differs is renamed, never uploaded again; the device that writes a trip.json to Drive
  // then uploads the copy of every photo whose time or coordinates changed from Drive's previous
  // trip.json; a device taking a merged trip.json rewrites its own copy's metadata instead of
  // downloading one.
  it("renames a photo whose time changed, in Drive and on the other device, carrying its rewritten copy only once", async () => {
    const { drive, a, b } = await twoSynced();
    const before = nth((await contentsOf(a, t1)).photos, 0);
    const base = await contentsOf(a, t1);
    const moved = { ...before, time: { ...before.time, instant: before.time.instant + 3_600_000 } };
    await a.store.saveWithPhotoTimes(
      { contents: { ...base, photos: base.photos.map((p) => (p.id === before.id ? moved : p)) }, unknown: new Map() },
      [before.id],
      async (copy, photo) => new Blob([await copy.text(), ` | moved on a to ${String(photo.time.instant)}`]),
      base,
    );
    const onA = (await allFiles(a.folder))[`${t1}/photos/${nameOf(moved)}`];
    expect(onA).toContain("moved on a");

    await a.sync(drive);
    expect(drive.calls.some((c) => c.startsWith(`renamePhoto ${t1} `))).toBe(true);
    const inDrive = drive.paths().filter((p) => p.endsWith(`_${before.contentHash.slice(0, 12)}.jpg`));
    expect(inDrive).toEqual([`${t1}/photos/${nameOf(moved)}`]);
    expect(await drive.read(nth(inDrive, 0))?.text()).toBe(onA);

    drive.calls.length = 0;
    await b.sync(drive);
    expect(drive.calls.filter((c) => c.startsWith("readPhoto"))).toEqual([]);
    const onB = Object.keys(await allFiles(b.folder)).filter((p) => p.endsWith(`_${before.contentHash.slice(0, 12)}.jpg`));
    expect(onB).toEqual([`${t1}/photos/${nameOf(moved)}`]);
    expect(b.rewrites).toContain(before.id);
  });

  it("uploads a photo's copy again when its coordinates changed", async () => {
    const { drive, a } = await twoSynced();
    const base = await contentsOf(a, t1);
    const target = nth(base.photos, 1);
    const placed = { ...target, coords: { kind: "present" as const, lat: 35.01, lng: 135.77 } };
    await a.store.saveWithPhotoTimes(
      { contents: { ...base, photos: base.photos.map((p) => (p.id === target.id ? placed : p)) }, unknown: new Map() },
      [target.id],
      async (copy) => new Blob([await copy.text(), " | placed in Kyoto"]),
      base,
    );
    await a.sync(drive);
    expect(drive.calls).toContain(`writePhoto ${t1} ${nameOf(placed)}`);
    expect(await drive.read(`${t1}/photos/${nameOf(placed)}`)?.text()).toContain("placed in Kyoto");
  });

  it("never uploads a copy whose time or coordinates Drive's trip.json already had", async () => {
    const { drive, a, b } = await twoSynced();
    // a moves a photo's time and syncs; b, which renamed the trip meanwhile, then writes trip.json.
    const base = await contentsOf(a, t1);
    const target = nth(base.photos, 0);
    const moved = { ...target, time: { ...target.time, instant: target.time.instant + 600_000 } };
    await a.store.saveWithPhotoTimes({ contents: { ...base, photos: base.photos.map((p) => (p.id === target.id ? moved : p)) }, unknown: new Map() }, [target.id], async (c) => new Blob([await c.text(), " | a"]), base);
    await b.store.rename(t1 as TripId, "Japan, renamed on b");
    await a.sync(drive);
    const fromA = await drive.read(`${t1}/photos/${nameOf(moved)}`)?.text();

    drive.calls.length = 0;
    await b.sync(drive);
    expect(drive.calls).toContain(`writeRecord ${t1}`);
    expect(drive.calls.filter((c) => c.startsWith("writePhoto"))).toEqual([]);
    expect(await drive.read(`${t1}/photos/${nameOf(moved)}`)?.text()).toBe(fromA);
    // b brought its own copy into line with the merged record.
    expect(b.rewrites).toContain(target.id);
    expect(Object.keys(await allFiles(b.folder))).toContain(`${t1}/photos/${nameOf(moved)}`);
  });

  it("removes a photo deleted on one device from Drive and from the other device", async () => {
    const { drive, a, b } = await twoSynced();
    const base = await contentsOf(a, t1);
    const gone = nth(base.photos, 0);
    await a.store.saveRemovingPhotos({ contents: { ...base, photos: base.photos.filter((p) => p.id !== gone.id) }, unknown: new Map() }, [gone], base);
    await a.sync(drive);
    expect(drive.paths()).not.toContain(`${t1}/photos/${nameOf(gone)}`);
    await b.sync(drive);
    expect((await contentsOf(b, t1)).photos.map((p) => p.id)).not.toContain(gone.id);
    expect(Object.keys(await allFiles(b.folder))).not.toContain(`${t1}/photos/${nameOf(gone)}`);
  });

  // The plan, rev 2 item 3: only photos named by merged removal records are removed; no sweep.
  it("leaves photo files no record names, in Drive and on the device, and never uploads them", async () => {
    const { drive, a } = await twoSynced();
    const stray = "2026-10-01_00-00-00_eeeeeeeeeeee.jpg";
    drive.put(`${t1}/photos/${stray}`, "left by a stopped upload");
    await a.folder.write(`${t1}/photos/2026-10-02_00-00-00_ffffffffffff.jpg`, new Blob(["left by a stopped import"]));
    await a.store.rename(t1 as TripId, "Japan again");
    await a.sync(drive);
    expect(drive.paths()).toContain(`${t1}/photos/${stray}`);
    expect(drive.paths()).not.toContain(`${t1}/photos/2026-10-02_00-00-00_ffffffffffff.jpg`);
    expect(drive.calls.filter((c) => c.startsWith("readPhoto"))).toEqual([]);
  });

  it("never removes a trip's originals, whatever is deleted", async () => {
    const { drive, a } = await twoSynced();
    const base = await contentsOf(a, t1);
    const gone = nth(base.photos, 0);
    const original = `${t1}/originals/${nameOf(gone).replace(/\.jpg$/, ".jxl")}`;
    drive.put(original, "the original");
    await a.store.saveRemovingPhotos({ contents: { ...base, photos: base.photos.slice(1) }, unknown: new Map() }, [gone], base);
    await a.sync(drive);
    expect(drive.paths()).toContain(original);

    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    await a.sync(drive);
    expect(drive.paths()).toContain(original);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`))).toEqual([original]);
  });
});

describe("trips removed for good", () => {
  it("writes the device's removal record before Delete now removes anything, and stops when it cannot", async () => {
    const time = clock();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    const seen: string[][] = [];
    const store = new TripStore(a.folder, {
      now: time.now,
      recordRemoval: async (id) => { seen.push([id, ...(await a.store.tripIds())]); },
    });
    await store.removeForGood(t1 as TripId);
    expect(seen).toEqual([[t1, t1]]);
    expect(await a.store.tripIds()).toEqual([]);

    await addTrip(a, t2, "Osaka");
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    const failing = new TripStore(a.folder, {
      now: time.now,
      recordRemoval: () => { throw new Error("The device's storage is full (test)"); },
    });
    await expect(failing.removeForGood(t2 as TripId)).rejects.toThrow();
    expect(await binned(a)).toEqual([t2]);
  });

  // spec/features/trips.md, "Deleting a trip": after 30 days a trip is removed for good the next time
  // the app lists trips; the plan: expiry writes the device record first, like Delete now.
  it("writes the device's removal record before removing a trip 30 days deleted, and keeps the trip when it cannot", async () => {
    const time = clock();
    const a = device("a", time);
    await addTrip(a, t1, "Japan");
    await addTrip(a, t2, "Osaka");
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    time.advance(31 * DAY);
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    const recorded: string[] = [];
    const failing = new TripStore(a.folder, { now: time.now, recordRemoval: () => { throw new Error("full (test)"); } });
    await expect(failing.removeExpired()).rejects.toThrow();
    // Past its 30 days it is no longer listed, but the trip is still held.
    expect((await a.store.tripIds()).sort()).toEqual([t1, t2]);

    const store = new TripStore(a.folder, { now: time.now, recordRemoval: async (id) => { recorded.push(id); expect(await a.store.tripIds()).toContain(id); } });
    await store.removeExpired();
    expect(recorded).toEqual([t1]);
    expect(await binned(a)).toEqual([t2]);
  });

  it("removes a trip Deleted now from Drive at the next sync, leaving one removal record for it", async () => {
    const { drive, a } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    expect(await countWaiting(a.store, a.state, ana)).toBe(1);
    await a.sync(drive);
    expect(drive.paths().filter((p) => p.includes(t1))).toEqual([`removed/${t1}.json`]);
    expect((await drive.listRemovals()).map((r) => r.id)).toEqual([t1]);
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);
  });

  // spec/features/sync.md, "Deleting a trip": "other devices remove it at their next sync".
  it("removes a trip removed for good elsewhere at the next sync, with its kept location history, and owes Drive nothing for it", async () => {
    const { drive, a, b } = await twoSynced();
    await b.store.keepHistory(t1 as TripId, kept);
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    await a.sync(drive);
    await b.sync(drive);
    expect(await b.store.tripIds()).toEqual([t2]);
    expect(await b.store.keptHistory(t1 as TripId)).toBeUndefined();
    expect(await countWaiting(b.store, b.state, ana)).toBe(0);
    // And nothing brings it back.
    await b.sync(drive);
    await a.sync(drive);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`))).toEqual([]);
  });

  // The plan, rev 2 item 2: "A removal record beats a restore made elsewhere (removed for good means for good)".
  it("removes a trip for good even when another device restored it after", async () => {
    const { time, drive, a, b } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.sync(drive);
    await b.sync(drive);
    await a.store.removeForGood(t1 as TripId);
    await a.sync(drive);
    time.advance(DAY);
    await b.store.restore(t1 as TripId);
    await b.store.rename(t1 as TripId, "Japan, edited after the removal");
    await b.sync(drive);
    expect(await b.store.tripIds()).toEqual([t2]);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`))).toEqual([]);
  });

  // spec/features/sync.md, "Deleting a trip", "After 30 days": "the first signed-in device to sync
  // after the 30 days removes it from Drive". The plan: expiry is judged in the run on the merged
  // deleted.json of every trip on either side.
  it("removes from Drive a trip 30 days in Recently deleted there, without bringing it down", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka");
    await a.sync(drive);
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.sync(drive);

    time.advance(31 * DAY);
    const b = device("b", time);
    drive.calls.length = 0;
    await b.sync(drive);
    expect(await b.store.tripIds()).toEqual([t2]);
    expect(drive.calls.filter((c) => c.startsWith(`readPhoto ${t1}`))).toEqual([]);
    expect(drive.paths().filter((p) => p.includes(t1))).toEqual([`removed/${t1}.json`]);

    // "A device that was offline throughout removes its copy at its next sync."
    await a.sync(drive);
    expect(await a.store.tripIds()).toEqual([t2]);
  });

  it("keeps a trip restored on another device, though its copy here has been deleted for 30 days", async () => {
    const { time, drive, a, b } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.sync(drive);
    await b.sync(drive);
    time.advance(29 * DAY);
    await b.store.restore(t1 as TripId);
    await b.sync(drive);
    time.advance(2 * DAY);
    // A has not heard of the restore, and the app lists trips before it syncs.
    await a.store.removeExpired();
    expect(await a.store.tripIds()).toContain(t1);
    expect(await listed(a)).toEqual([t2]);
    expect(await binned(a)).toEqual([]);
    await a.sync(drive);
    await b.sync(drive);
    expect(await listed(a)).toEqual([t1, t2]);
    expect(await listed(b)).toEqual([t1, t2]);
    expect(drive.paths()).toContain(`${t1}/trip.json`);
    expect(drive.paths()).not.toContain(`removed/${t1}.json`);
  });

  it("removes at the next sync a synced trip listed past its 30 days, without reading it", async () => {
    const { time, drive, a } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.sync(drive);
    time.advance(31 * DAY);
    await a.store.removeExpired();
    drive.calls.length = 0;
    await a.sync(drive);
    expect(await a.store.tripIds()).toEqual([t2]);
    expect(drive.calls.filter((c) => c.startsWith(`read`) && c.includes(t1))).toEqual([]);
    expect(drive.paths().filter((p) => p.includes(t1))).toEqual([`removed/${t1}.json`]);
  });

  // The plan, rev 3 item 1: a device trip with a removal record in Drive and no copy agreed with this
  // account (an import, or one made apart) is kept under a new id, as Keep both does, and uploaded;
  // the record still removes the old id elsewhere.
  it("keeps as '<name> (copy)' a trip this account removed for good that the device never synced with it", async () => {
    const { drive, a } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    await a.sync(drive);

    const time = clock(T0 + 2 * DAY);
    const c = device("c", time);
    await addTrip(c, t1, "Japan", 1);
    expect(await c.sync(drive)).toEqual(synced);
    const trips = await c.store.list();
    expect(trips.map((t) => t.id).sort()).toEqual(["c-made-1", t2]);
    expect(await contentsOf(c, "c-made-1")).toMatchObject({ trip: { id: "c-made-1", name: "Japan (copy)" } });
    expect(drive.paths()).toContain("c-made-1/trip.json");
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`))).toEqual([]);
    expect(drive.paths()).toContain(`removed/${t1}.json`);
  });

  // spec/platform.md, "The interface language": the suffix of the language the run is given.
  it("names that trip with the suffix it is given", async () => {
    const { drive, a } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    await a.sync(drive);

    const c = device("c", clock(T0 + 2 * DAY));
    await addTrip(c, t1, "Japan", 1);
    expect(await c.sync(drive, { copySuffix: () => "（副本）" })).toEqual(synced);
    expect(await contentsOf(c, "c-made-1")).toMatchObject({ trip: { name: "Japan（副本）" } });
  });
});

// The user's decision (replacing the plan's "Recently deleted included" for uploads): a trip in
// Recently deleted that was never uploaded to the account is not uploaded while it stays there. It
// stays on the device only, keeps its countdown there, and can be restored or deleted there; other
// devices never see it. Restored while signed in, it is a local trip like any other and uploads.
describe("trips in Recently deleted never uploaded", () => {
  /** A device with Japan and with Osaka already in Recently deleted, at its first sign-in. */
  async function firstSignInWithBinned() {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka", 1);
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    const deleted = (await allFiles(a.folder))[`${t2}/deleted.json`];
    time.advance(3 * DAY);
    expect(await a.sync(drive)).toEqual(synced);
    return { time, drive, a, deleted };
  }

  it("leaves a trip already in Recently deleted at the first sign-in on the device, keeping its countdown", async () => {
    const { drive, a, deleted } = await firstSignInWithBinned();
    expect(drive.paths().filter((p) => p.startsWith(`${t2}/`))).toEqual([]);
    expect(drive.calls.filter((c) => c.includes(t2))).toEqual([]);
    expect(await binned(a)).toEqual([t2]);
    expect((await allFiles(a.folder))[`${t2}/deleted.json`]).toBe(deleted);
  });

  it("never counts such a trip as waiting, nor shows it to another device", async () => {
    const { drive, a, time } = await firstSignInWithBinned();
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);
    const b = device("b", time);
    await b.sync(drive);
    expect(await b.store.tripIds()).toEqual([t1]);
    // Still not after more syncs.
    await a.sync(drive);
    expect(drive.paths().filter((p) => p.startsWith(`${t2}/`))).toEqual([]);
  });

  it("uploads such a trip once it is restored while signed in", async () => {
    const { drive, a, time } = await firstSignInWithBinned();
    await a.store.restore(t2 as TripId);
    expect(await countWaiting(a.store, a.state, ana)).toBe(1);
    await a.sync(drive);
    expect(drive.paths()).toContain(`${t2}/trip.json`);
    expect(drive.paths().filter((p) => p.startsWith(`${t2}/photos/`))).toHaveLength(1);
    const b = device("b", time);
    await b.sync(drive);
    expect((await b.store.list()).map((t) => t.id).sort()).toEqual([t1, t2]);
  });

  it("writes no removal record to Drive when such a trip is Deleted now", async () => {
    const { drive, a } = await firstSignInWithBinned();
    await a.store.removeForGood(t2 as TripId);
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);
    await a.sync(drive);
    expect(await drive.listRemovals()).toEqual([]);
    expect(drive.paths().filter((p) => p.includes(t2))).toEqual([]);
  });

  it("removes such a trip after its 30 days on the device alone, writing nothing to Drive", async () => {
    const { drive, a, time } = await firstSignInWithBinned();
    time.advance(28 * DAY);
    await a.store.removeExpired();
    expect(await a.store.tripIds()).toEqual([t1]);
    await a.sync(drive);
    expect(await drive.listRemovals()).toEqual([]);
  });
});

describe("copies that cannot be read", () => {
  // The plan, rev 2 item 1: a trip whose device or Drive copy fails its check, is a newer version,
  // or names another trip than its folder is skipped: not merged, nothing written on either side;
  // the others sync.
  const brokenInDrive: [string, (id: string) => string, "invalid" | "newer-version"][] = [
    ["trip.json that is not JSON", () => "{not json", "invalid"],
    ["trip.json of a newer version", (id) => JSON.stringify({ schemaVersion: 99, trip: { id, name: "Future" } }), "newer-version"],
    ["trip.json naming another trip", () => JSON.stringify({ schemaVersion: 1, trip: { id: "someone-else", name: "X", homeZone: "Asia/Tokyo" }, places: [], logs: [], photos: [] }), "invalid"],
  ];

  it.each(brokenInDrive)("skips a trip whose Drive %s, writing nothing on either side, and syncs the others", async (_what, broken, reason) => {
    const { drive, a } = await twoSynced();
    drive.put(`${t1}/trip.json`, broken(t1));
    await a.store.rename(t1 as TripId, "Japan, edited here");
    await a.store.rename(t2 as TripId, "Osaka, edited here");
    const before = (await allFiles(a.folder))[`${t1}/trip.json`];

    const result = await a.sync(drive);
    expect(result).toMatchObject({ kind: "synced", skipped: [{ id: t1, reason }] });
    expect(await drive.read(`${t1}/trip.json`)?.text()).toBe(broken(t1));
    expect((await allFiles(a.folder))[`${t1}/trip.json`]).toBe(before);
    expect((await contentsOf(a, t2)).trip.name).toBe("Osaka, edited here");
    expect(await drive.read(`${t2}/trip.json`)?.text()).toBe((await allFiles(a.folder))[`${t2}/trip.json`]);
  });

  it("skips a trip whose deleted.json in Drive cannot be read", async () => {
    const { drive, a } = await twoSynced();
    drive.put(`${t1}/deleted.json`, "{broken");
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    const result = await a.sync(drive);
    expect(result).toMatchObject({ kind: "synced", skipped: [{ id: t1, reason: "invalid" }] });
    expect(await drive.read(`${t1}/deleted.json`)?.text()).toBe("{broken");
  });

  it("never uploads a trip the device cannot read, nor writes over it from Drive", async () => {
    const { drive, a, b } = await twoSynced();
    await a.folder.write("trip-9/trip.json", new Blob(["{broken on a"]));
    expect(await a.sync(drive)).toMatchObject({ kind: "synced", skipped: [{ id: "trip-9", reason: "invalid" }] });
    expect(drive.paths().filter((p) => p.startsWith("trip-9/"))).toEqual([]);

    await addTrip(b, "trip-9", "Made on b");
    await b.sync(drive);
    await a.sync(drive);
    expect(await (await a.folder.read("trip-9/trip.json"))?.text()).toBe("{broken on a");
    expect(JSON.parse((await drive.read("trip-9/trip.json")?.text()) ?? "{}")).toMatchObject({ trip: { name: "Made on b" } });
  });
});

describe("Drive and the device changing during a run", () => {
  // The plan, rev 2 item 6: duplicate folders for one trip are merged, extras removed.
  it("merges two folders Drive holds for one trip into one", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, t1, "Japan", 1);
    await a.sync(drive);
    // b uploaded the same trip into a second folder, with a log and a photo of its own.
    await b.sync(drive);
    await edit(b, t1, (c) => {
      const p = photoOf(t1, "from-b", 7, 300);
      return { ...c, logs: [...c.logs, logOf(t1, "from-b", 300)], photos: [...c.photos, p] };
    });
    const extra = photoOf(t1, "from-b", 7, 300);
    await b.store.savePhoto(extra, copyOf(extra));
    const bFiles = await allFiles(b.folder);
    drive.addCopy(t1 as TripId, { "trip.json": bFiles[`${t1}/trip.json`] ?? "", [`photos/${nameOf(extra)}`]: "jpeg of b" });

    expect(await a.sync(drive)).toEqual(synced);
    expect((await drive.list()).filter((t) => t.id === t1)).toHaveLength(1);
    expect((await contentsOf(a, t1)).logs.map((l) => l.id)).toContain("from-b");
    expect(drive.paths()).toContain(`${t1}/photos/${nameOf(extra)}`);
    expect(Object.keys(await allFiles(a.folder))).toContain(`${t1}/photos/${nameOf(extra)}`);
  });

  it("skips a trip whose trip.json changed in Drive between listing and writing, and merges it next time", async () => {
    const { drive, a, b } = await twoSynced();
    await edit(b, t2, (c) => ({ ...c, logs: [...c.logs, logOf(t2, "from-b", 50)] }));
    const fromB = (await allFiles(b.folder))[`${t2}/trip.json`] ?? "";
    await a.store.rename(t2 as TripId, "Osaka, renamed on a");
    drive.before("writeRecord", () => { drive.put(`${t2}/trip.json`, fromB); });

    expect(await a.sync(drive)).toMatchObject({ kind: "synced", skipped: [{ id: t2, reason: "changed" }] });
    expect(await drive.read(`${t2}/trip.json`)?.text()).toBe(fromB);

    expect(await a.sync(drive)).toEqual(synced);
    const merged = JSON.parse((await drive.read(`${t2}/trip.json`)?.text()) ?? "{}") as { trip: { name: string }; logs: { id: string }[] };
    expect(merged.trip.name).toBe("Osaka, renamed on a");
    expect(merged.logs.map((l) => l.id)).toEqual(["from-b"]);
  });

  // The plan, rev 2 item 13: local writes hold the trip's work lock; a trip with work running or an
  // edit form open is skipped this round.
  it("skips a trip with work running, touching neither side, and syncs it once the work is done", async () => {
    const { drive, a, b } = await twoSynced();
    await b.store.rename(t1 as TripId, "Japan, renamed on b");
    await b.sync(drive);
    await a.store.rename(t2 as TripId, "Osaka, renamed on a");
    await edit(a, t1, (c) => ({ ...c, logs: [...c.logs, logOf(t1, "from-a", 400)] }));
    const held = (await allFiles(a.folder))[`${t1}/trip.json`];
    const driveHeld = await drive.read(`${t1}/trip.json`)?.text();
    let taken = 0;
    let released = 0;
    const lock = (id: TripId) => {
      if (id === t1) return undefined;
      taken += 1;
      return () => { released += 1; };
    };

    expect(await a.sync(drive, { lock })).toMatchObject({ kind: "synced", skipped: [{ id: t1, reason: "busy" }] });
    expect((await allFiles(a.folder))[`${t1}/trip.json`]).toBe(held);
    expect(await drive.read(`${t1}/trip.json`)?.text()).toBe(driveHeld);
    expect((await contentsOf(b, t2)).trip.name).toBe("Osaka");
    await b.sync(drive);
    expect((await contentsOf(b, t2)).trip.name).toBe("Osaka, renamed on a");
    expect(released).toBe(taken);

    expect(await a.sync(drive)).toEqual(synced);
    expect((await contentsOf(a, t1)).trip.name).toBe("Japan, renamed on b");
    expect((await contentsOf(a, t1)).logs.map((l) => l.id)).toContain("from-a");
  });

  it("never overwrites an edit made on the device while the run was going", async () => {
    const { drive, a, b } = await twoSynced();
    await edit(b, t2, (c) => ({ ...c, logs: [...c.logs, logOf(t2, "from-b", 50)] }));
    await b.sync(drive);
    drive.before("readRecord", async () => { await a.store.rename(t2 as TripId, "Renamed while syncing"); });
    await a.sync(drive);
    expect((await contentsOf(a, t2)).trip.name).toBe("Renamed while syncing");

    await a.sync(drive);
    const done = await contentsOf(a, t2);
    expect(done.trip.name).toBe("Renamed while syncing");
    expect(done.logs.map((l) => l.id)).toEqual(["from-b"]);
  });
});

describe("failures", () => {
  // spec/features/sync.md, "Failure"; the plan, rev 2 item 8: errors come back as their kind.
  it.each(["offline", "unauthorized", "quota", "forbidden", "server"] as const)("ends with %s when Drive fails so", async (kind) => {
    const { drive, a } = await twoSynced();
    await a.store.rename(t1 as TripId, "Japan again");
    drive.fail(kind);
    expect(await a.sync(drive)).toMatchObject({ kind: "failed", error: kind });
  });

  it("ends with the same kind when Drive fails partway", async () => {
    const { drive, a } = await twoSynced();
    await a.store.rename(t1 as TripId, "Japan again");
    drive.fail("quota", { op: "writeRecord" });
    expect(await a.sync(drive)).toMatchObject({ kind: "failed", error: "quota" });
  });

  // The plan: "Rate limit → waits and retries by itself (status stays Syncing), Failed 'Drive is busy'
  // after 3 tries."
  it("waits and tries again when Drive is busy, and gives up after three tries", async () => {
    const { drive, a } = await twoSynced();
    await a.store.rename(t1 as TripId, "Japan again");
    const waits: number[] = [];
    const sleep = (ms: number) => { waits.push(ms); return Promise.resolve(); };

    drive.fail("rate", { times: 2 });
    expect(await a.sync(drive, { sleep })).toEqual(synced);
    expect(waits.length).toBe(2);
    expect(waits.every((ms) => ms > 0)).toBe(true);
    expect((await driveFiles(drive))[`${t1}/trip.json`]).toContain("Japan again");

    waits.length = 0;
    await a.store.rename(t1 as TripId, "Japan once more");
    drive.fail("rate");
    expect(await a.sync(drive, { sleep })).toMatchObject({ kind: "failed", error: "rate" });
    expect(waits.length).toBeGreaterThanOrEqual(2);
    expect(waits.length).toBeLessThanOrEqual(3);
  });

  // spec/features/sync.md, "Failure": "A sync that fails leaves the local copy untouched and tries
  // again later"; the plan: it keeps the state as it was.
  it("leaves the device's trips and what waits to sync as they were when a run fails", async () => {
    const { drive, a, b } = await twoSynced();
    await edit(b, t2, (c) => ({ ...c, logs: [...c.logs, logOf(t2, "from-b", 50)] }));
    await addTrip(b, t3, "Lisbon", 1);
    await b.store.moveToRecentlyDeleted(t1 as TripId);
    await b.sync(drive);
    await a.store.rename(t1 as TripId, "Japan, renamed on a");
    const files = await allFiles(a.folder);
    const records = Object.fromEntries(Object.entries(files).filter(([p]) => /(trip|deleted)\.json$/.test(p)));
    const waiting = await countWaiting(a.store, a.state, ana);
    const at = syncedAt(a.state, ana);

    drive.fail("server", { op: "writeRecord" });
    expect(await a.sync(drive)).toMatchObject({ kind: "failed", error: "server" });
    const after = await allFiles(a.folder);
    expect(Object.fromEntries(Object.entries(after).filter(([p]) => /(trip|deleted)\.json$/.test(p)))).toEqual(records);
    expect(await listed(a)).toEqual([t1, t2]);
    expect(await binned(a)).toEqual([]);
    expect(await countWaiting(a.store, a.state, ana)).toBe(waiting);
    expect(syncedAt(a.state, ana)).toBe(at);

    drive.heal();
    expect(await a.sync(drive)).toEqual(synced);
    expect(await listed(a)).toEqual([t2, t3]);
  });

  // The plan, rev 2 item 11: "has synced to an account" is the first successful write to Drive, recorded at once.
  it("counts the device as synced to the account from its first write, even if the run then fails", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan");
    await addTrip(a, t2, "Osaka");
    drive.fail("server", { op: "writeRecord", after: 1 });
    expect(await a.sync(drive)).toMatchObject({ kind: "failed" });
    expect(hasSyncedTo(a.state, ana)).toBe(true);
  });

  // spec/features/sync.md, "Signing in": "Signing out stops sync"; the plan: it writes nothing more.
  it("stops, writing nothing more, when the user signs out partway", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 2);
    await addTrip(a, t2, "Osaka", 2);
    await addTrip(a, t3, "Lisbon", 2);
    const signOut = new AbortController();
    let at = -1;
    drive.before("writePhoto", () => {
      at = drive.calls.length;
      signOut.abort();
    });
    expect(await a.sync(drive, { signal: signOut.signal })).toEqual({ kind: "stopped" });
    expect(at).toBeGreaterThan(-1);
    expect(writesIn(drive.calls.slice(at))).toEqual([]);
  });
});

describe("the trips waiting to sync", () => {
  it("counts every trip before the first sync, none after, and each trip changed since", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka");
    await addTrip(a, t3, "Lisbon");
    expect(await countWaiting(a.store, a.state, ana)).toBe(3);
    await a.sync(drive);
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);

    await a.store.rename(t1 as TripId, "Japan again");
    await a.store.rename(t1 as TripId, "Japan, third name");
    expect(await countWaiting(a.store, a.state, ana)).toBe(1);
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    expect(await countWaiting(a.store, a.state, ana)).toBe(2);
    await a.store.moveToRecentlyDeleted(t3 as TripId);
    await a.store.removeForGood(t3 as TripId);
    expect(await countWaiting(a.store, a.state, ana)).toBe(3);
    await a.sync(drive);
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);
  });

  it("counts nothing for a trip brought down from Drive", async () => {
    const { a, b, drive } = await twoSynced();
    await a.store.rename(t1 as TripId, "Japan again");
    await a.sync(drive);
    await b.sync(drive);
    expect(await countWaiting(b.store, b.state, ana)).toBe(0);
  });

  // The plan, rev 2 item 9: the state is kept on the device, so after a reload the panel still reads
  // "Synced at 14:32" with nothing waiting.
  it("reads the same after the state is kept and read back, as after a reload", async () => {
    const { a, drive } = await twoSynced();
    await a.store.rename(t1 as TripId, "Japan again");
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
    saveSyncState(a.state, storage);
    expect([...kept.keys()]).toEqual(["travelkept.sync"]);
    const back = readSyncState(storage);
    expect(await countWaiting(a.store, back, ana)).toBe(1);
    expect(syncedAt(back, ana)).toBe(syncedAt(a.state, ana));
    expect(hasSyncedTo(back, ana)).toBe(true);
    a.state = back;
    expect(await a.sync(drive)).toEqual(synced);
  });

  it("reads a device with nothing kept as one that never synced", () => {
    const state = readSyncState({ getItem: () => null });
    expect(hasSyncedTo(state, ana)).toBe(false);
    expect(lastAccount(state)).toBeUndefined();
    expect(pendingQuestion(state)).toBeUndefined();
  });
});

describe("another account", () => {
  /**
   * A device that synced trip-1 and trip-2 with ana, then deleted trip-2 (synced, so in Recently
   * deleted in ana's Drive too), and made trip-3 since, signed out.
   */
  async function syncedWithAna() {
    const time = clock();
    const anaDrive = fakeRemoteTrips();
    const boDrive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka");
    await a.sync(anaDrive);
    await a.store.moveToRecentlyDeleted(t2 as TripId);
    await a.sync(anaDrive);
    await addTrip(a, t3, "Lisbon");
    // bo's own trip, from bo's other device.
    const other = device("bo's phone", time, bo);
    await addTrip(other, "bo-trip", "Seoul");
    await other.sync(boDrive);
    const all = async () => a.store.tripIds();
    return { time, anaDrive, boDrive, a, all };
  }

  // The user's decision (PR 4, replacing December's "uploads with no question"): a device's first
  // sign-in with trips on it asks the same question as another account, counting the same trips.
  it("asks at a device's first sign-in with trips on it, counting all but those in Recently deleted", () => {
    const fresh = noteBinned(newSyncState(), [t3 as TripId]);
    expect(pendingQuestion(signingIn(fresh, ana, [t1, t2, t3] as TripId[]))).toEqual({ email: ana, trips: 2 });
  });

  it("asks nothing at a first sign-in with no trip on the device, nor with only trips in Recently deleted", () => {
    expect(pendingQuestion(signingIn(newSyncState(), ana, []))).toBeUndefined();
    expect(pendingQuestion(signingIn(noteBinned(newSyncState(), [t3 as TripId]), ana, [t3 as TripId]))).toBeUndefined();
  });

  it("asks nothing when signing in again to the same account", async () => {
    const { a, all } = await syncedWithAna();
    expect(pendingQuestion(signingIn(a.state, ana, await all()))).toBeUndefined();
  });

  it("uploads the device's trips on Upload at a first sign-in, not those in Recently deleted, and pulls the account's beside them", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const other = device("ana's phone", time);
    await addTrip(other, "seoul", "Seoul");
    await other.sync(drive);
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await addTrip(a, t2, "Osaka");
    await addTrip(a, t3, "Lisbon");
    await a.store.moveToRecentlyDeleted(t3 as TripId);
    const mine = await a.store.tripIds();
    a.state = noteBinned(a.state, [t3 as TripId]);
    a.state = answerQuestion(signingIn(a.state, ana, mine), "upload", mine);
    expect(pendingQuestion(a.state)).toBeUndefined();
    expect(await a.sync(drive)).toEqual(synced);
    expect((await drive.list()).map((t) => t.id).sort()).toEqual(["seoul", t1, t2]);
    expect(await a.store.tripIds()).toContain("seoul");
  });

  // The plan, rev 2 item 12, with the user's decision on Recently deleted: N counts every trip on
  // the device not yet that account's, except one in Recently deleted, which is never uploaded to an
  // account it was not uploaded to while it stays there.
  it("asks before uploading to another account, counting the trips not yet that account's, leaving out Recently deleted", async () => {
    const { a, all } = await syncedWithAna();
    expect(lastAccount(a.state)).toBe(ana);
    const asked = signingIn(a.state, bo, await all());
    expect(pendingQuestion(asked)).toEqual({ email: bo, trips: 2 });
  });

  it("keeps the question until it is answered, across a reload", async () => {
    const { a, all } = await syncedWithAna();
    const asked = signingIn(a.state, bo, await all());
    const kept = new Map<string, string>();
    saveSyncState(asked, { setItem: (k, v) => { kept.set(k, v); } });
    expect(pendingQuestion(readSyncState({ getItem: (k) => kept.get(k) ?? null }))).toEqual({ email: bo, trips: 2 });
  });

  it("asks nothing when no trip on the device waits to be uploaded", async () => {
    const { a } = await syncedWithAna();
    expect(pendingQuestion(signingIn(a.state, bo, []))).toBeUndefined();
  });

  it("uploads the device's trips to the new account on Upload, not those in Recently deleted, and pulls its trips beside them", async () => {
    const { boDrive, a, all } = await syncedWithAna();
    a.state = answerQuestion(signingIn(a.state, bo, await all()), "upload", await all());
    expect(pendingQuestion(a.state)).toBeUndefined();
    expect(await a.sync(boDrive, { account: bo })).toEqual(synced);
    expect((await boDrive.list()).map((t) => t.id).sort()).toEqual(["bo-trip", t1, t3]);
    expect(await a.store.tripIds()).toContain("bo-trip");
    // Japan and Lisbon are bo's now. Osaka, ana's and in Recently deleted, is not listed, so it is
    // not counted as kept on this device only.
    expect(keptOnDevice(a.state, bo, (await a.store.list()).map((t) => t.id))).toBe(0);
  });

  // spec/features/sync.md, "Signing in": "if not, they stay on the device and do not sync, and the
  // new account's trips are pulled beside them"; the plan, rev 2 item 4: they stay with the old
  // account, and signing back in to it syncs them again.
  it("keeps the device's trips off the new account on Keep, pulls its trips beside them, and syncs them again with the first account", async () => {
    const { anaDrive, boDrive, a, all } = await syncedWithAna();
    a.state = answerQuestion(signingIn(a.state, bo, await all()), "keep", await all());
    expect(await a.sync(boDrive, { account: bo })).toEqual(synced);
    expect((await boDrive.list()).map((t) => t.id)).toEqual(["bo-trip"]);
    expect(await a.store.tripIds()).toContain("bo-trip");
    expect(keptOnDevice(a.state, bo, [t1, t3] as TripId[])).toBe(2);

    // Edits to them are not counted for the new account, nor synced to it.
    await a.store.rename(t1 as TripId, "Japan, renamed while bo");
    expect(await countWaiting(a.store, a.state, bo)).toBe(0);
    await a.sync(boDrive, { account: bo });
    expect((await boDrive.list()).map((t) => t.id)).toEqual(["bo-trip"]);
    // A trip made now syncs with the account signed in.
    await addTrip(a, "made-as-bo", "Busan");
    expect(await countWaiting(a.store, a.state, bo)).toBe(1);
    await a.sync(boDrive, { account: bo });
    expect((await boDrive.list()).map((t) => t.id).sort()).toEqual(["bo-trip", "made-as-bo"]);

    // Back with ana: her trips sync again, and bo's are hers only if she says so.
    const back = signingIn(a.state, ana, await all());
    expect(pendingQuestion(back)).toEqual({ email: ana, trips: 2 });
    a.state = answerQuestion(back, "keep", await all());
    expect(await a.sync(anaDrive)).toEqual(synced);
    expect(JSON.parse((await anaDrive.read(`${t1}/trip.json`)?.text()) ?? "{}")).toMatchObject({ trip: { name: "Japan, renamed while bo" } });
    expect((await anaDrive.list()).map((t) => t.id).sort()).toEqual([t1, t2, t3]);
    expect(keptOnDevice(a.state, ana, await all())).toBe(2);
  });

  it("never removes a trip of another account for a removal in this account's Drive", async () => {
    const { boDrive, a, all } = await syncedWithAna();
    await boDrive.writeRemoval({ id: t1 as TripId, at: changeTime(T0 + DAY) });
    a.state = answerQuestion(signingIn(a.state, bo, await all()), "keep", await all());
    await a.sync(boDrive, { account: bo });
    expect(await a.store.tripIds()).toContain(t1);
  });
});

// The user's decision (PR 4): a device that has never exchanged a trip with an account asks at its
// next sign-in as at a first one, whichever account it is.
describe("a device that never synced", () => {
  it("asks at the next sign-in after a run that moved nothing, as at a first sign-in", async () => {
    const time = clock();
    const a = device("a", time);
    expect(await a.sync(fakeRemoteTrips())).toEqual(synced);
    expect(hasSyncedTo(a.state, ana)).toBe(false);
    await addTrip(a, t1, "Japan");
    expect(pendingQuestion(signingIn(a.state, bo, [t1 as TripId]))).toEqual({ email: bo, trips: 1 });
  });
});

// spec/trip-format.md, "Where the folders live", "In Drive": a removal record that cannot be read
// may say anything of its trip, so the trip is left alone on both sides.
describe("a removal record that cannot be read", () => {
  it.each([
    ["is not JSON", "{broken"],
    ["is from a newer version", JSON.stringify({ schemaVersion: 2, id: t1, at: "2026-12-01T00:00:00Z" })],
    ["names another trip", JSON.stringify({ schemaVersion: 1, id: t2, at: "2026-12-01T00:00:00Z" })],
  ])("skips the trip its file names when it %s", async (_what, text) => {
    const { drive, a, b } = await twoSynced();
    drive.put(`removed/${t1}.json`, text);
    await a.store.rename(t1 as TripId, "Japan, edited here");
    await a.store.rename(t2 as TripId, "Osaka, edited here");

    expect(await a.sync(drive)).toMatchObject({ kind: "synced", skipped: [{ id: t1, reason: "removal" }] });
    expect(drive.calls.filter((c) => c.includes(t1))).toEqual([]);
    expect((await contentsOf(a, t1)).trip.name).toBe("Japan, edited here");
    expect((await driveFiles(drive))[`${t2}/trip.json`]).toContain("Osaka, edited here");
    expect(await listed(b)).toContain(t1);

    const time = clock();
    const c = device("c", time);
    expect(await c.sync(drive)).toMatchObject({ kind: "synced", skipped: [{ id: t1, reason: "removal" }] });
    expect(await c.store.tripIds()).toEqual([t2]);
  });
});

// spec/features/sync.md, "Signing in": the old account's Drive keeps its copy of a trip uploaded to
// another account, and it is not merged back while this device holds the trip as the other's.
describe("a trip in two accounts", () => {
  it("skips the old account's copy while the device holds the trip, and takes it once it does not", async () => {
    const time = clock();
    const anaDrive = fakeRemoteTrips();
    const boDrive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 1);
    await a.sync(anaDrive);
    a.state = answerQuestion(signingIn(a.state, bo, [t1 as TripId]), "upload", [t1 as TripId]);
    await a.sync(boDrive, { account: bo });
    await a.store.rename(t1 as TripId, "Japan, renamed for bo");
    a.state = answerQuestion(signingIn(a.state, ana, [t1 as TripId]), "keep", [t1 as TripId]);

    anaDrive.calls.length = 0;
    expect(await a.sync(anaDrive)).toEqual(synced);
    expect(anaDrive.calls.filter((c) => c.includes(t1))).toEqual([]);
    expect((await contentsOf(a, t1)).trip.name).toBe("Japan, renamed for bo");

    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.store.removeForGood(t1 as TripId);
    expect(await a.sync(anaDrive)).toEqual(synced);
    expect((await contentsOf(a, t1)).trip.name).toBe("Japan");
    expect(await listed(a)).toEqual([t1]);
  });
});

// spec/features/sync.md, "Deleting a trip", "Edits after a delete".
describe("an edit made elsewhere after a delete", () => {
  it("leaves the trip in Recently deleted, and restoring shows the edit", async () => {
    const { time, drive, a, b } = await twoSynced();
    await a.store.moveToRecentlyDeleted(t1 as TripId);
    await a.sync(drive);
    time.advance(DAY);
    await b.store.rename(t1 as TripId, "Japan, edited after the delete");
    await b.sync(drive);
    await a.sync(drive);
    expect(await binned(a)).toEqual([t1]);
    expect(await binned(b)).toEqual([t1]);

    await a.store.restore(t1 as TripId);
    await a.sync(drive);
    await b.sync(drive);
    for (const dev of [a, b]) {
      expect(await listed(dev)).toEqual([t1, t2]);
      expect((await contentsOf(dev, t1)).trip.name).toBe("Japan, edited after the delete");
    }
  });
});
