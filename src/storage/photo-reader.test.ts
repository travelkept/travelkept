import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, TripId } from "../domain";
import { TripStore, fakeFolder, type Folder } from "./trip-store";

// A trip's photos fill in after it opens (spec/features/timeline.md, "Photos at both sizes"): the
// reader lists the trip's photos folder once, not once per photo, and looks again, once, when a
// copy is not where the list said, so a copy renamed meanwhile (spec/trip-format.md, "Names follow
// edits") is still found by its hash. A photo with a copy is never shown as missing
// (spec/principles.md: no photo is dropped). A copy that cannot be read is an error, not a missing
// copy.

const tripId = "trip-1" as TripId;
const zone = { kind: "offset", minutes: 540 } as const;
function photo(n: number): Photo {
  return {
    id: `photo-${String(n)}` as PhotoId,
    tripId,
    logId: "log-1" as LogId,
    contentHash: String(n).padStart(12, "0").padEnd(64, "a"),
    time: { instant: Date.UTC(2026, 9, 22, 4, n), zone, zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "absent" },
  };
}

/** A folder that counts how often the trip's photos folder is listed, and can fail one read. */
function counted(failRead?: string): { folder: Folder; lists: () => number } {
  const inner = fakeFolder();
  let lists = 0;
  return {
    lists: () => lists,
    folder: {
      list: (dir) => {
        if (dir === `${tripId}/photos`) lists += 1;
        return inner.list(dir);
      },
      read: (path) => (failRead !== undefined && path.endsWith(failRead) ? Promise.reject(new Error("The disk could not be read (test)")) : inner.read(path)),
      write: (path, data) => inner.write(path, data),
      remove: (path) => inner.remove(path),
      rename: (from, to) => inner.rename(from, to),
    },
  };
}

describe("TripStore.photoReader", () => {
  it("reads every photo's copy with one listing of the trip's photos", async () => {
    const { folder, lists } = counted();
    const store = new TripStore(folder);
    const photos = [1, 2, 3, 4, 5].map(photo);
    for (const p of photos) await store.savePhoto(p, new Blob([`copy ${p.id}`]));
    const before = lists();

    const read = store.photoReader(tripId);
    const texts = await Promise.all(photos.map(async (p) => (await read(p))?.text()));

    expect(texts).toEqual(photos.map((p) => `copy ${p.id}`));
    expect(lists() - before).toBe(1);
  });

  it("gives no copy for a photo the device lacks", async () => {
    const store = new TripStore(fakeFolder());
    await store.savePhoto(photo(1), new Blob(["one"]));
    const read = store.photoReader(tripId);
    expect(await read(photo(2))).toBeUndefined();
    expect(await (await read(photo(1)))?.text()).toBe("one");
  });

  it("lists the photos at most twice in all, however many copies are missing", async () => {
    const { folder, lists } = counted();
    const store = new TripStore(folder);
    await store.savePhoto(photo(1), new Blob(["one"]));
    const before = lists();

    const read = store.photoReader(tripId);
    for (let n = 2; n < 30; n++) expect(await read(photo(n))).toBeUndefined();
    expect(await (await read(photo(1)))?.text()).toBe("one");

    expect(lists() - before).toBeLessThanOrEqual(2);
  });

  it("finds by its hash a copy renamed after the first listing", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    const [first, second] = [photo(1), photo(2)];
    await store.savePhoto(first, new Blob(["one"]));
    await store.savePhoto(second, new Blob(["two"]));
    const read = store.photoReader(tripId);
    expect(await (await read(first))?.text()).toBe("one");

    // A clock correction or a sync renames the file under a new time; its hash stays.
    const [was] = (await folder.list(`${tripId}/photos`)).filter((n) => n.includes(`_${second.contentHash.slice(0, 12)}.`));
    await folder.rename(`${tripId}/photos/${was ?? ""}`, `${tripId}/photos/2026-10-22_15-00-00_${second.contentHash.slice(0, 12)}.jpg`);

    expect(await (await read(second))?.text()).toBe("two");
  });

  it("finds a copy written after the first listing, at its first miss", async () => {
    const store = new TripStore(fakeFolder());
    await store.savePhoto(photo(1), new Blob(["one"]));
    const read = store.photoReader(tripId);
    expect(await (await read(photo(1)))?.text()).toBe("one");
    await store.savePhoto(photo(2), new Blob(["two"]));
    expect(await (await read(photo(2)))?.text()).toBe("two");
  });

  it("fails, rather than saying there is no copy, when a copy cannot be read", async () => {
    const { folder } = counted(`_${photo(1).contentHash.slice(0, 12)}.jpg`);
    const store = new TripStore(folder);
    await store.savePhoto(photo(1), new Blob(["one"]));
    await store.savePhoto(photo(2), new Blob(["two"]));
    const read = store.photoReader(tripId);
    await expect(read(photo(1))).rejects.toThrow("The disk could not be read (test)");
    expect(await (await read(photo(2)))?.text()).toBe("two");
  });

  it("finds the same copies as reading each photo alone, in any order", async () => {
    await fc.assert(
      fc.asyncProperty(fc.subarray([1, 2, 3, 4, 5, 6]), fc.shuffledSubarray([1, 2, 3, 4, 5, 6], { minLength: 6 }), async (stored, order) => {
        const store = new TripStore(fakeFolder());
        for (const n of stored) await store.savePhoto(photo(n), new Blob([`copy ${String(n)}`]));
        const read = store.photoReader(tripId);
        for (const n of order) {
          const alone = await (await store.photo(photo(n)))?.text();
          expect(await (await read(photo(n)))?.text()).toBe(alone);
        }
      }),
    );
  });
});
