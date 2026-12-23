import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { KeptHistory, LogId, Photo, PhotoId, TripContents, TripId } from "../domain";
import { TripStore, fakeFolder, type Folder } from "./trip-store";

// Keeping the part of a location history covering a trip on the device: spec/trip-format.md,
// "Where the folders live" ("Kept location history") and "Deleting"; spec/features/location-history.md,
// "What is kept" (where, never in an export, a kept part that cannot be read, forgetting, deleting
// the trip, replacing from an archive and keeping both). What is kept is decided in
// src/domain/kept-history.test.ts.
//
// TripStore methods:
//   keptHistory(id): Promise<{ ok: true; kept: KeptHistory } | { ok: false; error: unknown } | undefined>
//   keepHistory(id, kept): Promise<void>
//   forgetHistory(id): Promise<void>
// The file is `.history/<trip id>.json` at the top of the folder, beside the trips' folders.

const tripId = "trip-1" as TripId;
const otherId = "trip-2" as TripId;
const at = { instant: Date.UTC(2026, 9, 1, 3), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" } as const;
const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: at,
  timeSource: "metadata",
  coords: { kind: "absent" },
};
const contents: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: at, createdAt: 0 }],
  photos: [photo],
};
const other: TripContents = { ...contents, trip: { ...contents.trip, id: otherId, name: "Osaka" }, logs: [{ ...contents.logs[0], tripId: otherId } as TripContents["logs"][number]], photos: [{ ...photo, tripId: otherId }] };

/** Distinctive coordinates, so a file holding them is easy to find. */
const kept: KeptHistory = {
  days: [{ first: "2026-10-01", last: "2026-10-01" }, { first: "2026-10-09", last: "2026-10-12" }],
  history: {
    stays: [{ start: Date.UTC(2026, 9, 1, 2), end: Date.UTC(2026, 9, 1, 4), lat: 35.0123, lng: 135.7891 }],
    points: [{ instant: Date.UTC(2026, 9, 1, 5), lat: 35.0456, lng: 135.7654 }, { instant: Date.UTC(2026, 9, 10, 3), lat: 34.9876, lng: 135.6543 }],
  },
};
const otherKept: KeptHistory = { days: [{ first: "2026-10-01", last: "2026-10-01" }], history: { stays: [], points: [{ instant: Date.UTC(2026, 9, 1, 6), lat: 34.6871, lng: 135.5259 }] } };

async function storeWith(...trips: TripContents[]): Promise<{ folder: Folder; store: TripStore }> {
  const folder = fakeFolder();
  const store = new TripStore(folder);
  for (const c of trips) await store.save({ contents: c, unknown: new Map() });
  await store.savePhoto(photo, new Blob(["jpeg"]));
  return { folder, store };
}

/** Every file in `folder`, by path. */
async function filesOf(folder: Folder, dir = ""): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const name of await folder.list(dir)) {
    const path = dir === "" ? name : `${dir}/${name}`;
    const blob = await folder.read(path);
    if (blob) files[path] = await blob.text();
    else Object.assign(files, await filesOf(folder, path));
  }
  return files;
}

/** A folder that records each write and remove, and fails the remove of `failRemove`. */
function recorded(failRemove?: string): { folder: Folder; ops: string[] } {
  const inner = fakeFolder();
  const ops: string[] = [];
  return {
    ops,
    folder: {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: async (path, data) => {
        ops.push(`write ${path}`);
        await inner.write(path, data);
      },
      remove: async (path) => {
        ops.push(`remove ${path}`);
        if (path === failRemove) throw new Error("The file could not be removed (test)");
        await inner.remove(path);
      },
      rename: (from, to) => inner.rename(from, to),
    },
  };
}

