import fc from "fast-check";
import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { tripSummary, type LogId, type Photo, type PhotoId, type TripContents, type TripId } from "../domain";
import { writeTripFile } from "./trip-file";
import { TripStore, fakeFolder, type Folder } from "./trip-store";
import { unstamped } from "../../tests/unstamped";

// Exporting a trip as one zip and importing it again: spec/trip-format.md, "Where the folders
// live", and spec/features/trips.md, "Exporting a trip". What a user sees of it is in
// tests/e2e/both-export.spec.ts; these are the many ways an archive can be wrong.

const tripId = "trip-1" as TripId;
const at = { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" } as const;
const dated: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: at,
  timeSource: "metadata",
  coords: { kind: "absent" },
};
// A time from the file's date gives an undated name (spec/trip-format.md, "Layout").
const undated: Photo = { ...dated, id: "photo-2" as PhotoId, contentHash: "b".repeat(64), timeSource: "file" };
const names = { dated: "2026-10-22_13-21-19_3f9a1c2e04d7.jpg", undated: "undated_bbbbbbbbbbbb.jpg" };
const contents: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: at, createdAt: 0 }],
  photos: [dated, undated],
};
const jpeg = { dated: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), undated: new Uint8Array([0xff, 0xd8, 9, 8, 7, 0xff, 0xd9]) };

type Json = Record<string, unknown>;
/** trip.json as the app writes it, or changed by `change`. */
const tripJson = (change?: (json: Json) => void) => {
  const text = writeTripFile({ contents, unknown: new Map() });
  if (!change) return text;
  const json = JSON.parse(text) as Json;
  change(json);
  return JSON.stringify(json, null, 2);
};

/** The trip's folder as a zip would hold it, under `top`. */
const tripEntries = (top = "trip-1", json = tripJson()): Record<string, Uint8Array> => ({
  [`${top}/trip.json`]: strToU8(json),
  [`${top}/photos/${names.dated}`]: jpeg.dated,
  [`${top}/photos/${names.undated}`]: jpeg.undated,
});

/** A zip of `entries`, stored (level 0) as the app writes it or deflated as other tools do. */
const zip = (entries: Record<string, Uint8Array>, level: 0 | 6 = 0) => new Blob([new Uint8Array(zipSync(entries, { level }))]);

const bytes = async (blob: Blob | undefined) => (blob ? new Uint8Array(await blob.arrayBuffer()) : undefined);

/** A store holding the trip and both photos' copies. */
async function storedTrip(json?: string): Promise<{ folder: Folder; store: TripStore }> {
  const folder = fakeFolder();
  const store = new TripStore(folder);
  await store.save({ contents, unknown: new Map() }, undefined);
  if (json !== undefined) await folder.write("trip-1/trip.json", new Blob([json]));
  await store.savePhoto(dated, new Blob([jpeg.dated]));
  await store.savePhoto(undated, new Blob([jpeg.undated]));
  return { folder, store };
}

/** Every file in `folder`, by path. */
/** The files with trip.json read and its change times left out: a replace stamps it. */
function withoutStamps(files: Record<string, Uint8Array>) {
  return Object.fromEntries(Object.entries(files).map(([path, data]) => [path, path.endsWith("trip.json") ? unstamped(JSON.parse(new TextDecoder().decode(data)) as unknown) : data]));
}

async function allFiles(folder: Folder, dir = ""): Promise<Record<string, Uint8Array>> {
  const files: Record<string, Uint8Array> = {};
  for (const name of await folder.list(dir)) {
    const path = dir === "" ? name : `${dir}/${name}`;
    const blob = await folder.read(path);
    if (blob) files[path] = new Uint8Array(await blob.arrayBuffer());
    else Object.assign(files, await allFiles(folder, path));
  }
  return files;
}

/** An empty folder that records its writes, and fails the `failOn`th one as a full disk would. */
function watched(failOn?: number): { folder: Folder; writes: string[] } {
  const inner = fakeFolder();
  const writes: string[] = [];
  const folder: Folder = {
    list: (dir) => inner.list(dir),
    read: (path) => inner.read(path),
    remove: (path) => inner.remove(path),
    rename: (from, to) => inner.rename(from, to),
    async write(path, data) {
      writes.push(path);
      if (writes.length === failOn) throw new Error("The disk is full (test)");
      await inner.write(path, data);
    },
  };
  return { folder, writes };
}

