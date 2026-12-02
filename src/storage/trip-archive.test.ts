import fc from "fast-check";
import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, TripContents, TripId } from "../domain";
import { writeTripFile } from "./trip-file";
import { TripStore, fakeFolder, type Folder } from "./trip-store";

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
  await store.save({ contents, unknown: new Map() });
  if (json !== undefined) await folder.write("trip-1/trip.json", new Blob([json]));
  await store.savePhoto(dated, new Blob([jpeg.dated]));
  await store.savePhoto(undated, new Blob([jpeg.undated]));
  return { folder, store };
}

/** Every file in `folder`, by path. */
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
    async write(path, data) {
      writes.push(path);
      if (writes.length === failOn) throw new Error("The disk is full (test)");
      await inner.write(path, data);
    },
  };
  return { folder, writes };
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

  // "Entries are stored, not compressed, since JPEG does not shrink."
  it("stores its entries without compressing them", async () => {
    const { store } = await storedTrip();

    const archive = new Uint8Array(await (await store.exportArchive(tripId)).arrayBuffer());

    const methods = Object.entries(compressionMethods(archive)).filter(([name]) => !name.endsWith("/"));
    expect(methods.length).toBe(3);
    expect(methods.every(([, method]) => method === 0)).toBe(true);
  });
});