describe("TripStore keeping a trip's location history", () => {
  it("gives back what was kept, as it was kept", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("says nothing is kept for a trip that never had any", async () => {
    const { store } = await storeWith(contents);
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("keeps it in .history at the top of the storage, never inside the trip's folder", async () => {
    const { folder, store } = await storeWith(contents);
    const before = Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/")));
    await store.keepHistory(tripId, kept);

    expect(await folder.list(".history")).toEqual(["trip-1.json"]);
    const after = Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/")));
    expect(after).toEqual(before);
    expect(JSON.stringify(after)).not.toContain("35.0456");
  });

  it("replaces what was kept with what it is given next", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);
    await store.keepHistory(tripId, otherKept);
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept: otherKept });
  });

  it("keeps each trip's apart", async () => {
    const { store } = await storeWith(contents, other);
    await store.keepHistory(tripId, kept);
    await store.keepHistory(otherId, otherKept);
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
    expect(await store.keptHistory(otherId)).toEqual({ ok: true, kept: otherKept });
  });

  // "A dot cannot start a trip's identifier, so it is never read as a trip or as a folder a stopped import left."
  it("never lists .history as a trip", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);
    expect(await store.tripIds()).toEqual([tripId]);
    expect((await store.list()).map((t) => t.id)).toEqual([tripId]);
  });

  it("never lists .history as a trip once the trip it was kept for is gone", async () => {
    const folder = fakeFolder();
    await folder.write(".history/trip-9.json", new Blob([JSON.stringify(otherKept)]));
    const store = new TripStore(folder);
    expect(await store.tripIds()).toEqual([]);
    expect(await store.list()).toEqual([]);
  });
});

