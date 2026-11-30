import { describe, expect, it } from "vitest";
import type { LogId, PhotoId, PhotoReading, PlaceId, TripContents, TripId } from "../src/domain";
import { TripStore } from "../src/storage";
import { fakeFolder } from "../src/storage/trip-store";
import { runImport } from "../src/ui";

// spec/features/photo-import.md, "When something fails": saving that fails stops the import and
// shows the error; copies are written before trip.json, so the trip as saved is unchanged. A
// failed write cannot be caused from a browser, so this runs the import routine over the
// in-memory folder; everything else about importing is tested end to end.

type Deps = Parameters<typeof runImport>[1];

const tripId = "trip-1" as TripId;
const contents: TripContents = { trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } }, places: [], logs: [], photos: [] };
const reading = (hash: string, hour: number): PhotoReading => ({
  contentHash: hash.repeat(64),
  capturedAt: { year: 2026, month: 10, day: 1, hour, minute: 0, second: 0 },
  offset: { kind: "offset", minutes: 540 },
  coords: { kind: "present", lat: 34.685, lng: 135.843 },
  modifiedAt: 0,
});
const readings: Record<string, PhotoReading> = { "a.jpg": reading("a", 10), "b.jpg": reading("b", 11) };
const files = Object.keys(readings).map((name) => new File([name], name, { type: "image/jpeg" }));

// The photo-reading providers run only in a browser; these hand back what the files hold.
const readPhoto: Deps["readPhoto"] = (file: File) => {
  const r = readings[file.name];
  if (!r) return Promise.reject(new Error(`unexpected file ${file.name}`));
  return Promise.resolve({ kind: "read" as const, reading: r, pixels: new Blob([file.name]) });
};
const writeCopy: Deps["writeCopy"] = (pixels: Blob) => Promise.resolve(pixels);

/** A folder holding `seed` (the empty trip by default), whose writes fail once `fails(path, writesSoFar)` says so. */
async function folderFailing(fails: (path: string, photoWrites: number) => boolean, seed: TripContents = contents) {
  const inner = fakeFolder();
  await new TripStore(inner).save({ contents: seed, unknown: new Map() });
  let photoWrites = 0;
  let failing = true;
  const folder: typeof inner = {
    ...inner,
    write(path, data) {
      if (path.includes("/photos/")) photoWrites += 1;
      if (failing && fails(path, photoWrites)) return Promise.reject(new Error("disk full"));
      return inner.write(path, data);
    },
  };
  const tripJson = async () => (await inner.read(`${tripId}/trip.json`))?.text();
  return { folder, inner, tripJson, heal: () => (failing = false) };
}

const run = (store: TripStore, current = contents) => runImport(files, { contents: current, store, readPhoto, writeCopy, now: 1_000 });

describe("runImport when saving fails", () => {
  it("stops with the error and leaves trip.json as it was when a copy cannot be written", async () => {
    const { folder, tripJson } = await folderFailing((path) => path.includes("/photos/"));
    const before = await tripJson();

    await expect(run(new TripStore(folder))).rejects.toThrow("disk full");
    expect(await tripJson()).toBe(before);
  });

  it("leaves trip.json as it was when a later copy fails after an earlier one was written", async () => {
    const { folder, inner, tripJson } = await folderFailing((path, photoWrites) => path.includes("/photos/") && photoWrites === 2);
    const before = await tripJson();

    await expect(run(new TripStore(folder))).rejects.toThrow("disk full");
    expect(await tripJson()).toBe(before);
    // The copy already written stays, unused.
    expect(await inner.list(`${tripId}/photos`)).toHaveLength(1);
  });

  it("stops with the error when trip.json itself cannot be written, leaving it as it was", async () => {
    // A trip that already holds a log, so "as it was" is more than an empty file.
    const time = { instant: Date.UTC(2026, 8, 30, 3), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" } as const;
    const seeded: TripContents = { ...contents, logs: [{ id: "earlier" as LogId, tripId, time, createdAt: 0, description: "Breakfast" }] };
    const { folder, inner, tripJson } = await folderFailing((path) => path.endsWith("trip.json"), seeded);
    const before = await tripJson();
    expect(before).toContain("Breakfast");

    await expect(run(new TripStore(folder), seeded)).rejects.toThrow("disk full");
    expect(await tripJson()).toBe(before);
    const saved = await new TripStore(inner).load(tripId);
    expect(saved?.ok && saved.file.contents).toEqual(seeded);
  });

  it("imports the same photos again once saving works, reusing the copies already written", async () => {
    const { folder, inner, heal } = await folderFailing((path, photoWrites) => path.includes("/photos/") && photoWrites === 2);
    const store = new TripStore(folder);
    await expect(run(store)).rejects.toThrow("disk full");
    heal();

    const outcome = await run(store);
    expect(outcome.summary).toMatchObject({ selected: 2, duplicates: 0 });
    expect(await inner.list(`${tripId}/photos`)).toHaveLength(2);
    const saved = await store.load(tripId);
    expect(saved?.ok && saved.file.contents.photos).toHaveLength(2);
  });
});

// photo-import.md, "Later imports fill in": an import can move photos already in the trip and
// remove a log it emptied. The routine saves the trip the import returns, and writes copies only
// for the photos the import added: the others' copies are already in the folder.
describe("runImport when a later import moves an earlier photo", () => {
  it("saves the whole trip after the import and writes a copy for the new photo only", async () => {
    const at = (minute: number) => ({ instant: Date.UTC(2026, 9, 1, 1, minute), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" }) as const;
    const seeded: TripContents = {
      ...contents,
      places: [{ id: "spot" as PlaceId, tripId, lat: 34.685, lng: 135.843, source: "inferred" }],
      logs: [
        { id: "waiting" as LogId, tripId, time: at(20), createdAt: 0, todo: ["no-place"] },
        { id: "after" as LogId, tripId, time: at(40), createdAt: 0, placeId: "spot" as PlaceId },
      ],
      photos: [
        { id: "p-waiting" as PhotoId, tripId, logId: "waiting" as LogId, contentHash: "b".repeat(64), time: at(20), timeSource: "metadata", coords: { kind: "absent" } },
        { id: "p-after" as PhotoId, tripId, logId: "after" as LogId, contentHash: "c".repeat(64), time: at(40), timeSource: "metadata", coords: { kind: "present", lat: 34.685, lng: 135.843 } },
      ],
    };
    const { folder, inner } = await folderFailing(() => false, seeded);
    const store = new TripStore(folder);
    // 10:00 at +09:00, at the same spot: the neighbour before the photo left waiting.
    const neighbour = new File(["a.jpg"], "a.jpg", { type: "image/jpeg" });

    const outcome = await runImport([neighbour], { contents: seeded, store, readPhoto, writeCopy, now: 1_000 });

    expect(outcome.summary).toMatchObject({ selected: 1, placed: 1, estimatedEarlier: 1 });
    expect(await inner.list(`${tripId}/photos`)).toHaveLength(1);
    const saved = await store.load(tripId);
    expect(saved?.ok && saved.file.contents).toEqual(outcome.contents);
    expect(outcome.contents.logs.map((l) => l.id)).not.toContain("waiting");
  });
});