describe("TripStore.importArchive", () => {
  it("imports an exported trip on a device with no trip, giving back the same files", async () => {
    const saved = await storedTrip();
    const archive = await saved.store.exportArchive(tripId);
    const folder = fakeFolder();
    const store = new TripStore(folder);

    expect(await store.importArchive(archive)).toEqual({ ok: true, id: tripId });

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

    await new TripStore(folder).importArchive(await saved.store.exportArchive(tripId));

    const text = await (await folder.read("trip-1/trip.json"))?.text();
    expect(JSON.parse(text ?? "null")).toEqual(JSON.parse(withUnknown));
  });

  it("gives back every photo's copy as it was saved, whatever the photos", async () => {
    const hashes = fc.uniqueArray(fc.stringMatching(/^[0-9a-f]{64}$/), { minLength: 0, maxLength: 6, selector: (h) => h.slice(0, 12) });
    await fc.assert(
      fc.asyncProperty(hashes, fc.array(fc.uint8Array({ minLength: 1, maxLength: 64 }), { minLength: 6, maxLength: 6 }), async (hs, copies) => {
        const photos = hs.map((h, i) => ({ ...dated, id: `photo-${String(i)}` as PhotoId, contentHash: h, time: { ...at, instant: at.instant + i * 60_000 } }));
        const saved = new TripStore(fakeFolder());
        await saved.save({ contents: { ...contents, photos }, unknown: new Map() });
        for (const [i, p] of photos.entries()) await saved.savePhoto(p, new Blob([copies[i] ?? new Uint8Array()]));
        const store = new TripStore(fakeFolder());

        expect(await store.importArchive(await saved.exportArchive(tripId))).toEqual({ ok: true, id: tripId });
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

    expect(await new TripStore(folder).importArchive(archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  it("imports a zip holding entries for its folders too", async () => {
    const folder = fakeFolder();
    const archive = zip({ "trip-1/": new Uint8Array(), "trip-1/photos/": new Uint8Array(), ...tripEntries() });

    expect(await new TripStore(folder).importArchive(archive)).toEqual({ ok: true, id: tripId });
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

    expect(await new TripStore(folder).importArchive(archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
  });

  // spec/trip-format.md, "Layout": a photo's files are found by the hash at the end of the name.
  it("finds a photo's copy by its hash under a name that no longer matches its time", async () => {
    const folder = fakeFolder();
    const archive = zip({
      "trip-1/trip.json": strToU8(tripJson()),
      "trip-1/photos/2020-01-01_00-00-00_3f9a1c2e04d7.jpg": jpeg.dated,
    });

    expect(await new TripStore(folder).importArchive(archive)).toEqual({ ok: true, id: tripId });

    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  it("opens a trip whose photo has no copy in the archive, without that copy", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    const archive = zip({ "trip-1/trip.json": strToU8(tripJson()), [`trip-1/photos/${names.dated}`]: jpeg.dated });

    expect(await store.importArchive(archive)).toEqual({ ok: true, id: tripId });

    expect(await store.load(tripId)).toMatchObject({ ok: true, file: { contents } });
    expect(await bytes(await store.photo(dated))).toEqual(jpeg.dated);
    expect(await store.photo(undated)).toBeUndefined();
  });

  // "Importing writes the photos first and trip.json last."
  it("writes the photos first and trip.json last", async () => {
    const { folder, writes } = watched();

    await new TripStore(folder).importArchive(zip(tripEntries()));

    expect(writes.at(-1)).toBe("trip-1/trip.json");
    expect(writes.filter((w) => w === "trip-1/trip.json")).toHaveLength(1);
  });

  // "... and removes what it wrote if anything fails, so a trip is never partly imported."
  it.each([1, 2, 3])("leaves no trip behind when write %i of 3 fails, and says why", async (failOn) => {
    const { folder } = watched(failOn);
    const store = new TripStore(folder);

    await expect(store.importArchive(zip(tripEntries()))).rejects.toThrow("The disk is full (test)");

    expect(await folder.list("")).toEqual([]);
    expect(await store.tripIds()).toEqual([]);
  });

  // "A folder without trip.json, left when the app stopped during an import, is replaced."
  it("replaces a folder an earlier import left without trip.json", async () => {
    const folder = fakeFolder();
    await folder.write(`trip-1/photos/${names.dated}`, new Blob(["half written"]));
    await folder.write("trip-1/photos/2026-10-22_14-00-00_ffffffffffff.jpg", new Blob(["left over"]));

    expect(await new TripStore(folder).importArchive(zip(tripEntries()))).toEqual({ ok: true, id: tripId });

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

    expect(await new TripStore(folder).importArchive(zip(tripEntries()))).toEqual({ ok: true, id: tripId });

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

    expect(await new TripStore(folder).importArchive(archive)).toEqual({ ok: true, id: tripId });

    expect(Object.keys(await allFiles(folder)).sort()).toEqual(["trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "trip-1/photos/undated_bbbbbbbbbbbb.jpg", "trip-1/trip.json"]);
    expect(await bytes(await new TripStore(folder).photo(dated))).toEqual(jpeg.dated);
  });

  // spec/features/trips.md, "Exporting a trip": an archive of a trip the device holds is refused.
  it("refuses an archive of a trip the device already holds, leaving that trip as it was", async () => {
    const { folder } = watched();
    const store = new TripStore(folder);
    await store.save({ contents: { ...contents, trip: { ...contents.trip, name: "Kept" } }, unknown: new Map() });
    await store.savePhoto(dated, new Blob(["kept copy"]));
    const before = await allFiles(folder);

    const result = await store.importArchive(zip(tripEntries()));

    expect(result).toMatchObject({ ok: false, reason: "exists" });
    expect(await allFiles(folder)).toEqual(before);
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

    const result = await new TripStore(folder).importArchive(zip(entries));

    if (result.ok) throw new Error("opened an archive it should refuse");
    expect(reasons).toContain(result.reason);
    for (const detail of details) expect(result.detail).toMatch(detail);
    expect(writes).toEqual([]);
    expect(await folder.list("")).toEqual([]);
  });

  it("refuses a file that is not a zip, writing nothing", async () => {
    const { folder, writes } = watched();

    const result = await new TripStore(folder).importArchive(new Blob(["just some text, saved as .zip"]));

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
        const result = await store.importArchive(zip(entries));
        return result.ok ? "opened" : result.detail;
      }),
    );

    expect(new Set(details).size).toBe(3);
  });
});
