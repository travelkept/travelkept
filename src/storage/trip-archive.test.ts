import fc from "fast-check";
import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { approximatePoint, changeTime, tripSummary, type LogId, type Photo, type PhotoId, type PlaceId, type TripContents, type TripId } from "../domain";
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
  // spec/features/trips.md, "Import a trip": a zip that is not laid out as a trip's folder, or whose
  // trip.json is broken, is "damaged or incomplete", with the cause; a newer one is its own reason.
  const refused: [string, Record<string, Uint8Array>, string[], RegExp[]][] = [
    ["trip.json at the top of the zip", { "trip.json": strToU8(json), [`photos/${names.dated}`]: jpeg.dated }, ["damaged"], [/trip\.json/]],
    // The folders are named, so the user sees which one does not belong.
    ["two folders", { ...tripEntries(), "trip-2/trip.json": strToU8(json) }, ["damaged"], [/\b(2|two) folders/, /trip-1/, /trip-2/]],
    ["a second folder without trip.json", { ...tripEntries(), "extra/readme.txt": strToU8("readme") }, ["damaged"], [/\b(2|two) folders/, /trip-1/, /extra/]],
    ["no folder", {}, ["damaged"], [/no (trip )?folder/]],
    ["only what tools add", { ".DS_Store": strToU8("finder"), "__MACOSX/._trip.json": strToU8("fork") }, ["damaged"], [/no (trip )?folder/]],
    ["a folder without trip.json", { [`trip-1/photos/${names.dated}`]: jpeg.dated }, ["damaged"], [/trip\.json/]],
    // The folder's name and the trip's identifier are both named, so the user sees which differs.
    ["a renamed folder", tripEntries("my trip"), ["damaged"], [/my trip[\s\S]*trip-1|trip-1[\s\S]*my trip/]],
    ["a path leaving the folder", { ...tripEntries(), "trip-1/photos/../../escape.jpg": jpeg.dated }, ["damaged"], [/\.\./, /leav/]],
    ["a path leaving the zip", { ...tripEntries(), "../escape.jpg": jpeg.dated }, ["damaged"], [/\.\./, /leav/]],
    // "A \ in an entry's path is read as /": a path written with \ cannot leave the folder either.
    ["a path leaving the folder through \\", { ...tripEntries(), "trip-1\\photos\\..\\..\\escape.jpg": jpeg.dated }, ["damaged"], [/\.\./, /leav/]],
    ["a path leaving the zip through \\", { ...tripEntries(), "..\\escape.jpg": jpeg.dated }, ["damaged"], [/\.\./, /leav/]],
    ["an absolute path", { ...tripEntries(), "/tmp/escape.jpg": jpeg.dated }, ["damaged"], [/\/tmp\/escape\.jpg/]],
    ["a trip.json that is not JSON", tripEntries("trip-1", "{ half a file"), ["damaged"], [/JSON/]],
    // spec/trip-format.md, "Changing the format": the error names the field at fault.
    ["a trip.json with a field at fault", tripEntries("trip-1", tripJson((j) => Object.assign((j.logs as Json[])[0] ?? {}, { placeId: "nowhere" }))), ["damaged"], [/logs\[0\]\.placeId/]],
    ["a trip.json from a newer version", tripEntries("trip-1", tripJson((j) => { j.schemaVersion = 3; })), ["newer-version"], [/./]],
  ];

  it.each(refused)("refuses %s, writing nothing", async (_, entries, reasons, details) => {
    const { folder, writes } = watched();

    const result = await new TripStore(folder).readArchive(zip(entries));

    if (result.ok) throw new Error("opened an archive it should refuse");
    expect(reasons).toContain(result.reason);
    for (const detail of details) expect(result.detail).toMatch(detail);
    // A damaged file's cause is shown under the headline, as a sentence.
    if (result.reason === "damaged") expect(result.cause).toMatch(/^[A-Z].*\.$/);
    expect(writes).toEqual([]);
    expect(await folder.list("")).toEqual([]);
  });

  // spec/features/trips.md, "Import a trip": "This isn't a TravelKept trip file." for a file that
  // is not a zip.
  it("refuses a file that is not a zip as not a trip file, writing nothing", async () => {
    const { folder, writes } = watched();

    const result = await new TripStore(folder).readArchive(new Blob(["just some text, saved as .zip"]));

    if (result.ok) throw new Error("opened a file that is not a zip");
    expect(result.reason).toBe("not-trip-file");
    expect(result.detail).toMatch(/not a zip/);
    expect(writes).toEqual([]);
  });

  // "a zip that cannot be opened" is damaged, not "not a trip file": it starts as a zip does.
  it("refuses a zip cut short as damaged, naming the cause, writing nothing", async () => {
    const { folder, writes } = watched();
    const whole = new Uint8Array(await zip(tripEntries()).arrayBuffer());

    const result = await new TripStore(folder).readArchive(new Blob([whole.slice(0, Math.floor(whole.length / 2))]));

    if (result.ok) throw new Error("opened a zip cut short");
    expect(result.reason).toBe("damaged");
    // In plain words, the library's own message staying in the detail.
    expect(result.cause).toBe("The zip can't be opened.");
    expect(result.detail).toContain("(");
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
    ["from a newer version", "newer-version", tripJson((j) => { j.schemaVersion = 3; })],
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
    const newer = tripJson((j) => { j.schemaVersion = 3; });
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
    await folder.write("trip-1/trip.json", new Blob([tripJson((j) => { j.schemaVersion = 3; })]));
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

// ---- sharing a trip as a file ----

// spec/trip-format.md, "Where the folders live": "The share export, from Export trip ... holds what
// its sheet chose. Its trip.json has no importedFrom and no private marks, and carries sharedBy and
// partial at its top level. With private items left out, it has neither them nor their unknown
// fields, nor the photo files of photos it leaves out, and when partial it has no removed." And "A
// place shown as area only": its point and its photos' points rounded, its copies rewritten, "A copy
// that cannot be rewritten fails the export ... Every other copy is the device's, byte for byte."
// spec/features/trips.md, "Exporting a trip". What a user sees of it is in
// tests/e2e/both-share-export.spec.ts.

const T0 = Date.UTC(2026, 10, 1, 9, 0);
const LATER = T0 + 60_000;
const NOW = T0 + 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

// Numbers with many digits, so one left anywhere in trip.json shows in its text.
const exact = { inn: { lat: 35.01234567, lng: 135.76543211 }, photo: { lat: 35.01231111, lng: 135.76549999 } };
const shot = (n: number, logId: string, fields: Partial<Photo> = {}): Photo => ({
  ...dated,
  id: `p-${String(n)}` as PhotoId,
  logId: logId as LogId,
  contentHash: String(n).repeat(64),
  time: { ...at, instant: at.instant + n * 60_000 },
  ...fields,
});
/**
 * Japan: log-1 at the inn (a photo with its own exact point, one with none); log-2, private, at the
 * cafe; log-3 at the cafe (a private photo and an open one). The trip was itself imported from Kai.
 */
const sharing: TripContents = {
  trip: { ...contents.trip, importedFrom: { sharedBy: "Kai", at: T0 - 86_400_000 } },
  places: [
    { id: "inn" as PlaceId, tripId, ...exact.inn, name: "Ryokan", providerId: "osm:N4242", source: "search" },
    { id: "cafe" as PlaceId, tripId, lat: 35.005, lng: 135.76, name: "Cafe", source: "search" },
  ],
  logs: [
    { id: "log-1" as LogId, tripId, time: at, createdAt: 0, placeId: "inn" as PlaceId },
    { id: "log-2" as LogId, tripId, time: { ...at, instant: at.instant + 3_600_000 }, createdAt: 0, placeId: "cafe" as PlaceId, private: true },
    { id: "log-3" as LogId, tripId, time: { ...at, instant: at.instant + 7_200_000 }, createdAt: 0, placeId: "cafe" as PlaceId },
  ],
  photos: [
    shot(1, "log-1", { coords: { kind: "present", ...exact.photo } }),
    shot(2, "log-1"),
    shot(3, "log-2"),
    shot(4, "log-3", { private: true }),
    shot(5, "log-3"),
  ],
  removed: [{ kind: "log", id: "gone", at: changeTime(T0 - 1000) }],
};
/** Each photo's copy: those left out as private are large, so a size counting them shows. */
const copyOf = (n: number) => new Uint8Array(n === 3 || n === 4 ? 100_000 : 1_000).fill(n);

/** A store holding `sharing` and its copies, its trip.json carrying unknown fields that would leak. */
async function sharingTrip(): Promise<{ folder: Folder; store: TripStore }> {
  const folder = fakeFolder();
  const store = new TripStore(folder, { now: () => T0 });
  await store.save({ contents: sharing, unknown: new Map() }, undefined);
  const json = JSON.parse((await (await folder.read("trip-1/trip.json"))?.text()) ?? "{}") as Json & { logs: Json[]; photos: Json[]; places: Json[] };
  Object.assign(json.logs[1] ?? {}, { secretNote: "the flat's door code" });
  Object.assign(json.photos[2] ?? {}, { keptAs: "secret-copy" });
  Object.assign(json.places[0] ?? {}, { entrance: `${String(exact.inn.lat)},${String(exact.inn.lng)}` });
  Object.assign(json.photos[0] ?? {}, { altitude: { lat: exact.photo.lat, lng: exact.photo.lng } });
  await folder.write("trip-1/trip.json", new Blob([JSON.stringify(json, null, 2)]));
  for (const [i, p] of sharing.photos.entries()) await store.savePhoto(p, new Blob([copyOf(i + 1)]));
  return { folder, store };
}

/** A rewrite that records what it was asked and marks the copies it gives. */
function recorder() {
  const asked: Photo[] = [];
  const marked = (p: Photo) => strToU8(`rewritten ${p.id}`);
  return { asked, marked, rewrite: (_copy: Blob, p: Photo) => { asked.push(p); return Promise.resolve(new Blob([marked(p)])); } };
}
const choose = (leaveOutPrivate: boolean, areaOnly: string[] = []) => ({ leaveOutPrivate, areaOnly: new Set(areaOnly as PlaceId[]) });
const jsonIn = (entries: Record<string, Uint8Array>) => JSON.parse(new TextDecoder().decode(entries["trip-1/trip.json"])) as Json & { logs: Json[]; photos: Json[]; places: Json[] };
const photoFiles = (entries: Record<string, Uint8Array>) => Object.keys(entries).filter((n) => n.includes("/photos/")).map((n) => n.slice("trip-1/photos/".length)).sort();
const nameOf = (n: number) => {
  const p = sharing.photos[n - 1];
  if (!p) throw new Error("fixture");
  return p;
};
const fileNameOf = async (folder: Folder, n: number) => {
  const p = nameOf(n);
  const found = (await folder.list("trip-1/photos")).find((name) => name.includes(`_${p.contentHash.slice(0, 12)}.`));
  if (!found) throw new Error(`no file for ${p.id}`);
  return found;
};

describe("TripStore.exportShared, leaving out private", () => {
  it("holds only the files of the photos it keeps, each the device's byte for byte", async () => {
    const { folder, store } = await sharingTrip();
    const { rewrite, asked } = recorder();

    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(true), sharedBy: "Mina", rewrite }));

    expect(photoFiles(entries)).toEqual([await fileNameOf(folder, 1), await fileNameOf(folder, 2), await fileNameOf(folder, 5)].sort());
    for (const n of [1, 2, 5]) expect(entries[`trip-1/photos/${await fileNameOf(folder, n)}`]).toEqual(copyOf(n));
    expect(asked).toEqual([]);
  });

  it("writes trip.json without what it leaves out, private marks or deletions, saying who shared it and that it is partial", async () => {
    const { store } = await sharingTrip();

    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(true), sharedBy: "Mina", rewrite: recorder().rewrite }));

    const json = jsonIn(entries);
    expect(json).toMatchObject({ schemaVersion: 2, sharedBy: "Mina", partial: true });
    expect(json).not.toHaveProperty("removed");
    expect(json.logs.map((l) => l.id)).toEqual(["log-1", "log-3"]);
    expect(json.photos.map((p) => p.id).sort()).toEqual(["p-1", "p-2", "p-5"]);
    const text = new TextDecoder().decode(entries["trip-1/trip.json"]);
    expect(text).not.toContain('"private"');
    expect(text).not.toContain("door code");
    expect(text).not.toContain("secret-copy");
  });

  it("never holds where the trip was itself imported from", async () => {
    const { store } = await sharingTrip();
    for (const leaveOut of [true, false]) {
      const entries = await unzipped(await store.exportShared(tripId, { choices: choose(leaveOut), rewrite: recorder().rewrite }));
      expect(jsonIn(entries).trip).not.toHaveProperty("importedFrom");
    }
  });

  it("holds every photo and record, without private marks, when Leave out private is off; not partial, deletions kept", async () => {
    const { store } = await sharingTrip();

    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(false), rewrite: recorder().rewrite }));

    const json = jsonIn(entries);
    expect(photoFiles(entries)).toHaveLength(5);
    expect(json.logs).toHaveLength(3);
    expect(json).toHaveProperty("partial", false);
    expect(json).not.toHaveProperty("sharedBy");
    expect(json.removed).toEqual([{ kind: "log", id: "gone", at: iso(T0 - 1000) }]);
    expect(new TextDecoder().decode(entries["trip-1/trip.json"])).not.toContain('"private"');
  });

  it("stores its entries without compressing them", async () => {
    const { store } = await sharingTrip();
    const archive = new Uint8Array(await (await store.exportShared(tripId, { choices: choose(true), rewrite: recorder().rewrite })).arrayBuffer());
    expect(Object.entries(compressionMethods(archive)).filter(([name]) => !name.endsWith("/")).every(([, method]) => method === 0)).toBe(true);
  });

  // trips.md: "Preparing… 40 of 152 photos".
  it("tells its progress over the photos the file holds", async () => {
    const { store } = await sharingTrip();
    const progress: [number, number][] = [];

    await store.exportShared(tripId, { choices: choose(true), rewrite: recorder().rewrite, onProgress: (done, total) => progress.push([done, total]) });

    expect(progress.at(-1)).toEqual([3, 3]);
    expect(progress.every(([, total]) => total === 3)).toBe(true);
    expect(progress.map(([done]) => done)).toEqual([...progress.map(([done]) => done)].sort((a, b) => a - b));
  });

  // trips.md: "Closing the sheet while it builds stops it".
  it("stops when asked to, giving no file", async () => {
    const { store } = await sharingTrip();
    const stop = new AbortController();
    stop.abort();
    await expect(store.exportShared(tripId, { choices: choose(true), rewrite: recorder().rewrite, signal: stop.signal })).rejects.toThrow();
  });

  // spec/trip-format.md, "trip.json": `partial` is in every shared file, so it is the one difference.
  it("is the full archive but for partial: false, when it leaves nothing out and shows nothing as area only", async () => {
    const { store } = await storedTrip();

    const shared = await unzipped(await store.exportShared(tripId, { choices: choose(true), rewrite: recorder().rewrite }));

    const full = await unzipped(await store.exportArchive(tripId));
    const fullJson = jsonIn(full);
    expect(jsonIn(shared)).toEqual({ ...fullJson, partial: false });
    expect({ ...shared, "trip-1/trip.json": full["trip-1/trip.json"] }).toEqual(full);
  });

  it("writes nothing on the device", async () => {
    const { folder, store } = await sharingTrip();
    const before = await allFiles(folder);
    await store.exportShared(tripId, { choices: choose(true, ["inn"]), sharedBy: "Mina", rewrite: recorder().rewrite });
    expect(await allFiles(folder)).toEqual(before);
  });
});

