import fc from "fast-check";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { tripSummary, type Log, type LogId, type Photo, type PhotoId, type TripContents, type TripId } from "../domain";
import { photoBaseName } from "./photo-names";
import { TripStore, fakeFolder, type Folder } from "./trip-store";
import { unstamped } from "../../tests/unstamped";

const tripId = "trip-1" as TripId;
const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
};
const contents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const,
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: photo.time, createdAt: 0 }],
  photos: [photo],
};

describe("TripStore", () => {
  it("keeps a trip as a folder with trip.json and its photos", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));

    expect(await folder.list("")).toEqual(["trip-1"]);
    expect((await folder.list("trip-1")).sort()).toEqual(["photos", "trip.json"]);
    expect(await folder.list("trip-1/photos")).toEqual(["2026-10-22_13-21-19_3f9a1c2e04d7.jpg"]);
    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents, unknown: new Map() } });
    expect(await (await store.photo(photo))?.text()).toBe("jpeg");
  });

  it("refuses a trip whose file names another folder", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    await folder.write("copied/trip.json", new Blob([text ?? ""]));
    expect(await store.load("copied" as TripId)).toMatchObject({ ok: false, reason: "invalid", detail: expect.stringContaining("trip.id") as string });
  });

  it("keeps one file for a photo saved twice", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.savePhoto(photo, new Blob(["first"]));
    await store.savePhoto(photo, new Blob(["second"]));
    expect(await folder.list("trip-1/photos")).toHaveLength(1);
  });

  // spec/features/trips.md, "Creating a trip": saved at once, empty.
  it("creates a new trip as a folder holding an empty trip", async () => {
    const store = new TripStore(fakeFolder());
    await store.create(contents.trip);
    expect(await store.tripIds()).toEqual([tripId]);
    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents: { trip: contents.trip, places: [], logs: [], photos: [] }, unknown: new Map() } });
  });

  it("refuses to create a trip over one already there", async () => {
    const store = new TripStore(fakeFolder());
    await store.save({ contents, unknown: new Map() }, undefined);
    await expect(store.create(contents.trip)).rejects.toThrow();
    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents, unknown: new Map() } });
  });

  // spec/trip-format.md, "Where the folders live": a folder without trip.json, or with an empty
  // one, is what a stopped import or first save leaves. It is not a trip.
  it("treats a folder whose trip.json is empty as no trip", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob([]));
    expect(await new TripStore(folder).load(tripId)).toBeUndefined();
  });

  it("treats a folder without trip.json as no trip", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob(["left over"]));
    expect(await new TripStore(folder).load(tripId)).toBeUndefined();
  });

  it("knows no trip it was never given", async () => {
    const store = new TripStore(fakeFolder());
    expect(await store.tripIds()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });
});