/**
 * Imports `zip` as a trip the device does not hold yet: read and check it, then write it
 * (spec/features/trips.md, "Exporting a trip"). Gives the refusal, or the trip's id.
 */
async function importZip(store: TripStore, zip: Blob): Promise<{ ok: true; id: TripId } | { ok: false; reason: string; detail: string }> {
  const read = await store.readArchive(zip);
  if (!read.ok) return read;
  await store.importArchive(read, "new");
  return { ok: true, id: read.contents.trip.id };
}

/** Reads `zip`, failing the test if it is refused. */
async function readOk(store: TripStore, zip: Blob) {
  const read = await store.readArchive(zip);
  if (!read.ok) throw new Error(`refused: ${read.detail}`);
  return read;
}

/** The entries of a zip, without the folder entries some tools add. */
async function unzipped(blob: Blob): Promise<Record<string, Uint8Array>> {
  const all = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return Object.fromEntries(Object.entries(all).filter(([name]) => !name.endsWith("/")));
}

/** Each entry's compression method from the zip's central directory: 0 is stored, 8 deflated. */
function compressionMethods(zipBytes: Uint8Array): Record<string, number> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  let end = zipBytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("no end of central directory: not a zip");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const methods: Record<string, number> = {};
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(`no central directory entry at ${String(at)}`);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zipBytes.subarray(at + 46, at + 46 + nameLength));
    methods[name] = view.getUint16(at + 10, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return methods;
}