describe("TripStore.exportShared, showing a place as area only", () => {
  it("rewrites the copy of every photo of a log at the place, with the record as the file holds it", async () => {
    const { folder, store } = await sharingTrip();
    const { rewrite, asked, marked } = recorder();

    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(true, ["inn"]), rewrite }));

    expect(asked.map((p) => p.id).sort()).toEqual(["p-1", "p-2"]);
    expect(asked.find((p) => p.id === "p-1")?.coords).toEqual({ kind: "present", ...approximatePoint(exact.photo), approximate: true });
    expect(asked.find((p) => p.id === "p-2")?.coords).toEqual({ kind: "absent" });
    for (const p of asked) expect(entries[`trip-1/photos/${await fileNameOf(folder, Number(p.id.slice(2)))}`]).toEqual(marked(p));
    expect(entries[`trip-1/photos/${await fileNameOf(folder, 5)}`]).toEqual(copyOf(5));
  });

  it("leaves the exact numbers nowhere in trip.json, unknown fields included, and keeps the name", async () => {
    const { store } = await sharingTrip();

    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(false, ["inn"]), rewrite: recorder().rewrite }));

    const text = new TextDecoder().decode(entries["trip-1/trip.json"]);
    for (const n of [exact.inn.lat, exact.inn.lng, exact.photo.lat, exact.photo.lng]) expect(text).not.toContain(String(n));
    const inn = jsonIn(entries).places.find((p) => p.id === "inn");
    expect(inn).toMatchObject({ ...approximatePoint(exact.inn), name: "Ryokan", approximate: true });
    expect(inn).not.toHaveProperty("providerId");
  });

  it("is not partial for that alone", async () => {
    const { store } = await sharingTrip();
    const entries = await unzipped(await store.exportShared(tripId, { choices: choose(false, ["inn"]), rewrite: recorder().rewrite }));
    expect(jsonIn(entries)).toHaveProperty("partial", false);
  });

  it("fails the export when a copy cannot be rewritten", async () => {
    const { store } = await sharingTrip();
    const failing = () => Promise.reject(new Error("The copy could not be read (test)"));

    await expect(store.exportShared(tripId, { choices: choose(true, ["inn"]), rewrite: failing })).rejects.toThrow("The copy could not be read (test)");
  });
});