// spec/features/trips.md, "Several trips": the list has a row per trip, and a row that says so for
// a trip that cannot be read. spec/trip-format.md, "Where the folders live": a folder without
// trip.json, or with an empty one, is not a trip and is not listed.
describe("TripStore.list", () => {
  const otherId = "trip-2" as TripId;
  const other = { trip: { id: otherId, name: "Osaka", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const, places: [], logs: [], photos: [] };
  const byId = <T extends { id: string }>(entries: T[]) => [...entries].sort((a, b) => a.id.localeCompare(b.id));

  it("lists nothing on a device with no trip", async () => {
    expect(await new TripStore(fakeFolder()).list()).toEqual([]);
  });

  it("gives each trip's summary, as the domain sums a trip up", async () => {
    const store = new TripStore(fakeFolder());
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.save({ contents: other, unknown: new Map() }, undefined);

    expect(byId(await store.list())).toEqual([
      { id: tripId, summary: tripSummary(contents) },
      { id: otherId, summary: tripSummary(other) },
    ]);
  });

  it("passes over a folder without trip.json and one with an empty trip.json", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await folder.write("left-over/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob(["half written"]));
    await folder.write("half-saved/trip.json", new Blob([]));

    expect((await store.list()).map((e) => e.id)).toEqual([tripId]);
  });

  it("lists a trip whose file is broken as an error naming the field, beside the trips that open", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    const json = JSON.parse(text ?? "{}") as { trip: { id: string }; logs: { placeId?: string }[] };
    json.trip.id = "broken";
    Object.assign(json.logs[0] ?? {}, { placeId: "nowhere" });
    await folder.write("broken/trip.json", new Blob([JSON.stringify(json)]));
    await folder.write("not-json/trip.json", new Blob(["{ half a file"]));

    const entries = byId(await store.list());

    expect(entries.map((e) => e.id)).toEqual(["broken", "not-json", tripId]);
    expect(entries[0]).toMatchObject({ id: "broken", error: { reason: "invalid", detail: expect.stringContaining("logs[0].placeId") as string } });
    expect(entries[1]).toMatchObject({ id: "not-json", error: { reason: "invalid" } });
    expect(entries[2]).toEqual({ id: tripId, summary: tripSummary(contents) });
  });

  it("lists a trip saved by a newer version as such", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    await folder.write("trip-1/trip.json", new Blob([JSON.stringify({ ...(JSON.parse(text ?? "{}") as object), schemaVersion: 3 })]));

    expect(await store.list()).toEqual([{ id: tripId, error: { reason: "newer-version", detail: expect.any(String) as string } }]);
  });
});

/** Every file in `folder`, by path, as text. */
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

/** A folder that records each write and remove, and fails the remove of `failRemove` as a broken disk would. */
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
        if (path === failRemove) throw new Error("The folder could not be removed (test)");
        await inner.remove(path);
      },
      rename: async (from, to) => {
        ops.push(`rename ${from} ${to}`);
        await inner.rename(from, to);
      },
    },
  };
}

// spec/features/trips.md, "Deleting a trip" (Delete now, and the removal after 30 days);
// spec/trip-format.md, "Deleting": removing a trip for good removes its trip.json first, then its
// folder. Moving a trip to Recently deleted is in src/storage/recently-deleted.test.ts.
describe("TripStore.removeForGood", () => {
  const otherId = "trip-2" as TripId;
  const otherPhoto: Photo = { ...photo, id: "photo-9" as PhotoId, tripId: otherId };
  const other = { trip: { id: otherId, name: "Japan again", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const, places: [], logs: [{ ...contents.logs[0], tripId: otherId } as Log], photos: [otherPhoto] };

  it("removes the trip's folder with its photos", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));

    await store.removeForGood(tripId);

    expect(await folder.list("")).toEqual([]);
    expect(await store.list()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });

  // concepts.md, "Trip": nothing is shared between trips, even the same picture.
  it("leaves another trip holding the same photo as it was", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));
    await store.save({ contents: other, unknown: new Map() }, undefined);
    await store.savePhoto(otherPhoto, new Blob(["jpeg"]));
    const before = Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-2/")));

    await store.removeForGood(tripId);

    expect(await filesOf(folder)).toEqual(before);
    expect(await (await store.photo(otherPhoto))?.text()).toBe("jpeg");
  });

  it("removes trip.json before the rest of the folder", async () => {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));
    ops.length = 0;

    await store.removeForGood(tripId);

    // The kept location history goes before them (src/storage/kept-history.test.ts).
    const removes = ops.filter((op) => op.startsWith("remove ") && !op.startsWith("remove .history/"));
    expect(removes[0]).toBe("remove trip-1/trip.json");
    expect(removes.at(-1)).toBe("remove trip-1");
    expect(ops.filter((op) => op.startsWith("write "))).toEqual([]);
  });

  // "... so a delete that stops halfway leaves a folder that is not a trip": never a listed trip
  // without its photos.
  it("leaves no listed trip when removing the folder fails after trip.json", async () => {
    const { folder } = recorded("trip-1");
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));

    await expect(store.removeForGood(tripId)).rejects.toThrow("The folder could not be removed (test)");

    expect(await store.list()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });

  // "A trip that cannot be read can be deleted too."
  it("deletes a trip whose file cannot be read", async () => {
    const folder = fakeFolder();
    await folder.write("broken/trip.json", new Blob(["{ half a file"]));
    await folder.write("broken/photos/x.jpg", new Blob(["jpeg"]));

    await new TripStore(folder).removeForGood("broken" as TripId);

    expect(await folder.list("")).toEqual([]);
  });
});