describe("TripStore.exportArchive", () => {
  it("holds the trip's folder under its identifier, each file byte for byte", async () => {
    const { folder, store } = await storedTrip();

    const entries = await unzipped(await store.exportArchive(tripId));

    expect(entries).toEqual(await allFiles(folder));
    expect(Object.keys(entries).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
  });

  // "only the photo files a record in trip.json names: a file left by a delete or a replace that
  // stopped halfway is not taken" (spec/trip-format.md, "Deleting photos").
  it("leaves out a photo file no record in trip.json names", async () => {
    const { folder, store } = await storedTrip();
    await folder.write("trip-1/photos/2026-10-22_08-00-00_cccccccccccc.jpg", new Blob([new Uint8Array([0xff, 0xd8, 4, 4, 0xff, 0xd9])]));

    const entries = await unzipped(await store.exportArchive(tripId));

    expect(Object.keys(entries).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
  });

  it("leaves out the file of a photo removed from trip.json", async () => {
    const { store } = await storedTrip();
    await store.save({ contents: { ...contents, photos: [dated] }, unknown: new Map() }, undefined);

    const entries = await unzipped(await store.exportArchive(tripId));

    expect(Object.keys(entries).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/trip.json"]);
  });

  // "Entries are stored, not compressed, since JPEG does not shrink."
  it("stores its entries without compressing them", async () => {
    const { store } = await storedTrip();

    const archive = new Uint8Array(await (await store.exportArchive(tripId)).arrayBuffer());

    const methods = Object.entries(compressionMethods(archive)).filter(([name]) => !name.endsWith("/"));
    expect(methods.length).toBe(3);
    expect(methods.every(([, method]) => method === 0)).toBe(true);
  });
});

describe("TripStore.readArchive and importArchive, of a trip the device does not hold", () => {
  it("imports an exported trip on a device with no trip, giving back the same files", async () => {
    const saved = await storedTrip();
    const archive = await saved.store.exportArchive(tripId);
    const folder = fakeFolder();
    const store = new TripStore(folder);

    expect(await importZip(store, archive)).toEqual({ ok: true, id: tripId });

    expect(await allFiles(folder)).toEqual(await allFiles(saved.folder));
    expect(await store.load(tripId)).toEqual(await saved.store.load(tripId));
  });

  // spec/trip-format.md, "Changing the format": fields this app does not know are kept.
  it("keeps the fields of trip.json this app does not know", async () => {
    const withUnknown = tripJson((j) => {
      j.top = 1;
      Object.assign(j.trip as Json, { cover: "photo-1" });
      Object.assign((j.photos as Json[])[0] ?? {}, { keptAs: "reduced" });
    });
    const saved = await storedTrip(withUnknown);
    const folder = fakeFolder();

    await importZip(new TripStore(folder), await saved.store.exportArchive(tripId));

    const text = await (await folder.read("trip-1/trip.json"))?.text();
    expect(JSON.parse(text ?? "null")).toEqual(JSON.parse(withUnknown));
  });

  it("gives back every photo's copy as it was saved, whatever the photos", async () => {
    const hashes = fc.uniqueArray(fc.stringMatching(/^[0-9a-f]{64}$/), { minLength: 0, maxLength: 6, selector: (h) => h.slice(0, 12) });
    await fc.assert(
      fc.asyncProperty(hashes, fc.array(fc.uint8Array({ minLength: 1, maxLength: 64 }), { minLength: 6, maxLength: 6 }), async (hs, copies) => {
        const photos = hs.map((h, i) => ({ ...dated, id: `photo-${String(i)}` as PhotoId, contentHash: h, time: { ...at, instant: at.instant + i * 60_000 } }));
        const saved = new TripStore(fakeFolder());
        await saved.save({ contents: { ...contents, photos }, unknown: new Map() }, undefined);
        for (const [i, p] of photos.entries()) await saved.savePhoto(p, new Blob([copies[i] ?? new Uint8Array()]));
        const store = new TripStore(fakeFolder());

        expect(await importZip(store, await saved.exportArchive(tripId))).toEqual({ ok: true, id: tripId });
        for (const [i, p] of photos.entries()) expect(await bytes(await store.photo(p))).toEqual(copies[i]);
      }),
      { numRuns: 25 },
    );
  });

  // A user may unzip an export, look, and zip the folder again with any tool.
  it("imports a zip compressed by another tool, ignoring the files such tools add", async () => {
    const folder = fakeFolder();
    const archive = zip(
      {
        ...tripEntries(),
        ".DS_Store": strToU8("finder"),
        "trip-1/.DS_Store": strToU8("finder"),
        "trip-1/photos/.DS_Store": strToU8("finder"),
        "__MACOSX/trip-1/._trip.json": strToU8("resource fork"),
        "__MACOSX/trip-1/photos/._x.jpg": strToU8("resource fork"),
      },
      6,
    );

    expect(await importZip(new TripStore(folder), archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  it("imports a zip holding entries for its folders too", async () => {
    const folder = fakeFolder();
    const archive = zip({ "trip-1/": new Uint8Array(), "trip-1/photos/": new Uint8Array(), ...tripEntries() });

    expect(await importZip(new TripStore(folder), archive)).toEqual({ ok: true, id: tripId });
    expect(await bytes(await new TripStore(folder).photo(undated))).toEqual(jpeg.undated);
  });

  // "Only trip.json and the reduced copies of the trip's photos, found by the hash in their names, are taken."
  it("takes only trip.json and the copies of the trip's photos", async () => {
    const folder = fakeFolder();
    const archive = zip({
      ...tripEntries(),
      "trip-1/notes.txt": strToU8("my notes"),
      "trip-1/originals/2026-10-22_13-21-19_3f9a1c2e04d7.jxl": strToU8("original"),
      "trip-1/photos/2026-10-22_14-00-00_ffffffffffff.jpg": strToU8("no such photo"),
      "trip-1/photos/readme.txt": strToU8("readme"),
      "trip-1/other/undated_bbbbbbbbbbbb.jpg": strToU8("not in photos"),
    });

    expect(await importZip(new TripStore(folder), archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
  });

  // spec/trip-format.md, "Layout": a photo's files are found by the hash at the end of the name.
  it("finds a photo's copy by its hash under a name that no longer matches its time", async () => {
    const folder = fakeFolder();
    const archive = zip({
      "trip-1/trip.json": strToU8(tripJson()),
      "trip-1/photos/2020-01-01_00-00-00_3f9a1c2e04d7.jpg": jpeg.dated,
    });

    expect(await importZip(new TripStore(folder), archive)).toEqual({ ok: true, id: tripId });

    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  it("opens a trip whose photo has no copy in the archive, without that copy", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    const archive = zip({ "trip-1/trip.json": strToU8(tripJson()), [`trip-1/photos/${names.dated}`]: jpeg.dated });

    expect(await importZip(store, archive)).toEqual({ ok: true, id: tripId });

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents } });
    expect(await bytes(await store.photo(dated))).toEqual(jpeg.dated);
    expect(await store.photo(undated)).toBeUndefined();
  });

  // "Importing writes the photos first and trip.json last."
  it("writes the photos first and trip.json last", async () => {
    const { folder, writes } = watched();

    await importZip(new TripStore(folder), zip(tripEntries()));

    expect(writes.at(-1)).toBe("trip-1/trip.json");
    expect(writes.filter((w) => w === "trip-1/trip.json")).toHaveLength(1);
  });

  // "What the device holds is checked again, since it may have changed while the user chose."
  it("refuses to write a new trip the device gained between reading and writing, leaving that trip as it is", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    const read = await readOk(store, zip(tripEntries("trip-1", tripJson((j) => { (j.trip as Json).name = "From the zip"; }))));
    await store.save({ contents, unknown: new Map() }, undefined);
    const before = await allFiles(folder);

    await expect(store.importArchive(read, "new")).rejects.toThrow(/already holds/);

    expect(await allFiles(folder)).toEqual(before);
  });

  // "... and removes what it wrote if anything fails, so a trip is never partly imported."
  it.each([1, 2, 3])("leaves no trip behind when write %i of 3 fails, and says why", async (failOn) => {
    const { folder } = watched(failOn);
    const store = new TripStore(folder);

    const read = await readOk(store, zip(tripEntries()));

    await expect(store.importArchive(read, "new")).rejects.toThrow("The disk is full (test)");

    expect(await folder.list("")).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  // "A folder without trip.json, left when the app stopped during an import, is replaced."
  it("replaces a folder an earlier import left without trip.json", async () => {
    const folder = fakeFolder();
    await folder.write(`trip-1/photos/${names.dated}`, new Blob(["half written"]));
    await folder.write("trip-1/photos/2026-10-22_14-00-00_ffffffffffff.jpg", new Blob(["left over"]));

    expect(await importZip(new TripStore(folder), zip(tripEntries()))).toEqual({ ok: true, id: tripId });

    expect(await allFiles(folder)).toEqual({
      "trip-1/trip.json": strToU8(tripJson()),
      [`trip-1/photos/${names.dated}`]: jpeg.dated,
      [`trip-1/photos/${names.undated}`]: jpeg.undated,
    });
  });

  // "A folder without trip.json, or with an empty one ... is not a trip: ... the next import of
  // that trip replaces it."
  it("replaces a folder an earlier import or first save left with an empty trip.json", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob([]));
    await folder.write("trip-1/photos/2026-10-22_14-00-00_ffffffffffff.jpg", new Blob(["left over"]));

    expect(await importZip(new TripStore(folder), zip(tripEntries()))).toEqual({ ok: true, id: tripId });

    expect(await allFiles(folder)).toEqual({
      "trip-1/trip.json": strToU8(tripJson()),
      [`trip-1/photos/${names.dated}`]: jpeg.dated,
      [`trip-1/photos/${names.undated}`]: jpeg.undated,
    });
  });

  // "A \ in an entry's path is read as /, as some Windows tools write it."
  it("imports a zip whose paths use \\ between folders", async () => {
    const folder = fakeFolder();
    const archive = zip(
      {
        "trip-1\\trip.json": strToU8(tripJson()),
        [`trip-1\\photos\\${names.dated}`]: jpeg.dated,
        [`trip-1\\photos\\${names.undated}`]: jpeg.undated,
      },
      6,
    );

    expect(await importZip(new TripStore(folder), archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  // "Importing reads any zip of that folder... What is left must be one folder, holding trip.json,
  // named as the trip's identifier." Every refusal is decided before anything is written.
  const json = tripJson();
  // Each detail names what is wrong in words a user understands; the patterns are those words.
  const refused: [string, Record<string, Uint8Array>, string[], RegExp[]][] = [
    ["trip.json at the top of the zip", { "trip.json": strToU8(json), [`photos/${names.dated}`]: jpeg.dated }, ["layout"], [/trip\.json/]],
    // The folders are named, so the user sees which one does not belong.
    ["two folders", { ...tripEntries(), "trip-2/trip.json": strToU8(json) }, ["layout"], [/\b(2|two) folders/, /trip-1/, /trip-2/]],
    ["a second folder without trip.json", { ...tripEntries(), "extra/readme.txt": strToU8("readme") }, ["layout"], [/\b(2|two) folders/, /trip-1/, /extra/]],
    ["no folder", {}, ["layout"], [/no (trip )?folder/]],
    ["only what tools add", { ".DS_Store": strToU8("finder"), "__MACOSX/._trip.json": strToU8("fork") }, ["layout"], [/no (trip )?folder/]],
    ["a folder without trip.json", { [`trip-1/photos/${names.dated}`]: jpeg.dated }, ["layout"], [/trip\.json/]],
    // The folder's name and the trip's identifier are both named, so the user sees which differs.
    ["a renamed folder", tripEntries("my trip"), ["layout", "invalid"], [/my trip[\s\S]*trip-1|trip-1[\s\S]*my trip/]],
    ["a path leaving the folder", { ...tripEntries(), "trip-1/photos/../../escape.jpg": jpeg.dated }, ["layout"], [/\.\./, /leav/]],
    ["a path leaving the zip", { ...tripEntries(), "../escape.jpg": jpeg.dated }, ["layout"], [/\.\./, /leav/]],
    // "A \ in an entry's path is read as /": a path written with \ cannot leave the folder either.
    ["a path leaving the folder through \\", { ...tripEntries(), "trip-1\\photos\\..\\..\\escape.jpg": jpeg.dated }, ["layout"], [/\.\./, /leav/]],
    ["a path leaving the zip through \\", { ...tripEntries(), "..\\escape.jpg": jpeg.dated }, ["layout"], [/\.\./, /leav/]],
    ["an absolute path", { ...tripEntries(), "/tmp/escape.jpg": jpeg.dated }, ["layout"], [/\/tmp\/escape\.jpg/]],
    ["a trip.json that is not JSON", tripEntries("trip-1", "{ half a file"), ["invalid"], [/JSON/]],
    // spec/trip-format.md, "Changing the format": the error names the field at fault.
    ["a trip.json with a field at fault", tripEntries("trip-1", tripJson((j) => Object.assign((j.logs as Json[])[0] ?? {}, { placeId: "nowhere" }))), ["invalid"], [/logs\[0\]\.placeId/]],
    ["a trip.json from a newer version", tripEntries("trip-1", tripJson((j) => { j.schemaVersion = 2; })), ["newer-version"], [/./]],
  ];

  it.each(refused)("refuses %s, writing nothing", async (_, entries, reasons, details) => {
    const { folder, writes } = watched();

    const result = await new TripStore(folder).readArchive(zip(entries));

    if (result.ok) throw new Error("opened an archive it should refuse");
    expect(reasons).toContain(result.reason);
    for (const detail of details) expect(result.detail).toMatch(detail);
    expect(writes).toEqual([]);
    expect(await folder.list("")).toEqual([]);
  });

  it("refuses a file that is not a zip, writing nothing", async () => {
    const { folder, writes } = watched();

    const result = await new TripStore(folder).readArchive(new Blob(["just some text, saved as .zip"]));

    if (result.ok) throw new Error("opened a file that is not a zip");
    expect(result.reason).toBe("invalid");
    expect(result.detail).toMatch(/not a zip/);
    expect(writes).toEqual([]);
  });

  // "A trip.json at the top of the zip, two folders, or a folder renamed are each reported as such."
  it("reports each wrong layout as itself", async () => {
    const store = new TripStore(fakeFolder());
    const details = await Promise.all(
      [{ "trip.json": strToU8(json) }, { ...tripEntries(), "trip-2/trip.json": strToU8(json) }, tripEntries("my trip")].map(async (entries) => {
        const result = await store.readArchive(zip(entries));
        return result.ok ? "opened" : result.detail;
      }),
    );

    expect(new Set(details).size).toBe(3);
  });
});

/**
 * A folder that records each write and remove. Once `arm`ed, it forgets what came before and fails
 * the `failWrite`th write, or every remove, as a full or broken disk would.
 */
function logged() {
  const inner = fakeFolder();
  const ops: string[] = [];
  let writes = 0;
  let failWrite: number | undefined;
  let failRemoves = false;
  const folder: Folder = {
    list: (dir) => inner.list(dir),
    read: (path) => inner.read(path),
    rename: (from, to) => inner.rename(from, to),
    async write(path, data) {
      ops.push(`write ${path}`);
      writes++;
      if (writes === failWrite) throw new Error("The disk is full (test)");
      await inner.write(path, data);
    },
    async remove(path) {
      ops.push(`remove ${path}`);
      if (failRemoves) throw new Error("The file could not be removed (test)");
      await inner.remove(path);
    },
  };
  const arm = (fail: { write?: number; removes?: boolean } = {}) => {
    ops.length = 0;
    writes = 0;
    failWrite = fail.write;
    failRemoves = fail.removes ?? false;
  };
  return { folder, ops, arm };
}

// The device's version of trip-1: another name, the same first photo (a same name means the same
// picture, spec/trip-format.md) and a photo the archive's version no longer has.
const oldOnly: Photo = { ...undated, id: "photo-3" as PhotoId, contentHash: "c".repeat(64) };
const oldName = "undated_cccccccccccc.jpg";
const oldContents: TripContents = { ...contents, trip: { ...contents.trip, name: "Kept" }, photos: [dated, oldOnly] };
const oldJpeg = new Uint8Array([0xff, 0xd8, 4, 4, 4, 0xff, 0xd9]);

/** Puts the device's version of trip-1 in `folder`, with its photos. */
async function holdOld(folder: Folder) {
  const store = new TripStore(folder);
  await store.save({ contents: oldContents, unknown: new Map() }, undefined);
  await store.savePhoto(dated, new Blob([jpeg.dated]));
  await store.savePhoto(oldOnly, new Blob([oldJpeg]));
}

/** Puts another trip, trip-2, in `folder`, holding the same picture as trip-1. */
async function holdOther(folder: Folder) {
  const otherId = "trip-2" as TripId;
  const store = new TripStore(folder);
  const photo = { ...dated, tripId: otherId };
  await store.save({ contents: { trip: { ...contents.trip, id: otherId, name: "Other" }, places: [], logs: [{ ...contents.logs[0], tripId: otherId } as TripContents["logs"][number]], photos: [photo] }, unknown: new Map() }, undefined);
  await store.savePhoto(photo, new Blob([jpeg.dated]));
}

/** The files of `folder` under `top`, by path. */
const filesUnder = async (folder: Folder, top: string) => Object.fromEntries(Object.entries(await allFiles(folder)).filter(([path]) => path.startsWith(`${top}/`)));

// spec/features/trips.md, "Exporting a trip": "A trip the device already holds is one with the
// same identifier". Reading the archive says what the device holds under it, writing nothing.
describe("TripStore.readArchive, telling what the device holds under the archive's trip", () => {
  it("says the device holds nothing under it", async () => {
    const { folder, ops, arm } = logged();
    arm();

    const read = await new TripStore(folder).readArchive(zip(tripEntries()));

    expect(read).toMatchObject({ ok: true, existing: "none", contents });
    expect(ops).toEqual([]);
  });

  it("gives the device's readable version with its summary, for the choice to show both", async () => {
    const { folder, ops, arm } = logged();
    await holdOld(folder);
    arm();

    const read = await new TripStore(folder).readArchive(zip(tripEntries()));

    expect(read).toMatchObject({ ok: true, existing: "readable", existingSummary: tripSummary(oldContents), contents });
    expect(ops).toEqual([]);
  });

  // spec/trip-format.md, "Where the folders live": such a folder "is not a trip".
  it.each([
    ["only photos", { [`trip-1/photos/${names.dated}`]: "half written" }],
    ["an empty trip.json", { "trip-1/trip.json": "" }],
  ])("calls a folder with %s a leftover", async (_, files) => {
    const { folder, ops, arm } = logged();
    for (const [path, text] of Object.entries(files)) await folder.write(path, new Blob([text]));
    arm();

    expect(await new TripStore(folder).readArchive(zip(tripEntries()))).toMatchObject({ ok: true, existing: "leftover" });
    expect(ops).toEqual([]);
  });

  it.each([
    ["not JSON", "broken", "{ half a file"],
    ["with a field at fault", "broken", tripJson((j) => Object.assign((j.logs as Json[])[0] ?? {}, { placeId: "nowhere" }))],
    ["from a newer version", "newer-version", tripJson((j) => { j.schemaVersion = 2; })],
  ])("tells a device version %s as %s", async (_, kind, text) => {
    const { folder, ops, arm } = logged();
    await folder.write("trip-1/trip.json", new Blob([text]));
    arm();

    expect(await new TripStore(folder).readArchive(zip(tripEntries()))).toMatchObject({ ok: true, existing: kind });
    expect(ops).toEqual([]);
  });

  // "A trip with the same name and another identifier is simply another trip."
  it("says nothing is held when only another trip has the same name", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents: { ...contents, trip: { ...contents.trip, id: "trip-9" as TripId } }, unknown: new Map() }, undefined);

    expect(await store.readArchive(zip(tripEntries()))).toMatchObject({ ok: true, existing: "none" });
  });
});

// spec/trip-format.md, "Where the folders live": "Replacing a trip the device holds writes in its
// folder: first the archive's photos, then trip.json in one write, then it removes the photo files
// the new record does not name. A stop before trip.json leaves the old trip whole; a stop after
// leaves the new one whole."
describe("TripStore.importArchive, replacing the device's version", () => {
  it("puts the archive's version in place of the device's, under the same identifier", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const store = new TripStore(folder);

    await store.importArchive(await readOk(store, zip(tripEntries())), "replace");

    expect(withoutStamps(await allFiles(folder))).toEqual(withoutStamps(tripEntries()));
    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents } });
    expect((await store.list()).map((e) => e.id)).toEqual([tripId]);
  });

  it("writes the photos, then trip.json, and only then removes the files the new record does not name", async () => {
    const { folder, ops, arm } = logged();
    await holdOld(folder);
    const store = new TripStore(folder);
    const read = await readOk(store, zip(tripEntries()));
    arm();

    await store.importArchive(read, "replace");

    const tripJsonAt = ops.indexOf("write trip-1/trip.json");
    expect(tripJsonAt).toBeGreaterThan(-1);
    expect(ops.filter((op) => op === "write trip-1/trip.json")).toHaveLength(1);
    for (const [i, op] of ops.entries()) {
      if (op.startsWith("write trip-1/photos/")) expect(i, op).toBeLessThan(tripJsonAt);
      if (op.startsWith("remove ")) expect(i, op).toBeGreaterThan(tripJsonAt);
    }
    expect(ops).toContain(`remove trip-1/photos/${oldName}`);
    // In place: the old trip is never removed whole, so there is always a trip to fall back on.
    expect(ops).not.toContain("remove trip-1");
    expect(ops).not.toContain("remove trip-1/trip.json");
  });

  it.each([1, 2, 3])("leaves the device's version whole when write %i of 3 fails, and says why", async (failOn) => {
    const { folder, arm } = logged();
    await holdOld(folder);
    const store = new TripStore(folder);
    const read = await readOk(store, zip(tripEntries()));
    arm({ write: failOn });

    await expect(store.importArchive(read, "replace")).rejects.toThrow("The disk is full (test)");

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents: oldContents } });
    expect(await bytes(await store.photo(dated))).toEqual(jpeg.dated);
    expect(await bytes(await store.photo(oldOnly))).toEqual(oldJpeg);
  });

  it("leaves the archive's version whole when removing the old files fails", async () => {
    const { folder, arm } = logged();
    await holdOld(folder);
    const store = new TripStore(folder);
    const read = await readOk(store, zip(tripEntries()));
    arm({ removes: true });

    // The new trip is whole and leftover files are ignored, so this is not a failed import.
    await expect(store.importArchive(read, "replace")).resolves.not.toThrow();

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents } });
    expect(await bytes(await store.photo(dated))).toEqual(jpeg.dated);
    expect(await bytes(await store.photo(undated))).toEqual(jpeg.undated);
  });

  // "When the device's version is broken, Replace is offered."
  it("replaces a device version that is broken", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob(["{ half a file"]));
    await folder.write(`trip-1/photos/${oldName}`, new Blob([oldJpeg]));
    const store = new TripStore(folder);

    await store.importArchive(await readOk(store, zip(tripEntries())), "replace");

    expect(withoutStamps(await allFiles(folder))).toEqual(withoutStamps(tripEntries()));
  });

  // "When the device's version was saved by a newer version of the app, Replace is not offered,
  // since the app never rewrites a file it cannot read."
  it("refuses to replace a device version saved by a newer version, changing nothing", async () => {
    const folder = fakeFolder();
    const newer = tripJson((j) => { j.schemaVersion = 2; });
    await folder.write("trip-1/trip.json", new Blob([newer]));
    await folder.write(`trip-1/photos/${oldName}`, new Blob([oldJpeg]));
    const store = new TripStore(folder);
    const before = await allFiles(folder);

    await expect(store.importArchive(await readOk(store, zip(tripEntries())), "replace")).rejects.toThrow();

    expect(await allFiles(folder)).toEqual(before);
  });

  // concepts.md, "Trip": nothing is shared between trips.
  it("leaves another trip holding the same picture as it was", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    await holdOther(folder);
    const before = await filesUnder(folder, "trip-2");
    const store = new TripStore(folder);

    await store.importArchive(await readOk(store, zip(tripEntries())), "replace");

    expect(await filesUnder(folder, "trip-2")).toEqual(before);
  });
});