// trip-format.md: "The full archive, from 'Export first' ... its trip.json as the device keeps it,
// private marks and importedFrom included."
describe("TripStore.exportArchive, of a trip with private marks", () => {
  it("keeps everything, the private marks and where it was imported from included", async () => {
    const { folder, store } = await sharingTrip();

    const entries = await unzipped(await store.exportArchive(tripId));

    expect(entries["trip-1/trip.json"]).toEqual(await bytes(await folder.read("trip-1/trip.json")));
    expect(photoFiles(entries)).toHaveLength(5);
  });
});

// trips.md, "Exporting a trip": "152 photos · about 45 MB", "counting only the photos the file will
// hold and following the choices".
describe("TripStore.exportEstimate", () => {
  it("counts the photos the file will hold, following Leave out private", async () => {
    const { store } = await sharingTrip();
    expect((await store.exportEstimate(tripId, choose(true))).photos).toBe(3);
    expect((await store.exportEstimate(tripId, choose(false))).photos).toBe(5);
  });

  it("counts the size of the copies the file will hold, and not of those it leaves out", async () => {
    const { store } = await sharingTrip();
    const kept = 3 * 1_000;
    const leftOut = 2 * 100_000;

    const leaving = await store.exportEstimate(tripId, choose(true));
    const all = await store.exportEstimate(tripId, choose(false));

    expect(leaving.bytes).toBeGreaterThanOrEqual(kept);
    expect(leaving.bytes).toBeLessThan(kept + leftOut / 4);
    expect(all.bytes).toBeGreaterThanOrEqual(kept + leftOut);
  });

  it("writes nothing", async () => {
    const { folder, store } = await sharingTrip();
    const before = await allFiles(folder);
    await store.exportEstimate(tripId, choose(true, ["inn"]));
    expect(await allFiles(folder)).toEqual(before);
  });
});