// spec/trip-format.md, "Layout": "The name is the photo's local time, then its hash", and "Names
// follow edits": "If a rename is interrupted, the hash still finds the files and the app corrects
// the name the next time it opens the trip." A name can also disagree with trip.json because a
// trip archive was imported with the names it held ("Where the folders live").
describe("TripStore.correctNames", () => {
  const right = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
  const photos = (name: string) => `trip-1/photos/${name}`;

  /** The trip saved, with `files` (name in photos/ to text) written straight into its folder. */
  async function stored(files: Record<string, string>, folder: Folder = fakeFolder(), of: TripContents = contents): Promise<{ folder: Folder; store: TripStore }> {
    const store = new TripStore(folder);
    await store.save({ contents: of, unknown: new Map() }, undefined);
    for (const [name, text] of Object.entries(files)) await folder.write(photos(name), new Blob([text]));
    return { folder, store };
  }

  const photoFiles = async (folder: Folder) => Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/photos/")));

  it("renames a file whose name has a stale time to the photo's time, keeping its content", async () => {
    const { folder, store } = await stored({ "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "jpeg" });

    await store.correctNames(contents);

    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "jpeg" });
    expect(await (await store.photo(photo))?.text()).toBe("jpeg");
  });

  it("gives an undated name a dated one once the photo has a capture time", async () => {
    const { folder, store } = await stored({ "undated_3f9a1c2e04d7.jpg": "jpeg" });

    await store.correctNames(contents);

    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "jpeg" });
  });

  // "A time taken from the file's modification date does not count."
  it("names a photo whose time came from the file's date undated", async () => {
    const undated: Photo = { ...photo, timeSource: "file" };
    const of = { ...contents, photos: [undated] };
    const { folder, store } = await stored({ [right]: "jpeg" }, fakeFolder(), of);

    await store.correctNames(of);

    expect(await photoFiles(folder)).toEqual({ [photos("undated_3f9a1c2e04d7.jpg")]: "jpeg" });
  });

  it("leaves a file already named as its record says untouched", async () => {
    const { folder, ops } = recorded();
    const { store } = await stored({ [right]: "jpeg" }, folder);
    ops.length = 0;

    await store.correctNames(contents);

    expect(ops).toEqual([]);
    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "jpeg" });
  });

  // A rename that stopped after the new name was written, or a replaced trip that brought the same
  // picture under an old name, leaves two files for one photo; export copies every file in photos/.
  it("removes a stale twin of a correctly named file, keeping the correct one's content", async () => {
    const { folder, store } = await stored({ [right]: "kept", "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "twin", "undated_3f9a1c2e04d7.jpg": "another twin" });

    await store.correctNames(contents);

    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "kept" });
    const exported = unzipSync(new Uint8Array(await (await store.exportArchive(tripId)).arrayBuffer()));
    expect(Object.keys(exported).filter((path) => path.includes("/photos/") && !path.endsWith("/"))).toEqual([`trip-1/photos/${right}`]);
  });

  it("keeps one file, correctly named, of several stale ones for one photo", async () => {
    const { folder, store } = await stored({ "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "jpeg", "undated_3f9a1c2e04d7.jpg": "jpeg" });

    await store.correctNames(contents);

    expect(Object.keys(await photoFiles(folder))).toEqual([photos(right)]);
  });

  it("renames every photo of the trip whose name is stale", async () => {
    const second: Photo = { ...photo, id: "photo-2" as PhotoId, contentHash: "b".repeat(64), time: { ...photo.time, instant: Date.UTC(2026, 9, 22, 6, 0, 0) } };
    const of = { ...contents, photos: [photo, second] };
    const { folder, store } = await stored({ "2026-10-21_00-00-00_3f9a1c2e04d7.jpg": "first", "undated_bbbbbbbbbbbb.jpg": "second" }, fakeFolder(), of);

    await store.correctNames(of);

    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "first", [photos("2026-10-22_15-00-00_bbbbbbbbbbbb.jpg")]: "second" });
  });

  // "Either may leave photo files no record names, which are ignored."
  it("leaves files no photo record names as they are", async () => {
    const unrelated = { "2026-01-01_00-00-00_ffffffffffff.jpg": "no record", "undated_eeeeeeeeeeee.jpg": "no record either", "notes.txt": "a note" };
    const { folder, store } = await stored({ "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "jpeg", ...unrelated });

    await store.correctNames(contents);

    expect(await photoFiles(folder)).toEqual({ [photos(right)]: "jpeg", ...Object.fromEntries(Object.entries(unrelated).map(([name, text]) => [photos(name), text])) });
  });

  it("does nothing for a photo with no file", async () => {
    const { folder, store } = await stored({});

    await store.correctNames(contents);

    expect(await photoFiles(folder)).toEqual({});
  });

  // concepts.md, "Trip": nothing is shared between trips, even the same picture.
  it("leaves another trip's file for the same picture as it is", async () => {
    const { folder, store } = await stored({ "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "jpeg" });
    await folder.write("trip-2/photos/2026-10-22_12-21-19_3f9a1c2e04d7.jpg", new Blob(["other trip"]));

    await store.correctNames(contents);

    expect(await (await folder.read("trip-2/photos/2026-10-22_12-21-19_3f9a1c2e04d7.jpg"))?.text()).toBe("other trip");
    expect(await folder.list("trip-2/photos")).toEqual(["2026-10-22_12-21-19_3f9a1c2e04d7.jpg"]);
  });

  // A failed rename leaves the stale name, which the hash still finds; it is tried again on the
  // next open, and is never a failed open.
  it("does not fail when a rename fails, and the photo is still found by its hash", async () => {
    const inner = fakeFolder();
    const failing: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => inner.write(path, data),
      remove: (path) => inner.remove(path),
      rename: () => Promise.reject(new DOMException("The file could not be renamed (test)", "NoModificationAllowedError")),
    };
    const { store } = await stored({ "2026-10-22_12-21-19_3f9a1c2e04d7.jpg": "jpeg" }, failing);

    await expect(store.correctNames(contents)).resolves.toBeUndefined();

    expect(await (await store.photo(photo))?.text()).toBe("jpeg");
  });

  it("does not fail when removing a stale twin fails", async () => {
    const stale = "2026-10-22_12-21-19_3f9a1c2e04d7.jpg";
    const { folder } = recorded(photos(stale));
    const { store } = await stored({ [right]: "kept", [stale]: "twin" }, folder);

    await expect(store.correctNames(contents)).resolves.toBeUndefined();

    expect(await (await folder.read(photos(right)))?.text()).toBe("kept");
  });

  // Any time, zone and source, under any stale name: afterwards the photo has one file, named
  // from its record, with its content; and correcting again changes nothing.
  it("leaves each photo one file named from its record, and a second pass does nothing", async () => {
    const offsets = fc.integer({ min: -12 * 60, max: 14 * 60 });
    const instants = fc.integer({ min: Date.UTC(1990, 0, 1), max: Date.UTC(2100, 0, 1) }).map((ms) => Math.floor(ms / 1000) * 1000);
    const staleNames = fc.oneof(
      fc.constant("undated_"),
      fc.date({ min: new Date(Date.UTC(1990, 0, 1)), max: new Date(Date.UTC(2100, 0, 1)), noInvalidDate: true }).map((d) => `${d.toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-")}_`),
    );
    await fc.assert(
      fc.asyncProperty(instants, offsets, fc.constantFrom("metadata" as const, "file" as const), staleNames, async (instant, minutes, timeSource, prefix) => {
        const p: Photo = { ...photo, time: { instant, zone: { kind: "offset", minutes }, zoneSource: "metadata" }, timeSource };
        const of = { ...contents, photos: [p] };
        const { folder, ops } = recorded();
        const { store } = await stored({ [`${prefix}3f9a1c2e04d7.jpg`]: "jpeg" }, folder, of);

        await store.correctNames(of);

        expect(await photoFiles(folder)).toEqual({ [photos(`${photoBaseName(p)}.jpg`)]: "jpeg" });
        ops.length = 0;
        await store.correctNames(of);
        expect(ops).toEqual([]);
      }),
      { numRuns: 50 },
    );
  });
});

// spec/features/photo-import.md, "Correcting a camera's clock", "The photos' files": "A correction
// changes the photos' times, so their files' names and the reduced copies' metadata follow. The
// correction is saved first; the files are renamed and the copies rewritten after it, so a
// correction cut short leaves names the app corrects the next time it opens the trip."
// spec/trip-format.md, "Names follow edits", "The reduced copy carries its own metadata".
// Rewriting a copy's metadata is the photo provider's (`writeCopy`); the store is given it.
describe("TripStore.saveWithPhotoTimes", () => {
  const recordedTime = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
  const correctedTime = "2026-10-22_14-21-19_3f9a1c2e04d7.jpg";
  const otherPhoto: Photo = { ...photo, id: "photo-2" as PhotoId, contentHash: "b".repeat(64) };
  const otherName = "2026-10-22_13-21-19_bbbbbbbbbbbb.jpg";
  const before: TripContents = { ...contents, photos: [photo, otherPhoto] };
  /** The trip after its camera's clock was corrected by +1 h for photo-1 only. */
  const after: TripContents = {
    ...before,
    trip: { ...before.trip, cameraClocks: [{ camera: "SONY ILCE-6000", offsetMinutes: 60 }] },
    photos: [{ ...photo, camera: "SONY ILCE-6000", time: { ...photo.time, instant: photo.time.instant + 3_600_000 } }, otherPhoto],
  };
  const photos = (name: string) => `trip-1/photos/${name}`;
  /** Stands in for `writeCopy`: the copy with the photo's time written into it. */
  const rewrite = async (copy: Blob, p: Photo) => new Blob([`${await copy.text()}+${new Date(p.time.instant).toISOString()}`]);

  async function stored(folder: Folder = fakeFolder()): Promise<{ folder: Folder; store: TripStore }> {
    const store = new TripStore(folder);
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await folder.write(photos(recordedTime), new Blob(["jpeg"]));
    await folder.write(photos(otherName), new Blob(["other"]));
    return { folder, store };
  }
  const photoFiles = async (folder: Folder) => Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/photos/")));

  it("saves the trip, renames each named photo's copy to its new time and rewrites its metadata", async () => {
    const { folder, store } = await stored();

    await store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, [photo.id], rewrite, before);

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: after } });
    expect(await photoFiles(folder)).toEqual({
      [photos(correctedTime)]: "jpeg+2026-10-22T05:21:19.000Z",
      [photos(otherName)]: "other",
    });
    expect(await (await store.photo(after.photos[0] as Photo))?.text()).toBe("jpeg+2026-10-22T05:21:19.000Z");
  });

  it("writes trip.json before touching any photo file", async () => {
    const inner = fakeFolder();
    const order: string[] = [];
    const watched: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => (order.push(`write ${path}`), inner.write(path, data)),
      remove: (path) => (order.push(`remove ${path}`), inner.remove(path)),
      rename: (from, to) => (order.push(`rename ${from}`), inner.rename(from, to)),
    };
    const { store } = await stored(watched);
    order.length = 0;

    await store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, [photo.id], rewrite, before);

    expect(order[0]).toBe("write trip-1/trip.json");
    expect(order.length).toBeGreaterThan(1);
  });

  it("leaves photos it is not given as they are", async () => {
    const { folder, store } = await stored();
    await store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, [], rewrite, before);
    expect(await photoFiles(folder)).toEqual({ [photos(recordedTime)]: "jpeg", [photos(otherName)]: "other" });
  });

  it("does nothing for a named photo with no file", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await expect(store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, [photo.id], rewrite, before)).resolves.toBeDefined();
    expect(await photoFiles(folder)).toEqual({});
  });

  it("keeps the saved correction when the files cannot be renamed, and the next open's correction names them", async () => {
    const inner = fakeFolder();
    let broken = true;
    const flaky: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => (broken && path.includes("/photos/") ? Promise.reject(new DOMException("No space (test)", "QuotaExceededError")) : inner.write(path, data)),
      remove: (path) => (broken ? Promise.reject(new DOMException("Busy (test)", "NoModificationAllowedError")) : inner.remove(path)),
      rename: (from, to) => (broken ? Promise.reject(new DOMException("Busy (test)", "NoModificationAllowedError")) : inner.rename(from, to)),
    };
    const store = new TripStore(flaky);
    broken = false;
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await inner.write(photos(recordedTime), new Blob(["jpeg"]));
    broken = true;

    await store.saveWithPhotoTimes({ contents: after, unknown: new Map() }, [photo.id], rewrite, before).catch(() => undefined);

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: after } });
    // Found by its hash under the old name meanwhile.
    expect(await (await store.photo(after.photos[0] as Photo))?.text()).toContain("jpeg");
    broken = false;
    await store.correctNames(after);
    expect(Object.keys(await photoFiles(inner))).toContain(photos(correctedTime));
  });
});