// spec/trip-format.md, "Where the folders live": "Keeping both writes the archive's trip under a
// new identifier and folder: only trip.id and the name change; everything else, unknown fields and
// photo files included, is kept." spec/features/trips.md: the name is followed by " (copy)".
describe("TripStore.importArchive, keeping both", () => {
  const copyId = "trip-2" as TripId;
  const withUnknown = tripJson((j) => {
    j.top = 1;
    Object.assign(j.trip as Json, { cover: "photo-1" });
    Object.assign((j.photos as Json[])[0] ?? {}, { keptAs: "reduced" });
  });

  it("writes the archive's trip under the new identifier, changing only its id and name", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const before = await filesUnder(folder, "trip-1");
    const store = new TripStore(folder);

    await store.importArchive(await readOk(store, zip(tripEntries("trip-1", withUnknown))), "copy", copyId);

    const copied = await filesUnder(folder, "trip-2");
    const expected = JSON.parse(withUnknown) as Json & { trip: Json };
    expected.trip.id = "trip-2";
    expected.trip.name = "Japan (copy)";
    expect(JSON.parse(new TextDecoder().decode(copied["trip-2/trip.json"]))).toEqual(expected);
    expect(copied[`trip-2/photos/${names.dated}`]).toEqual(jpeg.dated);
    expect(copied[`trip-2/photos/${names.undated}`]).toEqual(jpeg.undated);
    expect(Object.keys(copied).sort()).toEqual([`trip-2/photos/${names.dated}`, `trip-2/photos/${names.undated}`, "trip-2/trip.json"]);
    expect(await store.load(copyId)).toMatchObject({ ok: true, file: { contents: { trip: { id: copyId, name: "Japan (copy)" } } } });
    expect(await filesUnder(folder, "trip-1")).toEqual(before);
  });

  it("names the copy (copy 2) when a trip on the device is already named with (copy)", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const store = new TripStore(folder);
    await store.save({ contents: { ...contents, trip: { ...contents.trip, id: "trip-3" as TripId, name: "Japan (copy)" } }, unknown: new Map() }, undefined);

    await store.importArchive(await readOk(store, zip(tripEntries())), "copy", copyId);

    expect(await store.load(copyId)).toMatchObject({ ok: true, file: { contents: { trip: { name: "Japan (copy 2)" } } } });
  });

  // Keep both is offered when the device's version cannot be read, and never touches it.
  it("keeps both when the device's version was saved by a newer version", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob([tripJson((j) => { j.schemaVersion = 2; })]));
    const before = await allFiles(folder);
    const store = new TripStore(folder);

    await store.importArchive(await readOk(store, zip(tripEntries())), "copy", copyId);

    expect(await filesUnder(folder, "trip-1")).toEqual(before);
    expect(await store.load(copyId)).toMatchObject({ ok: true });
  });

  // "... so a trip is never partly imported."
  it.each([1, 2, 3])("leaves no copy and the device's version as it was when write %i of 3 fails", async (failOn) => {
    const { folder, arm } = logged();
    await holdOld(folder);
    const before = await allFiles(folder);
    const store = new TripStore(folder);
    const read = await readOk(store, zip(tripEntries()));
    arm({ write: failOn });

    await expect(store.importArchive(read, "copy", copyId)).rejects.toThrow("The disk is full (test)");

    expect((await store.list()).map((e) => e.id)).toEqual([tripId]);
    expect(await store.load(copyId)).toBeUndefined();
    expect(await filesUnder(folder, "trip-1")).toEqual(before);
  });
});