// ---- importing a shared file ----

// trip-format.md, "trip.json": `sharedBy` is "the name the user gave ..., at most 100 characters".
describe("TripStore.exportShared, the sharer's name", () => {
  it.each([
    ["spaces around it", "  Mina  ", "Mina"],
    ["150 characters", ` ${"m".repeat(150)} `, "m".repeat(100)],
  ])("writes a name with %s as the importer accepts it", async (_, typed, written) => {
    const { store } = await sharingTrip();

    const zipped = await store.exportShared(tripId, { choices: choose(true), sharedBy: typed, rewrite: recorder().rewrite });

    expect(jsonIn(await unzipped(zipped)).sharedBy).toBe(written);
    expect(await store.readArchive(zipped)).toMatchObject({ ok: true });
  });
});

// trip-format.md, "Where the folders live": "sharedBy and partial are read on import ... and never
// written to the device, Drive or a later export. Importing a share export as a new trip, a kept
// copy or a replace sets trip.importedFrom, which is not an edit: it changes no change time. A full
// archive never sets it, and a merge leaves it as it was."

// Before the device's own saves at T0, so the device's version of the trip is the later one.
const ARCHIVE_STAMP = "2026-10-25T08:00:00Z";
/** trip.json of a share export: the trip stamped, who shared it, and whether it is partial. */
const sharedJson = (top: Json = { sharedBy: "Mina", partial: true }, change?: (json: Json) => void) =>
  tripJson((j) => {
    Object.assign(j, top);
    Object.assign(j.trip as Json, { changedAt: ARCHIVE_STAMP });
    change?.(j);
  });