// spec/trip-format.md, "Deleting photos": "trip.json is saved first without them, then their files
// are removed. A removal that fails, or a stop between the two, leaves files no record names, which
// are ignored ... Only files whose hash no photo in the saved trip.json has are removed, so a photo
// imported again meanwhile keeps its file." Used by deleting logs and by removing photos in a log's
// edit form (spec/features/timeline.md, "Deleting logs", "Editing a log").
describe("TripStore.saveRemovingPhotos", () => {
  const goneName = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
  const keptPhoto: Photo = { ...photo, id: "photo-2" as PhotoId, contentHash: "b".repeat(64) };
  const keptName = "2026-10-22_13-21-19_bbbbbbbbbbbb.jpg";
  const before: TripContents = { ...contents, photos: [photo, keptPhoto] };
  /** The trip after the user removed photo-1. */
  const after: TripContents = { ...before, photos: [keptPhoto] };
  const photos = (name: string) => `trip-1/photos/${name}`;
  const photoFiles = async (folder: Folder) => Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-1/photos/")));

  async function stored(folder: Folder = fakeFolder()): Promise<{ folder: Folder; store: TripStore }> {
    const store = new TripStore(folder);
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["gone"]));
    await store.savePhoto(keptPhoto, new Blob(["kept"]));
    return { folder, store };
  }

  it("saves the trip without the photos and removes their files, leaving the others", async () => {
    const { folder, store } = await stored();

    await store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before);

    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents: after, unknown: new Map() } });
    expect(await photoFiles(folder)).toEqual({ [photos(keptName)]: "kept" });
    expect(await store.photo(photo)).toBeUndefined();
    expect(await (await store.photo(keptPhoto))?.text()).toBe("kept");
  });

  it("writes trip.json before removing any photo file", async () => {
    const { folder, ops } = recorded();
    const { store } = await stored(folder);
    ops.length = 0;

    await store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before);

    const firstRemove = ops.findIndex((op) => op.startsWith("remove ") || op.startsWith("rename "));
    expect(ops.indexOf("write trip-1/trip.json")).toBeGreaterThanOrEqual(0);
    expect(firstRemove).toBeGreaterThan(ops.indexOf("write trip-1/trip.json"));
    expect(ops).not.toContain(`write ${photos(goneName)}`);
  });

  // "Names follow edits": a file under a stale name is still the photo's, found by its hash.
  it("removes a photo's file found by its hash under a stale name", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await folder.write(photos("2026-10-22_09-00-00_3f9a1c2e04d7.jpg"), new Blob(["stale"]));
    await store.savePhoto(keptPhoto, new Blob(["kept"]));

    await store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before);

    expect(await photoFiles(folder)).toEqual({ [photos(keptName)]: "kept" });
  });

  it("keeps the file of a removed photo whose hash a photo in the saved trip still has", async () => {
    const { folder, store } = await stored();
    // The same picture, imported again meanwhile as a new photo.
    const again: Photo = { ...photo, id: "photo-3" as PhotoId };
    const withAgain: TripContents = { ...after, photos: [keptPhoto, again] };

    await store.saveRemovingPhotos({ contents: withAgain, unknown: new Map() }, [photo], before);

    expect(await photoFiles(folder)).toEqual({ [photos(goneName)]: "gone", [photos(keptName)]: "kept" });
    expect(await (await store.photo(again))?.text()).toBe("gone");
  });

  it("does nothing more for a removed photo with no file", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents: before, unknown: new Map() }, undefined);
    await store.savePhoto(keptPhoto, new Blob(["kept"]));

    await expect(store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before)).resolves.toBeDefined();
    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: after } });
    expect(await photoFiles(folder)).toEqual({ [photos(keptName)]: "kept" });
  });

  it("saves only the trip when no photo is removed", async () => {
    const { folder, store } = await stored();
    const renamed: TripContents = { ...before, trip: { ...before.trip, name: "Japan again" } };

    await store.saveRemovingPhotos({ contents: renamed, unknown: new Map() }, [], before);

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: renamed } });
    expect(await photoFiles(folder)).toEqual({ [photos(goneName)]: "gone", [photos(keptName)]: "kept" });
  });

  // "A removal that fails ... leaves files no record names, which are ignored".
  it("keeps the saved trip and does not fail when a file cannot be removed", async () => {
    const { folder: inner } = await stored();
    const broken: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => inner.write(path, data),
      remove: (path) => (path.includes("/photos/") ? Promise.reject(new DOMException("Busy (test)", "NoModificationAllowedError")) : inner.remove(path)),
      rename: (from, to) => inner.rename(from, to),
    };
    const store = new TripStore(broken);

    await expect(store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before)).resolves.toBeDefined();

    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents: after, unknown: new Map() } });
    expect(await (await store.photo(keptPhoto))?.text()).toBe("kept");
  });

  // timeline.md, "Deleting logs", "Confirming": "A save that fails shows the error and leaves the
  // trip ... as [it was]": no file is removed for a trip.json that was not written.
  it("fails, removing no file, when trip.json cannot be written", async () => {
    const { folder: inner } = await stored();
    const full: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => (path.endsWith("trip.json") ? Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError")) : inner.write(path, data)),
      remove: (path) => inner.remove(path),
      rename: (from, to) => inner.rename(from, to),
    };
    const store = new TripStore(full);

    await expect(store.saveRemovingPhotos({ contents: after, unknown: new Map() }, [photo], before)).rejects.toThrow("The disk is full (test)");

    expect(unstamped(await store.load(tripId))).toEqual({ ok: true, file: { contents: before, unknown: new Map() } });
    expect(await photoFiles(inner)).toEqual({ [photos(goneName)]: "gone", [photos(keptName)]: "kept" });
  });
});