// "Forget it removes the kept part from this device at once; the trip is unchanged."
describe("TripStore.forgetHistory", () => {
  it("removes what was kept and leaves the trip as it was", async () => {
    const { folder, store } = await storeWith(contents);
    const trip = Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/")));
    await store.keepHistory(tripId, kept);

    await store.forgetHistory(tripId);

    expect(await store.keptHistory(tripId)).toBeUndefined();
    expect(await folder.list(".history")).toEqual([]);
    expect(Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/")))).toEqual(trip);
  });

  it("leaves another trip's as it was", async () => {
    const { store } = await storeWith(contents, other);
    await store.keepHistory(tripId, kept);
    await store.keepHistory(otherId, otherKept);
    await store.forgetHistory(tripId);
    expect(await store.keptHistory(otherId)).toEqual({ ok: true, kept: otherKept });
  });

  it("does nothing when nothing is kept", async () => {
    const { store } = await storeWith(contents);
    await expect(store.forgetHistory(tripId)).resolves.toBeUndefined();
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  // "'Forget it' still removes it."
  it("removes a kept file that cannot be read", async () => {
    const { folder, store } = await storeWith(contents);
    await folder.write(".history/trip-1.json", new Blob(["{ half a file"]));
    await store.forgetHistory(tripId);
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  // "A forget that fails says so ... and the part stays kept."
  it("fails with the error when the file cannot be removed, leaving it kept", async () => {
    const { folder } = recorded(".history/trip-1.json");
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.keepHistory(tripId, kept);
    await expect(store.forgetHistory(tripId)).rejects.toThrow("could not be removed");
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });
});

// "It ... is checked when read, as trip.json is; one that fails the check is an error, never read
// as nothing kept" (trip-format.md); "A kept part that cannot be read is an error" (location-history.md).
describe("TripStore.keptHistory of a file that cannot be read", () => {
  const point = { instant: Date.UTC(2026, 9, 1, 5), lat: 35, lng: 135 };
  it.each([
    ["half a file", "{ half a file"],
    ["an empty file", ""],
    ["not an object", "[1, 2, 3]"],
    ["no days", JSON.stringify({ history: { stays: [], points: [point] } })],
    ["no history", JSON.stringify({ days: [{ first: "2026-10-01", last: "2026-10-01" }] })],
    ["a day that is not a date", JSON.stringify({ days: [{ first: "yesterday", last: "2026-10-01" }], history: { stays: [], points: [point] } })],
    ["a position without a latitude", JSON.stringify({ days: [{ first: "2026-10-01", last: "2026-10-01" }], history: { stays: [], points: [{ instant: point.instant, lng: 135 }] } })],
    ["a stay with a time that is not a number", JSON.stringify({ days: [{ first: "2026-10-01", last: "2026-10-01" }], history: { stays: [{ start: "noon", end: point.instant, lat: 35, lng: 135 }], points: [] } })],
  ])("gives an error, not nothing kept, for %s", async (_, text) => {
    const { folder, store } = await storeWith(contents);
    await folder.write(".history/trip-1.json", new Blob([text]));

    const read = await store.keptHistory(tripId);

    expect(read).toMatchObject({ ok: false });
    const error = read && !read.ok ? read.error : undefined;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error | undefined)?.message ?? "").not.toBe("");
  });

  it("reads back a file it wrote itself, which passes the check", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);
    expect(await store.keptHistory(tripId)).toMatchObject({ ok: true });
  });
});

// trip-format.md, "Deleting": "removes its kept location history first, then its trip.json, then
// its folder, so a delete that stops halfway leaves ... never a kept history for a trip that is gone."
describe("TripStore.delete and the kept history", () => {
  it("removes the kept history first, then trip.json, then the folder", async () => {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));
    await store.keepHistory(tripId, kept);
    ops.length = 0;

    await store.delete(tripId);

    const removes = ops.filter((op) => op.startsWith("remove "));
    expect(removes[0]).toBe("remove .history/trip-1.json");
    expect(removes[1]).toBe("remove trip-1/trip.json");
    expect(removes.at(-1)).toBe("remove trip-1");
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("leaves another trip's kept history as it was", async () => {
    const { store } = await storeWith(contents, other);
    await store.keepHistory(tripId, kept);
    await store.keepHistory(otherId, otherKept);
    await store.delete(tripId);
    expect(await store.keptHistory(otherId)).toEqual({ ok: true, kept: otherKept });
    expect(await store.tripIds()).toEqual([otherId]);
  });

  it("leaves the trip as it was when the kept history cannot be removed", async () => {
    const { folder } = recorded(".history/trip-1.json");
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.keepHistory(tripId, kept);

    await expect(store.delete(tripId)).rejects.toThrow("could not be removed");

    expect(await store.load(tripId)).toEqual({ ok: true, file: { contents, unknown: new Map() } });
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("removes the kept history of a trip whose file cannot be read", async () => {
    const folder = fakeFolder();
    await folder.write("broken/trip.json", new Blob(["{ half a file"]));
    await folder.write(".history/broken.json", new Blob([JSON.stringify(kept)]));
    const store = new TripStore(folder);

    await store.delete("broken" as TripId);

    expect(await store.keptHistory("broken" as TripId)).toBeUndefined();
    expect(await folder.list("broken")).toEqual([]);
    expect(await folder.list(".history")).toEqual([]);
  });

  it("removes a kept history that cannot be read", async () => {
    const { folder, store } = await storeWith(contents);
    await folder.write(".history/trip-1.json", new Blob(["{ half a file"]));
    await store.delete(tripId);
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("deletes a trip that has none kept", async () => {
    const { folder, store } = await storeWith(contents);
    await store.delete(tripId);
    expect(await store.tripIds()).toEqual([]);
    expect(await folder.list("trip-1")).toEqual([]);
  });
});

// "It is never ... in an exported archive" (location-history.md, "What is kept"); "Replacing a trip
// from an archive keeps the device's kept part, as it is the same trip; 'Keep both' gives the copy none."
describe("TripStore archives and the kept history", () => {
  it("never puts the kept history in an exported archive", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);

    const entries = unzipSync(new Uint8Array(await (await store.exportArchive(tripId)).arrayBuffer()));

    const names = Object.keys(entries);
    expect(names.every((name) => name.startsWith("trip-1/"))).toBe(true);
    expect(names.some((name) => name.includes(".history"))).toBe(false);
    const text = Object.values(entries).map((bytes) => new TextDecoder().decode(bytes)).join("\n");
    for (const coordinate of ["35.0123", "135.7891", "35.0456", "34.9876"]) expect(text).not.toContain(coordinate);
  });

  it("keeps the device's kept history when the trip is replaced from an archive", async () => {
    const { store } = await storeWith(contents);
    const archive = await store.exportArchive(tripId);
    await store.keepHistory(tripId, kept);
    const read = await store.readArchive(archive);
    if (!read.ok) throw new Error(`refused: ${read.detail}`);

    await store.importArchive(read, "replace");

    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("gives the copy none when keeping both, leaving the device's trip's as it was", async () => {
    const { store } = await storeWith(contents);
    await store.keepHistory(tripId, kept);
    const read = await store.readArchive(await store.exportArchive(tripId));
    if (!read.ok) throw new Error(`refused: ${read.detail}`);

    const copyId = await store.importArchive(read, "copy", "trip-3" as TripId);

    expect(await store.keptHistory(copyId)).toBeUndefined();
    expect(await store.keptHistory(tripId)).toEqual({ ok: true, kept });
  });

  it("gives a trip imported as new none, even when the device kept one under its identifier before", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    const archive = await store.exportArchive(tripId);
    await store.keepHistory(tripId, kept);
    await store.delete(tripId);
    const read = await store.readArchive(archive);
    if (!read.ok) throw new Error(`refused: ${read.detail}`);

    await store.importArchive(read, "new");

    expect(await store.keptHistory(tripId)).toBeUndefined();
  });
});