const sharedZip = (top?: Json, change?: (json: Json) => void) => zip(tripEntries("trip-1", sharedJson(top, change)));
const written = async (folder: Folder, id = "trip-1") => JSON.parse((await (await folder.read(`${id}/trip.json`))?.text()) ?? "{}") as Json & { trip: Json };
const loaded = async (store: TripStore, id: TripId = tripId) => {
  const read = await store.load(id);
  if (!read?.ok) throw new Error("not loaded");
  return read.file.contents;
};

describe("TripStore.readArchive, of a shared file", () => {
  it("says who shared it and whether it is partial", async () => {
    const read = await readOk(new TripStore(fakeFolder()), sharedZip());
    expect(read.archive.shared).toEqual({ sharedBy: "Mina", partial: true });
  });

  it("says nothing of sharing for a full archive", async () => {
    const read = await readOk(new TripStore(fakeFolder()), zip(tripEntries()));
    expect(read.archive.shared).toBeUndefined();
  });

  // For the Replace confirm's counts (trips.md, "Import a trip").
  it("gives the device's readable version itself, to count what a replace would remove", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const read = await readOk(new TripStore(folder), sharedZip());
    expect(read).toMatchObject({ existing: "readable", existingContents: { trip: { name: "Kept" }, photos: [{ id: "photo-1" }, { id: "photo-3" }] } });
  });
});