// spec/features/trips.md, "Renaming a trip": "Saving changes only the trip's name, in one save of
// trip.json; the identifier, logs, places and photos stay as they were." It is not offered for a
// trip that cannot be read, "since the app never rewrites a file it cannot read"; spec/trip-format.md,
// "trip.json": fields the app does not know are kept.
describe("TripStore.rename", () => {
  /** The trip saved, then its trip.json given fields this version does not know, at several depths. */
  async function withUnknownFields(): Promise<{ folder: Folder; ops: string[]; store: TripStore; json: Record<string, unknown> }> {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    const json = JSON.parse((await (await folder.read("trip-1/trip.json"))?.text()) ?? "{}") as Record<string, unknown> & { trip: Record<string, unknown>; logs: Record<string, unknown>[] };
    json.sharedWith = ["someone"];
    json.trip.colour = "teal";
    json.logs = json.logs.map((l) => ({ ...l, mood: "happy" }));
    await folder.write("trip-1/trip.json", new Blob([JSON.stringify(json)]));
    ops.length = 0;
    return { folder, ops, store, json };
  }

  it("saves the new name, trimmed, in one write of trip.json", async () => {
    const { ops, store } = await withUnknownFields();
    await store.rename(tripId, "  Kyoto in autumn ");
    expect(ops).toEqual(["write trip-1/trip.json"]);
    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: { ...contents, trip: { ...contents.trip, name: "Kyoto in autumn" } } } });
  });

  it("keeps everything else in trip.json, fields it does not know included", async () => {
    const { folder, store, json } = await withUnknownFields();
    await store.rename(tripId, "Kyoto in autumn");
    const after = JSON.parse((await (await folder.read("trip-1/trip.json"))?.text()) ?? "{}") as unknown;
    expect(unstamped(after)).toEqual(unstamped({ ...json, trip: { ...(json.trip as object), name: "Kyoto in autumn" } }));
  });

  it("leaves the trip's photos as they are", async () => {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    await store.savePhoto(photo, new Blob(["jpeg"]));
    const before = await filesOf(folder, "trip-1/photos");
    ops.length = 0;
    await store.rename(tripId, "Kyoto");
    expect(await filesOf(folder, "trip-1/photos")).toEqual(before);
    expect(ops).toEqual(["write trip-1/trip.json"]);
  });

  it("refuses a trip the device does not hold, writing nothing", async () => {
    const { folder, ops } = recorded();
    await expect(new TripStore(folder).rename(tripId, "Kyoto")).rejects.toThrow();
    expect(ops).toEqual([]);
    expect(await folder.list("")).toEqual([]);
  });

  it("refuses a trip whose file is broken, leaving the file as it was", async () => {
    const { folder, ops } = recorded();
    await folder.write("trip-1/trip.json", new Blob(["{ half a file"]));
    ops.length = 0;
    await expect(new TripStore(folder).rename(tripId, "Kyoto")).rejects.toThrow();
    expect(ops).toEqual([]);
    expect(await (await folder.read("trip-1/trip.json"))?.text()).toBe("{ half a file");
  });

  it("refuses a trip saved by a newer version, leaving the file as it was", async () => {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() }, undefined);
    const text = JSON.stringify({ ...(JSON.parse((await (await folder.read("trip-1/trip.json"))?.text()) ?? "{}") as object), schemaVersion: 3 });
    await folder.write("trip-1/trip.json", new Blob([text]));
    ops.length = 0;
    await expect(store.rename(tripId, "Kyoto")).rejects.toThrow();
    expect(ops).toEqual([]);
    expect(await (await folder.read("trip-1/trip.json"))?.text()).toBe(text);
  });
});

// spec/features/timeline.md, "Editing a log", "Private": "A photo that leaves a private log by any
// move ... is marked private on its own". Saving is where every such path ends.
describe("TripStore.save, of a photo moved out of a private log by any path", () => {
  it("marks the photo private", async () => {
    const store = new TripStore(fakeFolder());
    const log = contents.logs[0];
    const photo = contents.photos[0];
    if (!log || !photo) throw new Error("fixture");
    const open = { ...log, id: "log-open" as LogId };
    const base = { ...contents, logs: [{ ...log, private: true as const }, open], photos: [{ ...photo, logId: log.id }] };
    await store.save({ contents: base, unknown: new Map() }, undefined);

    // As a camera's clock correction or an import's regrouping moves it: the record alone.
    const saved = await store.save({ contents: { ...base, photos: [{ ...photo, logId: open.id }] }, unknown: new Map() }, base);

    expect(saved.photos[0]).toMatchObject({ logId: "log-open", private: true });
  });
});