describe("TripStore.importArchive, of a shared file", () => {
  it("sets where a new trip was imported from, not as an edit, and keeps no sharing fields", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder, { now: () => NOW });

    await store.importArchive(await readOk(store, sharedZip()), "new");

    const trip = (await loaded(store)).trip;
    expect(trip.importedFrom).toEqual({ sharedBy: "Mina", at: NOW });
    expect(trip.changedAt).toBe(Date.parse(ARCHIVE_STAMP));
    const json = await written(folder);
    expect(json).not.toHaveProperty("sharedBy");
    expect(json).not.toHaveProperty("partial");
  });

  it("sets where it was imported from without a name when the file names no one", async () => {
    const store = new TripStore(fakeFolder(), { now: () => NOW });
    await store.importArchive(await readOk(store, sharedZip({ partial: true })), "new");
    expect((await loaded(store)).trip.importedFrom).toEqual({ at: NOW });
  });

  it("sets nothing for a full archive", async () => {
    const store = new TripStore(fakeFolder(), { now: () => NOW });
    await store.importArchive(await readOk(store, zip(tripEntries())), "new");
    expect((await loaded(store)).trip).not.toHaveProperty("importedFrom");
  });

  it("keeps the importedFrom a full archive's trip already holds, as it was", async () => {
    const store = new TripStore(fakeFolder(), { now: () => NOW });
    const backup = zip(tripEntries("trip-1", tripJson((j) => Object.assign(j.trip as Json, { importedFrom: { sharedBy: "Kai", at: "2026-11-01T00:00:00Z" } }))));
    await store.importArchive(await readOk(store, backup), "new");
    expect((await loaded(store)).trip.importedFrom).toEqual({ sharedBy: "Kai", at: Date.UTC(2026, 10, 1) });
  });

  it("sets it on the device's version it replaces, keeping no sharing fields", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const store = new TripStore(folder, { now: () => NOW });

    await store.importArchive(await readOk(store, sharedZip()), "replace");

    expect((await loaded(store)).trip.importedFrom).toEqual({ sharedBy: "Mina", at: NOW });
    const json = await written(folder);
    expect(json).not.toHaveProperty("sharedBy");
    expect(json).not.toHaveProperty("partial");
  });

  // trip-format.md: "Keeping both writes the archive's trip under a new identifier and folder: only
  // trip.id and the name change, besides importedFrom for a share export".
  it("sets it on a kept copy, named (copy), keeping no sharing fields", async () => {
    const folder = fakeFolder();
    await holdOld(folder);
    const store = new TripStore(folder, { now: () => NOW });
    const copyId = "trip-2" as TripId;

    await store.importArchive(await readOk(store, sharedZip()), "copy", copyId);

    expect((await loaded(store, copyId)).trip).toMatchObject({ name: "Japan (copy)", importedFrom: { sharedBy: "Mina", at: NOW } });
    const json = await written(folder, "trip-2");
    expect(json).not.toHaveProperty("sharedBy");
    expect(json).not.toHaveProperty("partial");
  });
});

// trip-format.md: "Merging writes in the device's folder: first the archive's photo files the device
// does not have, by hash, then the merged trip.json in one write. It removes no photo file and
// records nothing in removed. A photo whose time the archive's version changed later is renamed and
// its copy rewritten, as an edit does. A stop before trip.json leaves the device's version whole."
// trips.md, "Import a trip", "Merge".
describe("TripStore.importArchive, merging", () => {
  /** The device's version of trip-1 (photo-1 and photo-3), saved at T0. */
  async function holdStamped(folder: Folder, trip: Partial<TripContents["trip"]> = {}) {
    const store = new TripStore(folder, { now: () => T0 });
    await store.save({ contents: { ...oldContents, trip: { ...oldContents.trip, ...trip } }, unknown: new Map() }, undefined);
    await store.savePhoto(dated, new Blob([jpeg.dated]));
    await store.savePhoto(oldOnly, new Blob([oldJpeg]));
  }
  const noRewrite = () => Promise.reject(new Error("no copy should be rewritten (test)"));

  it("writes only the photo files the device does not have, then trip.json, and removes none", async () => {
    const { folder, ops, arm } = logged();
    await holdStamped(folder);
    const before = await allFiles(folder);
    const store = new TripStore(folder, { now: () => NOW });
    const read = await readOk(store, sharedZip());
    arm();

    await store.importArchive(read, "merge", noRewrite);

    expect(ops).toEqual([`write trip-1/photos/${names.undated}`, "write trip-1/trip.json"]);
    const after = await allFiles(folder);
    expect(after[`trip-1/photos/${names.dated}`]).toEqual(before[`trip-1/photos/${names.dated}`]);
    expect(after[`trip-1/photos/${oldName}`]).toEqual(oldJpeg);
    expect(after[`trip-1/photos/${names.undated}`]).toEqual(jpeg.undated);
  });

  it("holds the photos and logs of both, the later change winning", async () => {
    const folder = fakeFolder();
    await holdStamped(folder);
    const store = new TripStore(folder, { now: () => NOW });

    await store.importArchive(await readOk(store, sharedZip({ partial: true }, (j) => Object.assign(j.trip as Json, { name: "Japan 2026", changedAt: iso(LATER) }))), "merge", noRewrite);

    const merged = await loaded(store);
    expect(merged.photos.map((p) => p.id).sort()).toEqual(["photo-1", "photo-2", "photo-3"]);
    expect(merged.trip.name).toBe("Japan 2026");
  });

  it("keeps the device's version of what it changed later", async () => {
    const folder = fakeFolder();
    await holdStamped(folder);
    const store = new TripStore(folder, { now: () => NOW });

    await store.importArchive(await readOk(store, sharedZip()), "merge", noRewrite);

    expect((await loaded(store)).trip.name).toBe("Kept");
  });

  it("deletes nothing a whole file records as deleted, and records no deletion", async () => {
    const folder = fakeFolder();
    await holdStamped(folder);
    const store = new TripStore(folder, { now: () => NOW });
    const deleting = sharedZip({ sharedBy: "Mina" }, (j) => {
      j.removed = [{ kind: "photo", id: "photo-3", at: iso(LATER) }];
    });

    await store.importArchive(await readOk(store, deleting), "merge", noRewrite);

    expect((await loaded(store)).photos.map((p) => p.id)).toContain("photo-3");
    expect(await folder.read(`trip-1/photos/${oldName}`)).toBeDefined();
    expect((await written(folder)).removed ?? []).toEqual([]);
  });

  it("leaves where the trip was imported from as it was, and keeps no sharing fields", async () => {
    for (const importedFrom of [undefined, { sharedBy: "Kai", at: T0 - 1000 }]) {
      const folder = fakeFolder();
      await holdStamped(folder, importedFrom ? { importedFrom } : {});
      const store = new TripStore(folder, { now: () => NOW });

      await store.importArchive(await readOk(store, sharedZip()), "merge", noRewrite);

      expect((await loaded(store)).trip.importedFrom).toEqual(importedFrom);
      const json = await written(folder);
      expect(json).not.toHaveProperty("sharedBy");
      expect(json).not.toHaveProperty("partial");
    }
  });

  it("renames and rewrites the device's copy of a photo whose time the file changed later", async () => {
    const folder = fakeFolder();
    await holdStamped(folder);
    const store = new TripStore(folder, { now: () => NOW });
    const asked: Photo[] = [];
    const rewrite = (_copy: Blob, p: Photo) => {
      asked.push(p);
      return Promise.resolve(new Blob([strToU8(`rewritten ${p.id}`)]));
    };
    // An hour later on the photo's clock: 14:21:19 where it was taken.
    const retimed = sharedZip(undefined, (j) => {
      const first = (j.photos as Json[])[0] ?? {};
      Object.assign(first.time as Json, { instant: "2026-10-22T05:21:19Z" });
      Object.assign(first, { changedAt: iso(LATER) });
    });

    await store.importArchive(await readOk(store, retimed), "merge", rewrite);

    const names1 = (await folder.list("trip-1/photos")).filter((n) => n.includes("_3f9a1c2e04d7."));
    expect(names1).toEqual(["2026-10-22_14-21-19_3f9a1c2e04d7.jpg"]);
    expect(asked.map((p) => [p.id, p.time.instant])).toEqual([["photo-1", Date.UTC(2026, 9, 22, 5, 21, 19)]]);
    expect(await bytes(await folder.read("trip-1/photos/2026-10-22_14-21-19_3f9a1c2e04d7.jpg"))).toEqual(strToU8("rewritten photo-1"));
  });

  it("leaves the device's version whole when a write fails before trip.json", async () => {
    const { folder, arm } = logged();
    await holdStamped(folder);
    const before = await allFiles(folder);
    const store = new TripStore(folder, { now: () => NOW });
    const read = await readOk(store, sharedZip());
    arm({ write: 2 });

    await expect(store.importArchive(read, "merge", noRewrite)).rejects.toThrow("The disk is full (test)");

    expect((await allFiles(folder))["trip-1/trip.json"]).toEqual(before["trip-1/trip.json"]);
    expect(await loaded(store)).toMatchObject({ trip: { name: "Kept" } });
  });

  // trips.md: "When the device's version was saved by a newer version of the app, Replace and
  // Merge are not offered, since the app never rewrites a file it cannot read".
  it("refuses to merge into a device version it cannot read, changing nothing", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob([tripJson((j) => { j.schemaVersion = 3; })]));
    const before = await allFiles(folder);
    const store = new TripStore(folder);

    await expect(store.importArchive(await readOk(store, sharedZip()), "merge", noRewrite)).rejects.toThrow();

    expect(await allFiles(folder)).toEqual(before);
  });
});
