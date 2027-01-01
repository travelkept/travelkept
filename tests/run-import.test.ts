import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LogId, LookupKind, LookupMemory, PhotoId, PhotoReading, PlaceId, PoiCandidate, TripContents, TripId } from "../src/domain";
import { fakePointsOfInterest, keptPointsOfInterest, overpassPreloader, type PointsOfInterest } from "../src/providers";
import { TripStore } from "../src/storage";
import { fakeFolder } from "../src/storage/trip-store";
import { runImport } from "../src/ui";
import { namingFailures, namingLines } from "../src/ui/summary-lines";
import { unstamped } from "./unstamped";

// spec/features/photo-import.md, "When something fails": saving that fails stops the import and
// shows the error; copies are written before trip.json, so the trip as saved is unchanged. A
// failed write cannot be caused from a browser, so this runs the import routine over the
// in-memory folder; everything else about importing is tested end to end.

// `onPlacing` is said once every file is read, before the photos are placed and saved
// (spec/features/photo-import.md, "Choosing photos"); spelled out here until ImportDeps has it.
type Deps = Parameters<typeof runImport>[1];
type ReadPhoto = Awaited<ReturnType<Deps["readPhoto"]>>;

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
  await new TripStore(inner).save({ contents: seed, unknown: new Map() }, undefined);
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

/** Points of interest that find nothing, for the tests about other things than naming places. */
const findsNothing: PointsOfInterest = { near: () => Promise.resolve([]), nearEach: (points) => Promise.resolve(points.map(() => [])) };
const noNaming = () => ({ pointsOfInterest: findsNothing, isOnline: () => true, names: "local" as const });

/** The device's kept lookups, held in a map, for the tests that run the real kept points of interest. */
function mapMemory(): LookupMemory {
  const entries = new Map<string, { value: unknown; writtenAt: number; trips: Set<TripId> }>();
  const id = (kind: LookupKind, key: string) => `${kind} ${key}`;
  return {
    get: (kind, key, trip) => {
      const found = entries.get(id(kind, key));
      found?.trips.add(trip);
      return Promise.resolve(found && { value: found.value, writtenAt: found.writtenAt });
    },
    list: (kind) => Promise.resolve([...entries].filter(([k]) => k.startsWith(`${kind} `)).map(([k, e]) => ({ key: k.slice(kind.length + 1), value: e.value, writtenAt: e.writtenAt }))),
    put: (kind, key, value, trip) => {
      entries.set(id(kind, key), { value, writtenAt: 1_000, trips: new Set([trip]) });
      return Promise.resolve();
    },
    forget: (kind, key) => {
      entries.delete(id(kind, key));
      return Promise.resolve();
    },
    dropTrip: () => Promise.resolve(),
    retag: () => Promise.resolve(),
  };
}

const run = (store: TripStore, current = contents) => runImport(files, { contents: current, store, readPhoto, writeCopy, now: 1_000, ...noNaming() });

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
    expect(unstamped(saved?.ok && saved.file.contents)).toEqual(seeded);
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

    const outcome = await runImport([neighbour], { contents: seeded, store, readPhoto, writeCopy, now: 1_000, ...noNaming() });

    expect(outcome.summary).toMatchObject({ selected: 1, placed: 1, estimatedEarlier: 1 });
    expect(await inner.list(`${tripId}/photos`)).toHaveLength(1);
    const saved = await store.load(tripId);
    expect(saved?.ok && saved.file.contents).toEqual(outcome.contents);
    expect(outcome.contents.logs.map((l) => l.id)).not.toContain("waiting");
  });
});

// photo-import.md, "Choosing photos": "A few photos are read at once"; the progress counts "how
// many files are done", every file chosen counting; "Placing photos…" follows while the photos
// are placed and saved. The reads here finish only when the test says, in any order it picks.

/** What a file reads as, or the error its read fails with. */
type Answer = ReadPhoto | Error;

const noTime = (hash: string, modifiedAt: number): PhotoReading => ({ contentHash: hash.repeat(64), coords: { kind: "absent" }, modifiedAt });
const read = (r: PhotoReading): ReadPhoto => ({ kind: "read", reading: r, pixels: new Blob([r.contentHash]) });

/**
 * Files to import, in the order chosen: photos placed, a photo chosen twice under two names with
 * two file times (so which reading is kept depends on the order they are taken in), a format not
 * supported yet, two that cannot be read, and one that is not a photo.
 */
const mixed: [string, Answer][] = [
  ["a.jpg", read(reading("a", 10))],
  ["c.jpg", read(noTime("c", Date.UTC(2026, 9, 1, 5)))],
  ["e.jpg", new Error("broken e")],
  ["b.jpg", read(reading("b", 11))],
  ["d.tiff", { kind: "unsupported", format: "TIFF" }],
  ["c-again.jpg", read(noTime("c", Date.UTC(2026, 9, 1, 7)))],
  ["notes.txt", { kind: "not-a-photo" }],
  ["f.jpg", new Error("broken f")],
  ["h.jpg", read(reading("h", 12))],
];

interface Held {
  name: string;
  settle: () => void;
}

/**
 * Runs an import of `answers` whose reads finish one at a time, each the one `pick` chooses among
 * the reads running, and records what happened in order: reads started and finished, progress,
 * placing, and copies written.
 */
async function heldImport(answers: [string, Answer][], pick: (running: string[]) => number = () => 0) {
  const byName = new Map(answers);
  const running: Held[] = [];
  const events: string[] = [];
  const progress: { done: number; total: number; finished: number }[] = [];
  let finished = 0;
  let mostAtOnce = 0;
  let placing = 0;
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const readPhoto: Deps["readPhoto"] = (file: File) =>
    new Promise<ReadPhoto>((resolve, reject) => {
      const answer = byName.get(file.name);
      if (answer === undefined) throw new Error(`unexpected file ${file.name}`);
      events.push(`start ${file.name}`);
      running.push({
        name: file.name,
        settle: () => {
          events.push(`finish ${file.name}`);
          if (answer instanceof Error) reject(answer);
          else resolve(answer);
        },
      });
      mostAtOnce = Math.max(mostAtOnce, running.length);
    });
  const writeCopyRecorded: Deps["writeCopy"] = (pixels: Blob) => {
    events.push("write copy");
    return Promise.resolve(pixels);
  };
  const { folder } = await folderFailing(() => false);
  const deps: Deps = {
    contents,
    store: new TripStore(folder),
    readPhoto,
    writeCopy: writeCopyRecorded,
    now: 1_000,
    ...noNaming(),
    onProgress: (done, total) => {
      events.push(`progress ${String(done)} of ${String(total)}`);
      progress.push({ done, total, finished });
    },
    onPlacing: () => {
      placing += 1;
      events.push("placing");
    },
  };
  const files = answers.map(([name]) => new File([name], name, { type: name.endsWith(".txt") ? "text/plain" : "image/jpeg" }));
  const state = { ended: false };
  const outcome = runImport(files, deps).finally(() => (state.ended = true));
  await flush();
  const atOnceBeforeAnyFinished = running.length;
  while (!state.ended) {
    if (running.length > 0) {
      const [next] = running.splice(pick(running.map((r) => r.name)) % running.length, 1);
      finished += 1;
      next?.settle();
    }
    await flush();
  }
  return { outcome: await outcome, events, progress, mostAtOnce, atOnceBeforeAnyFinished, placing: () => placing, finished };
}

/** What an import gave, for comparing two imports of the same files. */
const gave = (o: Awaited<ReturnType<typeof runImport>>) => ({
  summary: o.summary,
  skipped: o.skipped,
  notImported: o.notImported.map((n) => ({ name: n.name, reason: n.reason })),
  contents: o.contents,
});

describe("runImport reading a few files at once", () => {
  it("reads three files at once, never more", async () => {
    const { mostAtOnce, atOnceBeforeAnyFinished } = await heldImport(mixed);

    expect(atOnceBeforeAnyFinished).toBe(3);
    expect(mostAtOnce).toBe(3);
  });

  it("gives the same trip and summary whatever order the reads finish in, as if read one by one", async () => {
    const inOrder = gave((await heldImport(mixed)).outcome);
    // Reads finishing one by one in the order chosen: the second copy of the same photo is the one kept.
    expect(inOrder.notImported).toEqual([
      { name: "e.jpg", reason: "unreadable" },
      { name: "d.tiff", reason: "unsupported" },
      { name: "f.jpg", reason: "unreadable" },
    ]);

    // The case tells orders apart: the same files chosen in another order keep the other copy.
    const swapped = mixed.map(([name, a]): [string, Answer] => [name, a]).reverse();
    expect(unstamped(gave((await heldImport(swapped)).outcome).contents)).not.toEqual(unstamped(inOrder.contents));

    await fc.assert(
      fc.asyncProperty(fc.array(fc.nat(), { minLength: mixed.length, maxLength: mixed.length }), async (choices) => {
        let i = 0;
        const run = await heldImport(mixed, () => choices[i++] ?? 0);
        expect(run.mostAtOnce).toBeLessThanOrEqual(3);
        expect({ ...gave(run.outcome), contents: unstamped(run.outcome.contents) }).toEqual({ ...inOrder, contents: unstamped(inOrder.contents) });
      }),
      { numRuns: 40 },
    );
  });

  it("counts files as they finish, every file counting, up to all of them", async () => {
    // The last file started finishes first, then the rest.
    const { progress } = await heldImport(mixed, (names) => names.length - 1);
    const total = mixed.length;

    expect(progress.length).toBeGreaterThan(0);
    for (const p of progress) {
      expect(p.total).toBe(total);
      // A file counts once it is done, not when it starts.
      expect(p.done, `"${String(p.done)} of ${String(total)}" after ${String(p.finished)} finished`).toBe(p.finished);
    }
    for (let i = 1; i < progress.length; i++) expect(progress[i]?.done).toBeGreaterThanOrEqual(progress[i - 1]?.done ?? 0);
    expect(progress.at(-1)).toMatchObject({ done: total, total });
  });

  it("says it is placing once, after the last file is read and before any copy is written", async () => {
    const { events, placing } = await heldImport(mixed, (names) => names.length - 1);

    expect(placing()).toBe(1);
    const at = events.indexOf("placing");
    const lastFinish = events.findLastIndex((e) => e.startsWith("finish "));
    const firstWrite = events.indexOf("write copy");
    expect(lastFinish).toBeGreaterThanOrEqual(0);
    expect(at, events.join(", ")).toBeGreaterThan(lastFinish);
    expect(firstWrite, events.join(", ")).toBeGreaterThan(at);
    // The count reaches every file before placing is said.
    expect(events.slice(0, at).filter((e) => e.startsWith("progress ")).at(-1)).toBe(`progress ${String(mixed.length)} of ${String(mixed.length)}`);
  });

  it("imports the other files when a read fails while others are still running, naming the one that failed", async () => {
    const answers: [string, Answer][] = [
      ["a.jpg", read(reading("a", 10))],
      ["e.jpg", new Error("broken e")],
      ["b.jpg", read(reading("b", 11))],
    ];
    // e.jpg fails first, while a.jpg and b.jpg are still being read.
    const order = ["e.jpg", "b.jpg", "a.jpg"];
    const run = heldImport(answers, (names) => Math.max(0, names.findIndex((n) => n === order.find((o) => names.includes(o)))));

    const { outcome, events } = await run;
    expect(events.filter((e) => !e.startsWith("progress ")).slice(0, 4), "all three were being read when e.jpg failed").toEqual(["start a.jpg", "start e.jpg", "start b.jpg", "finish e.jpg"]);
    expect(outcome.notImported).toEqual([expect.objectContaining({ name: "e.jpg", reason: "unreadable" })]);
    expect(outcome.contents.photos.map((p) => p.contentHash).sort()).toEqual(["a".repeat(64), "b".repeat(64)]);
  });
});

// spec/features/photo-import.md, "Placing photos" (the new-place bullets) and "Choosing photos":
// once the import is saved, the points-of-interest service is asked for named points of interest
// near the new places' points: "The new places are asked about together, in as few asks as can
// carry them ([map.md], "Asking for many places at once"), in time order" (up to 5 places to an
// ask, `PointsOfInterest.nearEach`). What the app learns is saved as a second change, so an import
// cut short while names are looked up is kept, its places unnamed. Offline, nothing is asked. "An
// ask that fails, is busy or does not answer leaves its places, and the new places after them,
// unnamed, and the summary says so beside what was named before it; nothing more is asked in that
// import." Only places the import made are named. "Naming places…" is said while names are looked
// up. Places it could not ask about are owed a lookup, `lookUp: true` ("Name places", "Looking up
// names"); places it asked about are not, whatever was found.
//
// ImportDeps gains, beside what it has:
//   pointsOfInterest: PointsOfInterest  // src/providers
//   isOnline: () => boolean
//   names: NameLanguage                 // which names to ask for: "local", the places' own (src/domain)
//   onNaming?: () => void               // said once, when names start being looked up
// ImportOutcome gains:
//   naming: { named: number; toName: number; toNamePhotos?: number; offline?: true; busy?: "busy" | "timeout"; error?: unknown; saveError?: unknown }
// where `named` counts the new places named from a point of interest, `toName` every new place
// left without a name (with candidates, with none, not asked about, or named but not saved) and
// `toNamePhotos` the photos at those places, `offline` says nothing was asked for being offline,
// `busy` that an ask was busy (a BusyError) or did not answer (a TimeoutError), which is a line
// of the summary and not an error, and `error` what another failure was ("After import": "every new place left without a
// name counts, whether it had candidates, none, or was not asked about, or its name was found but
// could not be saved; a place the import reused that still has no name is not counted here").

const spotA = { lat: 25.0333, lng: 121.5 };
const spotB = { lat: 25.0667, lng: 121.5 };
const spotC = { lat: 22.6167, lng: 120.3 };
const readingAt = (hash: string, hour: number, spot: { lat: number; lng: number }): PhotoReading => ({ ...reading(hash, hour), coords: { kind: "present", ...spot } });

const ximen: PoiCandidate = { name: "Ximen Station", tag: "railway=station", distanceMeters: 18, providerId: "osm:N1001" };
const fongDa: PoiCandidate = { name: "Fong Da Coffee", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };
const market: PoiCandidate = { name: "Night Market", tag: "amenity=marketplace", distanceMeters: 60, providerId: "osm:W1005" };

/** Files to import, each read as the reading given for it. */
function photoFiles(byName: Record<string, PhotoReading>) {
  const read: Deps["readPhoto"] = (file: File) => {
    const r = byName[file.name];
    if (!r) return Promise.reject(new Error(`unexpected file ${file.name}`));
    return Promise.resolve({ kind: "read" as const, reading: r, pixels: new Blob([file.name]) });
  };
  return { files: Object.keys(byName).map((name) => new File([name], name, { type: "image/jpeg" })), readPhoto: read };
}

const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

/**
 * Points of interest standing in for the service, answering by the point asked about: candidates,
 * or an error that fails the whole ask holding the point, as one Overpass query fails together.
 * `before` runs as each ask is made, before it answers. Each ask is recorded with all its points.
 */
function answeringByPoint(answers: { at: { lat: number; lng: number }; found: PoiCandidate[] | Error }[], before: () => Promise<void> | void = () => undefined) {
  const calls: { points: { lat: number; lng: number }[]; names: string }[] = [];
  const answer = (point: { lat: number; lng: number }) => answers.find((a) => near(a.at, point))?.found ?? [];
  const poi: PointsOfInterest = {
    async near(point, options) {
      calls.push({ points: [{ lat: point.lat, lng: point.lng }], names: options.names });
      await before();
      const found = answer(point);
      if (found instanceof Error) throw found;
      return found;
    },
    async nearEach(points, options) {
      calls.push({ points: points.map((p) => ({ lat: p.lat, lng: p.lng })), names: options.names });
      await before();
      const found = points.map(answer);
      const failure = found.find((f) => f instanceof Error);
      if (failure) throw failure;
      return found.filter((f): f is PoiCandidate[] => !(f instanceof Error));
    },
  };
  return { poi, calls };
}

async function seededStore(seed: TripContents = contents) {
  const { folder } = await folderFailing(() => false, seed);
  const store = new TripStore(folder);
  const savedContents = async () => {
    const loaded = await store.load(tripId);
    if (!loaded?.ok) throw new Error("no trip saved");
    return loaded.file.contents;
  };
  return { store, savedContents };
}

const placeAt = (c: TripContents, spot: { lat: number; lng: number }) => c.places.find((p) => near(p, spot));

describe("runImport naming the places it made", () => {
  const twoSpots = { "later.jpg": readingAt("b", 16, spotB), "earlier.jpg": readingAt("a", 10, spotA) };

  it("asks once about every new place together, in time order, with their points, asking for the places' own names, once the import is saved", async () => {
    const { store, savedContents } = await seededStore();
    const photosSavedAtAsk: number[] = [];
    const { poi, calls } = answeringByPoint([], async () => { photosSavedAtAsk.push((await savedContents()).photos.length); });
    const { files, readPhoto } = photoFiles(twoSpots);

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(calls).toEqual([{ points: [spotA, spotB], names: "local" }]);
    // "What the app learns is saved as a second change": the photos were saved before any ask.
    expect(photosSavedAtAsk).toEqual([2]);
  });

  // "Until the rule is tuned the app names no place on its own" (the user's decision, December 2026).
  it("names no place on its own: one clear candidate and several are both kept to choose from, and saved", async () => {
    const { store, savedContents } = await seededStore();
    const { poi } = answeringByPoint([{ at: spotA, found: [ximen, market] }, { at: spotB, found: [market, fongDa, ximen] }]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2 });
    const likely = placeAt(outcome.contents, spotA);
    expect(likely).toMatchObject({ source: "inferred", ...spotA, candidates: [ximen, market] });
    expect(likely?.name).toBeUndefined();
    expect(likely?.providerId).toBeUndefined();
    const several = placeAt(outcome.contents, spotB);
    expect(several?.name).toBeUndefined();
    expect(several?.candidates).toEqual([ximen, fongDa, market]);
    // Asked about, neither is owed a lookup.
    for (const p of outcome.contents.places) expect(p.lookUp).toBeUndefined();
    expect(await savedContents()).toEqual(outcome.contents);
  });

  it("leaves a place with no candidates unnamed and counts it to name, with its photos", async () => {
    const { store, savedContents } = await seededStore();
    const { poi } = answeringByPoint([]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2 });
    for (const p of (await savedContents()).places) {
      expect(p.name).toBeUndefined();
      expect(p.candidates ?? []).toEqual([]);
      // "A place answered with nothing found is no longer owed a lookup".
      expect(p.lookUp).toBeUndefined();
    }
  });

  it("counts the photos of every new place left to name, with candidates or none", async () => {
    const { store } = await seededStore();
    const { poi } = answeringByPoint([{ at: spotA, found: [ximen, fongDa] }]);
    const { files, readPhoto } = photoFiles({ "a1.jpg": readingAt("a", 10, spotA), "a2.jpg": { ...readingAt("e", 10, spotA), capturedAt: { year: 2026, month: 10, day: 1, hour: 10, minute: 5, second: 0 } }, "b.jpg": readingAt("b", 16, spotB) });

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.contents.places).toHaveLength(2);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 3 });
  });

  // "Choosing photos": "then "Naming places…" while names are looked up for the new places".
  it("says it is naming places once, after placing and before the first ask", async () => {
    const { store } = await seededStore();
    const events: string[] = [];
    const { poi } = answeringByPoint([], () => { events.push("ask"); });
    const { files, readPhoto } = photoFiles(twoSpots);

    await runImport(files, {
      contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local",
      onPlacing: () => events.push("placing"),
      onNaming: () => events.push("naming"),
    });

    expect(events).toEqual(["placing", "naming", "ask"]);
  });

  // "Offline, nothing is asked and the new places stay unnamed; the summary says so."
  it("asks nothing offline, leaves the new places unnamed and says it was offline", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }]);
    const { files, readPhoto } = photoFiles(twoSpots);
    let naming = 0;

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => false, names: "local", onNaming: () => (naming += 1) });

    expect(calls).toEqual([]);
    expect(naming).toBe(0);
    // Not asked about, the new places still count to name.
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, offline: true });
    expect((await savedContents()).places.map((p) => p.name)).toEqual([undefined, undefined]);
    expect((await savedContents()).photos).toHaveLength(2);
    // Not asked about, both are owed a lookup ("Name places", "Looking up names"), as saved.
    expect((await savedContents()).places.map((p) => p.lookUp)).toEqual([true, true]);
    expect(await savedContents()).toEqual(outcome.contents);
  });

  // "An ask that fails ... leaves its places, and the new places after them, unnamed".
  it("leaves every place of an ask that fails unnamed and owed a lookup, saying what it failed with", async () => {
    const { store, savedContents } = await seededStore();
    const down = Object.assign(new Error("Overpass answered 500"), { name: "Error" });
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }, { at: spotB, found: down }]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(calls).toHaveLength(1);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, error: down });
    const saved = await savedContents();
    expect(saved.photos).toHaveLength(2);
    expect(saved.places.map((p) => p.name)).toEqual([undefined, undefined]);
    // Spot A was in the ask that failed: its answer never came, so it is owed one too.
    expect(saved.places.map((p) => p.lookUp)).toEqual([true, true]);
    expect(saved).toEqual(outcome.contents);
  });

  // "Saving the names that fails": the import stays as first saved, its places unnamed, and the
  // outcome says the save failed, not the lookup.
  it("keeps the import as first saved, reporting a failed save of the names as a save error", async () => {
    let tripJsonWrites = 0;
    const { folder, inner } = await folderFailing((path) => path.endsWith("trip.json") && (tripJsonWrites += 1) === 2);
    const store = new TripStore(folder);
    const { poi } = answeringByPoint([{ at: spotA, found: [ximen] }, { at: spotB, found: [ximen, fongDa, market] }]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(tripJsonWrites).toBe(2);
    expect(outcome.naming.error).toBeUndefined();
    expect(String(outcome.naming.saveError)).toMatch(/disk full/);
    // Every new place is unnamed as saved, so every one counts to name.
    expect(outcome.naming).toMatchObject({ named: 0, toName: 2, toNamePhotos: 2 });
    expect(outcome.contents.places.map((p) => p.name)).toEqual([undefined, undefined]);
    const loaded = await new TripStore(inner).load(tripId);
    if (!loaded?.ok) throw new Error("no trip saved");
    expect(loaded.file.contents).toEqual(outcome.contents);
    expect(loaded.file.contents.photos).toHaveLength(2);
  });

  // "Looking up names": the places owed a lookup are those an import made and could not ask about,
  // "or whose names could not be saved"; "The mark is saved with the place", so a trip closed
  // after the failed save still owes them one when it opens again.
  it("leaves every new place owed a lookup when their names could not be saved, in the outcome and as saved", async () => {
    let tripJsonWrites = 0;
    const { folder, inner } = await folderFailing((path) => path.endsWith("trip.json") && (tripJsonWrites += 1) === 2);
    const store = new TripStore(folder);
    const { poi } = answeringByPoint([{ at: spotA, found: [ximen] }, { at: spotB, found: [ximen, fongDa, market] }]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(String(outcome.naming.saveError)).toMatch(/disk full/);
    expect(outcome.contents.places.map((p) => p.lookUp)).toEqual([true, true]);
    const loaded = await new TripStore(inner).load(tripId);
    if (!loaded?.ok) throw new Error("no trip saved");
    expect(loaded.file.contents.places.map((p) => [p.name, p.lookUp])).toEqual([[undefined, true], [undefined, true]]);
  });

  // map.md, "Map provider": a service that does not answer is given up on; "After import": "when
  // the service was busy or did not answer, a line, not an error".
  it("says a service that does not answer didn't answer, not as an error, its places owed a lookup", async () => {
    const { store, savedContents } = await seededStore();
    const slow = fakePointsOfInterest(30, 30);
    slow.answer([ximen], 60_000);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: slow, isOnline: () => true, names: "local" });

    expect(slow.calls).toHaveLength(1);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, busy: "timeout" });
    const saved = await savedContents();
    expect(saved.places.map((p) => p.name)).toEqual([undefined, undefined]);
    expect(saved.places.map((p) => p.lookUp)).toEqual([true, true]);
  });

  // photo-import.md, "Placing photos": "Each ask is given up on after about 8 seconds, as any ask of a
  // service is, since the summary waits for it; the places left are owed a lookup"
  it("gives up on its own lookup after the time for one ask, not the longer wait, its places owed a lookup", async () => {
    const { store, savedContents } = await seededStore();
    const slow = fakePointsOfInterest(30, 60_000);
    slow.answer([ximen], 1_000);
    const { files, readPhoto } = photoFiles(twoSpots);

    const started = Date.now();
    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: slow, isOnline: () => true, names: "local" });

    expect(Date.now() - started).toBeLessThan(900);
    expect(slow.calls[0]?.options).toEqual({ names: "local", waiting: true });
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, busy: "timeout" });
    const saved = await savedContents();
    expect(saved.places.map((p) => p.lookUp)).toEqual([true, true]);
  });

  // "A network lost while an ask is out counts as offline too, not as a busy or failed service."
  it("says a network lost while the ask was out as offline, not as a busy service, its places owed a lookup", async () => {
    const { store, savedContents } = await seededStore();
    let online = true;
    const busy = Object.assign(new Error("Overpass is busy"), { name: "BusyError" });
    const { poi } = answeringByPoint([{ at: spotA, found: busy }], () => { online = false; });
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => online, names: "local" });

    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, offline: true });
    const saved = await savedContents();
    expect(saved.places.map((p) => p.lookUp)).toEqual([true, true]);
  });

  it("says a busy service was busy, not as an error, its places owed a lookup", async () => {
    const { store, savedContents } = await seededStore();
    const busy = Object.assign(new Error("Overpass is busy"), { name: "BusyError" });
    const { poi } = answeringByPoint([{ at: spotA, found: busy }]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, busy: "busy" });
    expect((await savedContents()).places.map((p) => p.lookUp)).toEqual([true, true]);
  });

  // "an import cut short while names are looked up is kept, its places unnamed".
  it("has saved the import, its places unnamed, while it waits for a name", async () => {
    const { store, savedContents } = await seededStore();
    let asked!: () => void;
    const askedYet = new Promise<void>((resolve) => (asked = resolve));
    const never: PointsOfInterest = {
      near: () => new Promise<PoiCandidate[]>(() => undefined),
      nearEach: () => {
        asked();
        return new Promise<PoiCandidate[][]>(() => undefined);
      },
    };
    const { files, readPhoto } = photoFiles(twoSpots);

    const ended = runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: never, isOnline: () => true, names: "local" }).then(() => {
      throw new Error("the import ended without asking for a name");
    });
    await Promise.race([askedYet, ended]);

    const saved = await savedContents();
    expect(saved.photos).toHaveLength(2);
    expect(saved.places).toHaveLength(2);
    expect(saved.places.map((p) => p.name)).toEqual([undefined, undefined]);
  });

  // "Only places the import made are named. A place the import reuses is never renamed, so a name
  // the user gave is never overwritten."
  it("names no place the import reused, named by the user or still unnamed", async () => {
    const first = await seededStore();
    const quiet = answeringByPoint([]);
    const once = photoFiles({ "a.jpg": readingAt("a", 10, spotA), "b.jpg": readingAt("b", 16, spotB) });
    const imported = await runImport(once.files, { contents, store: first.store, readPhoto: once.readPhoto, writeCopy, now: 1_000, pointsOfInterest: quiet.poi, isOnline: () => true, names: "local" });
    const hotel = placeAt(imported.contents, spotA);
    if (!hotel) throw new Error("no place at spot A");
    // The user names the place at spot A; the one at spot B stays unnamed.
    const named: TripContents = { ...imported.contents, places: imported.contents.places.map((p) => (p.id === hotel.id ? { ...p, name: "Our hotel" } : p)) };
    const { store } = await seededStore(named);
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }, { at: spotB, found: [fongDa] }]);
    const again = photoFiles({ "a2.jpg": readingAt("c", 10, spotA), "b2.jpg": readingAt("d", 16, spotB) });

    const outcome = await runImport(again.files, { contents: named, store, readPhoto: again.readPhoto, writeCopy, now: 2_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.contents.places).toHaveLength(2);
    // The hotel's name was typed, so what is nearest to it is not known: its point is asked about
    // only to tell whether the visit is a place of its own ("Places a short walk apart").
    expect(calls).toEqual([{ points: [spotA], names: "local" }]);
    // The reused place at spot B is still unnamed, but the import did not make it, so the summary
    // does not count it ("After import"); its new photo counts on the to-do list.
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 0 });
    expect(placeAt(outcome.contents, spotA)?.name).toBe("Our hotel");
    expect(placeAt(outcome.contents, spotB)?.name).toBeUndefined();
  });

  // spec/features/photo-import.md, "Name places", "No name needed": "photos that come to it later,
  // from an import ..., stay off the list with it, and an import does not ask about it again."
  it("asks nothing about a place the user said needs no name, and leaves it so, when an import adds photos at it", async () => {
    const first = await seededStore();
    const once = photoFiles({ "a.jpg": readingAt("a", 10, spotA) });
    const imported = await runImport(once.files, { contents, store: first.store, readPhoto: once.readPhoto, writeCopy, now: 1_000, pointsOfInterest: answeringByPoint([]).poi, isOnline: () => true, names: "local" });
    const passing = placeAt(imported.contents, spotA);
    if (!passing) throw new Error("no place at spot A");
    const dismissed: TripContents = { ...imported.contents, places: imported.contents.places.map((p) => (p.id === passing.id ? { ...p, noNameNeeded: true as const } : p)) };
    const { store, savedContents } = await seededStore(dismissed);
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }]);
    const again = photoFiles({ "a2.jpg": readingAt("c", 15, spotA) });

    const outcome = await runImport(again.files, { contents: dismissed, store, readPhoto: again.readPhoto, writeCopy, now: 2_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(calls).toEqual([]);
    expect(outcome.contents.places).toHaveLength(1);
    expect(outcome.contents.photos).toHaveLength(2);
    expect(placeAt(outcome.contents, spotA)).toEqual(placeAt(dismissed, spotA));
    expect(placeAt(await savedContents(), spotA)?.noNameNeeded).toBe(true);
    expect(placeAt(await savedContents(), spotA)?.lookUp).toBeUndefined();
  });

  // spec/implementation-guidelines.md, "Properties": importing the same photos twice changes
  // nothing, and the result does not depend on the order photos were selected in.
  it("asks nothing when the same photos are imported again", async () => {
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }, { at: spotB, found: [fongDa, market] }]);
    const { files, readPhoto } = photoFiles(twoSpots);
    const deps = { store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" as const };
    const first = await runImport(files, { contents, ...deps });
    expect(calls).toHaveLength(1);

    const second = await runImport(files, { contents: first.contents, ...deps, now: 2_000 });

    expect(calls).toHaveLength(1);
    expect(second.naming).toEqual({ named: 0, toCheck: 0, toName: 0 });
    expect(second.contents).toEqual(first.contents);
  });

  it("asks about the same places in the same order, and gives them the same candidates, whatever order the photos were chosen in", async () => {
    const byName = { "a.jpg": readingAt("a", 10, spotA), "b.jpg": readingAt("b", 14, spotB), "c.jpg": readingAt("c", 18, spotC) };
    const answers = [{ at: spotA, found: [ximen] }, { at: spotB, found: [ximen, fongDa, market] }, { at: spotC, found: [] }];
    const once = async (names: string[]) => {
      const { store } = await seededStore();
      const { poi, calls } = answeringByPoint(answers);
      const chosen = photoFiles(Object.fromEntries(names.map((n) => [n, byName[n as keyof typeof byName]])));
      const outcome = await runImport(chosen.files, { contents, store, readPhoto: chosen.readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });
      return { asked: calls.map((c) => c.points), naming: outcome.naming, names: outcome.contents.places.map((p) => [p.lat, p.name ?? null, p.candidates?.length ?? 0]).sort() };
    };
    const expected = await once(Object.keys(byName));
    expect(expected.asked).toEqual([[spotA, spotB, spotC]]);
    // A and B have candidates and C none: all are left to name.
    expect(expected.naming).toEqual({ named: 0, toCheck: 0, toName: 3, toNamePhotos: 3 });

    await fc.assert(
      fc.asyncProperty(fc.shuffledSubarray(Object.keys(byName), { minLength: 3, maxLength: 3 }), async (order) => {
        expect(await once(order)).toEqual(expected);
      }),
      { numRuns: 12 },
    );
  });
});

// map.md, "Asking for many places at once": "asks Overpass about up to 5 places in one ask ...
// When one ask carries some places and another the rest, each ask's answer is applied as it
// comes." photo-import.md, "Placing photos": "in time order. An ask that fails, is busy or does
// not answer leaves its places, and the new places after them, unnamed ...; nothing more is asked
// in that import."
describe("runImport naming many new places", () => {
  /** `n` photos an hour apart, each at its own spot about a kilometre from the last: `n` new places. */
  const manySpots = (n: number) => Array.from({ length: n }, (_, i) => ({ lat: 24 + i / 100, lng: 121 + i / 100 }));
  function manyPhotos(spots: { lat: number; lng: number }[]) {
    const byName = Object.fromEntries(spots.map((spot, i) => {
      const r: PhotoReading = {
        contentHash: i.toString(16).padStart(64, "e"),
        capturedAt: { year: 2026, month: 10, day: 1 + Math.floor(i / 20), hour: i % 20, minute: 0, second: 0 },
        offset: { kind: "offset", minutes: 540 },
        coords: { kind: "present", ...spot },
        modifiedAt: 0,
      };
      // Named so the files are chosen out of time order.
      return [`${String((i * 7) % spots.length).padStart(2, "0")}-${String(i)}.jpg`, r];
    }));
    return photoFiles(byName);
  }
  const clear = (i: number): PoiCandidate => ({ name: `Spot ${String(i)} Teahouse`, tag: "amenity=cafe", distanceMeters: 8, providerId: `osm:N${String(7000 + i)}` });

  it.each([
    [6, [5, 1]],
    [10, [5, 5]],
    [23, [5, 5, 5, 5, 3]],
  ])("asks about up to 5 places to an ask, in time order, every new place once: %i places as %j", async (n, sizes) => {
    const spots = manySpots(n);
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint([]);
    const { files, readPhoto } = manyPhotos(spots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.contents.places).toHaveLength(n);
    expect(calls.map((c) => c.points.length)).toEqual(sizes);
    expect(calls.flatMap((c) => c.points)).toEqual(spots);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: n, toNamePhotos: n });
  });

  it("keeps what an earlier ask found when a later one is busy, asks nothing after it, and leaves the rest owed a lookup", async () => {
    const spots = manySpots(23);
    const { store, savedContents } = await seededStore();
    const busy = Object.assign(new Error("Overpass is busy"), { name: "BusyError" });
    // The first ask finds one clear candidate for its first four places and several for the fifth; the second finds
    // nothing; the third, holding the thirteenth place, is busy.
    const { poi, calls } = answeringByPoint([
      ...spots.slice(0, 4).map((at, i) => ({ at, found: [clear(i)] })),
      { at: spots[4] ?? spotA, found: [ximen, fongDa] },
      { at: spots[12] ?? spotA, found: busy },
    ]);
    const { files, readPhoto } = manyPhotos(spots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(calls.map((c) => c.points.length)).toEqual([5, 5, 5]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 23, toNamePhotos: 23, busy: "busy" });
    const saved = await savedContents();
    expect(saved).toEqual(outcome.contents);
    spots.forEach((spot, i) => {
      const p = placeAt(saved, spot);
      if (i < 4) expect(p?.candidates).toEqual([clear(i)]);
      expect(p?.name).toBeUndefined();
      if (i === 4) expect(p?.candidates).toEqual([ximen, fongDa]);
      // Asked about and answered: not owed. In the busy ask or after it: owed.
      expect([i, p?.lookUp]).toEqual([i, i < 10 ? undefined : true]);
    });
  });

  it("says a later ask that did not answer didn't answer, keeping the earlier ask's candidates", async () => {
    const spots = manySpots(12);
    const { store, savedContents } = await seededStore();
    const timeout = Object.assign(new Error("The lookup did not answer within 3 s"), { name: "TimeoutError" });
    const { poi } = answeringByPoint([{ at: spots[0] ?? spotA, found: [clear(0)] }, { at: spots[11] ?? spotA, found: timeout }]);
    const { files, readPhoto } = manyPhotos(spots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 12, toNamePhotos: 12, busy: "timeout" });
    const saved = await savedContents();
    expect(placeAt(saved, spots[0] ?? spotA)?.candidates).toEqual([clear(0)]);
    expect(saved.places.filter((p) => p.lookUp === true)).toHaveLength(2);
  });

  it("gives another failure of a later ask as the error, its places and those after owed a lookup", async () => {
    const spots = manySpots(25);
    const { store, savedContents } = await seededStore();
    const down = Object.assign(new Error("Overpass answered 500"), { name: "Error" });
    const { poi, calls } = answeringByPoint([{ at: spots[15] ?? spotA, found: down }]);
    const { files, readPhoto } = manyPhotos(spots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });

    // Asks of 5: the sixteenth place is in the fourth ask, and nothing is asked after it.
    expect(calls).toHaveLength(4);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 25, toNamePhotos: 25, error: down });
    const saved = await savedContents();
    spots.forEach((spot, i) => {
      expect([i, placeAt(saved, spot)?.lookUp]).toEqual([i, i < 15 ? undefined : true]);
    });
  });

  // "Offline, nothing is asked": every new place is owed a lookup.
  it("asks nothing offline, every new place owed a lookup", async () => {
    const spots = manySpots(12);
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint([]);
    const { files, readPhoto } = manyPhotos(spots);

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => false, names: "local" });

    expect(calls).toEqual([]);
    expect((await savedContents()).places.map((p) => p.lookUp)).toEqual(spots.map(() => true));
  });
});

// Looking up names automatically turned off in the trip menu (spec/features/timeline.md, "Card
// size", the row "Look up names automatically  On · Off"; spec/features/photo-import.md, "Placing
// photos", "Otherwise a new place"; "After import"; "Name places", "Looking up names", "When it
// looks"). While it is Off an import asks nothing about its new places: it says no "Naming
// places…", marks no place owed a lookup, and leaves them unnamed on "Name places", counted to name,
// with the summary's line "Place names weren't looked up: turned off in the trip menu.". Off is
// checked before the network, so an import offline with it Off says Off, not offline. It is read at
// each ask, so turning it Off while an import names places stops before the next ask: the places
// not yet asked about keep the owed mark they were given and are counted to name, with the Off line.
//
// NamingDeps (src/ui/run-import.ts) gains, from the plan:
//   lookUpAutomatically?: () => boolean   // the trip menu's setting, read before naming starts and
//                                         // before each ask; absent is On
// NamingOutcome gains:
//   off?: true                            // names were not looked up, or not all, as the setting is Off
describe("runImport with looking up names automatically turned off", () => {
  const twoSpots = { "later.jpg": readingAt("b", 16, spotB), "earlier.jpg": readingAt("a", 10, spotA) };
  /** `n` photos an hour apart, each at its own spot about a kilometre from the last: `n` new places. */
  const manySpots = (n: number) => Array.from({ length: n }, (_, i) => ({ lat: 24 + i / 100, lng: 121 + i / 100 }));
  const manyPhotos = (spots: { lat: number; lng: number }[]) =>
    photoFiles(Object.fromEntries(spots.map((spot, i): [string, PhotoReading] => [`${String(i).padStart(2, "0")}.jpg`, {
      contentHash: i.toString(16).padStart(64, "f"),
      capturedAt: { year: 2026, month: 10, day: 1, hour: i, minute: 0, second: 0 },
      offset: { kind: "offset", minutes: 540 },
      coords: { kind: "present", ...spot },
      modifiedAt: 0,
    }])));

  it("asks nothing, says no 'Naming places…', and leaves the new places unnamed, owed no lookup, counted to name with the Off line", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }]);
    const { files, readPhoto } = photoFiles(twoSpots);
    let naming = 0;

    const outcome = await runImport(files, {
      contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local",
      onNaming: () => (naming += 1),
      lookUpAutomatically: () => false,
    });

    expect(calls).toEqual([]);
    expect(naming).toBe(0);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, off: true });
    const saved = await savedContents();
    expect(saved).toEqual(outcome.contents);
    expect(saved.photos).toHaveLength(2);
    expect(saved.places.map((p) => p.name)).toEqual([undefined, undefined]);
    // Never owed, so no later lookup asks about them on its own: only "Look up again" does.
    expect(saved.places.map((p) => p.lookUp)).toEqual([undefined, undefined]);
    expect(saved.places.map((p) => p.candidates)).toEqual([undefined, undefined]);
  });

  // "the off check comes before the offline check".
  it("offline with it Off says Off, not offline, and marks no place owed", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint([]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => false, names: "local", lookUpAutomatically: () => false });

    expect(calls).toEqual([]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, off: true });
    expect(outcome.naming.offline).toBeUndefined();
    expect((await savedContents()).places.map((p) => p.lookUp)).toEqual([undefined, undefined]);
  });

  it("with it On asks as an import always has, and says nothing of Off", async () => {
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint([]);
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local", lookUpAutomatically: () => true });

    expect(calls).toEqual([{ points: [spotA, spotB], names: "local" }]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2 });
  });

  // Revision 1, "Changing while something runs": "an import's naming stops before its next chunk;
  // places not yet asked keep their owed mark ... and are not asked while Off; summary counts them as
  // to name, with the Off line".
  it("turned Off during its first ask, keeps that ask's answer, asks nothing more, and leaves the places not yet asked owed a lookup", async () => {
    const spots = manySpots(12);
    const { store, savedContents } = await seededStore();
    let on = true;
    const clear = (i: number): PoiCandidate => ({ name: `Spot ${String(i)} Teahouse`, tag: "amenity=cafe", distanceMeters: 8, providerId: `osm:N${String(7100 + i)}` });
    // The user turns it Off while the first ask of 5 is out.
    const { poi, calls } = answeringByPoint(spots.map((at, i) => ({ at, found: [clear(i)] })), () => { on = false; });
    const { files, readPhoto } = manyPhotos(spots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local", lookUpAutomatically: () => on });

    expect(calls.map((c) => c.points.length)).toEqual([5]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 12, toNamePhotos: 12, off: true });
    const saved = await savedContents();
    expect(saved).toEqual(outcome.contents);
    spots.forEach((spot, i) => {
      const p = placeAt(saved, spot);
      expect(p?.name).toBeUndefined();
      // Asked and answered: its candidates, owed nothing. Not asked: owed, no candidates.
      expect([i, p?.candidates ?? null, p?.lookUp ?? null]).toEqual(i < 5 ? [i, [clear(i)], null] : [i, null, true]);
    });
  });

  // The summary must not say the app will look again, nor that the device was offline, once the
  // user has turned it Off; a failure that is no busyness or lost network is still an error.
  it.each([
    ["busy", "BusyError", true, false],
    ["lost to the network", "TypeError", false, false],
    ["failed", "Error", true, true],
  ])("turned Off during an ask that comes back %s, says Off and nothing of looking again or being offline", async (_, name, onlineAfter, reported) => {
    const { store } = await seededStore();
    const failure = Object.assign(new Error("no answer"), { name });
    let on = true;
    let online = true;
    const { poi, calls } = answeringByPoint([{ at: spotA, found: failure }], () => {
      on = false;
      online = onlineAfter;
    });
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => online, names: "local", lookUpAutomatically: () => on });

    expect(calls).toHaveLength(1);
    expect(outcome.naming).toMatchObject({ toName: 2, off: true });
    expect(outcome.naming.busy).toBeUndefined();
    expect(outcome.naming.offline).toBeUndefined();
    expect(outcome.naming.error).toBe(reported ? failure : undefined);
    expect(namingLines(outcome.naming)).toEqual(["2 places to name · 2 photos", "Place names weren't looked up: turned off in the trip menu."]);
    expect(namingFailures(outcome.naming).map((f) => f.error)).toEqual(reported ? [failure] : []);
  });

  it("over any number of new places and either network state, with it Off nothing is asked, no place is owed, and every new place counts to name", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 12 }), fc.boolean(), async (n, online) => {
        const spots = manySpots(n);
        const { store, savedContents } = await seededStore();
        const { poi, calls } = answeringByPoint([]);
        const { files, readPhoto } = manyPhotos(spots);

        const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => online, names: "local", lookUpAutomatically: () => false });

        expect(calls).toEqual([]);
        expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: n, toNamePhotos: n, off: true });
        expect((await savedContents()).places.filter((p) => p.lookUp === true)).toEqual([]);
      }),
      { numRuns: 15 },
    );
  });
});

// photo-import.md, "Choosing photos": "A few photos are read at once"; the stored copies of new
// photos are written a few at once too, in the background, so a large import keeps the screen
// responding. "When something fails": reduced copies are written before trip.json, so a copy
// that fails leaves the trip as saved unchanged, and copies already written stay.

/** Five photos chosen in time order, each a new photo of the trip. */
const fiveByTime: Record<string, PhotoReading> = Object.fromEntries(["a", "b", "c", "d", "e"].map((h, i) => [`${h}.jpg`, reading(h, 10 + i)]));

/**
 * Runs an import of `fiveByTime` whose copies finish only when the test says, the oldest running
 * one first, or fail as `fails(photo hash letter)` says. Records how many ran at once.
 */
async function heldCopies(fails: (letter: string) => boolean = () => false) {
  const { files, readPhoto } = photoFiles(fiveByTime);
  const running: { letter: string; settle: () => void }[] = [];
  let mostAtOnce = 0;
  const writeCopyHeld: Deps["writeCopy"] = (pixels, photo) =>
    new Promise<Blob>((resolve, reject) => {
      const letter = photo.contentHash.slice(0, 1);
      running.push({
        letter,
        settle: () => {
          if (fails(letter)) reject(new Error(`disk full at ${letter} (test)`));
          else resolve(new Blob([`copy of ${letter}`]));
        },
      });
      mostAtOnce = Math.max(mostAtOnce, running.length);
    });
  const { folder, inner, tripJson } = await folderFailing(() => false);
  const before = await tripJson();
  const state = { ended: false };
  const result = runImport(files, { contents, store: new TripStore(folder), readPhoto, writeCopy: writeCopyHeld, now: 1_000, ...noNaming() });
  const ended = result.then(
    () => undefined,
    (error: unknown) => error,
  ).finally(() => (state.ended = true));
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 20; i++) await flush();
  const atOnceBeforeAnyFinished = running.length;
  while (!state.ended) {
    running.shift()?.settle();
    for (let i = 0; i < 5; i++) await flush();
  }
  // Copies started ahead of a failure finish too; let them.
  while (running.length > 0) running.shift()?.settle();
  for (let i = 0; i < 5; i++) await flush();
  return { error: await ended, mostAtOnce, atOnceBeforeAnyFinished, inner, before, tripJson };
}

const copyText = async (inner: Awaited<ReturnType<typeof folderFailing>>["inner"], path: string) => (await inner.read(path))?.text();

describe("runImport writing the copies of new photos", () => {
  it("writes the copies of new photos three at once, never more", async () => {
    const { error, mostAtOnce, atOnceBeforeAnyFinished, inner } = await heldCopies();

    expect(error).toBeUndefined();
    expect(atOnceBeforeAnyFinished).toBe(3);
    expect(mostAtOnce).toBe(3);
    expect(await inner.list(`${tripId}/photos`)).toHaveLength(5);
  });

  it("saves each new photo's own copy, whatever order the copies were written in", async () => {
    const { inner } = await heldCopies();
    const names = await inner.list(`${tripId}/photos`);
    const saved = await Promise.all(names.map((n) => copyText(inner, `${tripId}/photos/${n}`)));

    expect(saved.sort()).toEqual(["a", "b", "c", "d", "e"].map((l) => `copy of ${l}`));
    for (const n of names) {
      const letter = (await copyText(inner, `${tripId}/photos/${n}`))?.slice(-1) ?? "?";
      // A copy's name ends in its photo's content hash (spec/trip-format.md, "Layout").
      expect(n, `${n} holds the copy of ${letter}`).toContain(letter.repeat(12));
    }
  });

  // "When something fails": "Saving that fails stops the import and shows the error. Reduced
  // copies are written before trip.json, so the trip as saved is unchanged; copies already
  // written stay in photos/ unused."
  it("stops with the error and leaves trip.json as it was when a copy cannot be made, keeping the copies already saved", async () => {
    const { error, inner, before, tripJson } = await heldCopies((letter) => letter === "c");

    expect(String(error)).toMatch(/disk full at c \(test\)/);
    expect(await tripJson()).toBe(before);
    // The photos before it, in order, were saved; nothing of the failed one or after it.
    const saved = await Promise.all((await inner.list(`${tripId}/photos`)).map((n) => copyText(inner, `${tripId}/photos/${n}`)));
    expect(saved.sort()).toEqual(["copy of a", "copy of b"]);
  });

  it("leaves no failure unheard when copies made ahead fail after the import has stopped", async () => {
    const unheard: unknown[] = [];
    const listen = (reason: unknown) => unheard.push(reason);
    process.on("unhandledRejection", listen);
    try {
      const { error, tripJson, before } = await heldCopies((letter) => letter === "b" || letter === "c" || letter === "d");
      await new Promise<void>((resolve) => setTimeout(resolve, 20));

      expect(String(error)).toMatch(/disk full at b \(test\)/);
      expect(await tripJson()).toBe(before);
    } finally {
      process.off("unhandledRejection", listen);
    }
    expect(unheard).toEqual([]);
  });
});

// spec/platform.md and photo-import.md, "When something fails": when the background photo reader
// could not start, the import still completes on the page and its summary says so. What the
// reader reports is asked once the files are read, and passed on with the outcome.
describe("runImport passing on why the background photo reader did not start", () => {
  it("gives the reader's start error with the outcome, asked once every file was handed to the reader", async () => {
    const { store } = await seededStore();
    const { files, readPhoto } = photoFiles(readings);
    const failed = new Error("The background photo reader did not load (test)");
    let reads = 0;
    let readsWhenAsked = -1;
    const counting: Deps["readPhoto"] = (f) => {
      reads += 1;
      return readPhoto(f);
    };

    const outcome = await runImport(files, {
      contents, store, readPhoto: counting, writeCopy, now: 1_000, ...noNaming(),
      startError: () => {
        readsWhenAsked = reads;
        return failed;
      },
    });

    expect(outcome.startError).toBe(failed);
    expect(readsWhenAsked).toBe(files.length);
  });

  it("gives no start error when the reader started, or when there is none to ask", async () => {
    const { files, readPhoto } = photoFiles(readings);
    const started = await runImport(files, { contents, store: (await seededStore()).store, readPhoto, writeCopy, now: 1_000, ...noNaming(), startError: () => undefined });
    const none = await runImport(files, { contents, store: (await seededStore()).store, readPhoto, writeCopy, now: 1_000, ...noNaming() });

    expect(started.startError).toBeUndefined();
    expect(none.startError).toBeUndefined();
  });

  it("gives no start error for an import that read nothing, such as an empty folder's", async () => {
    const { readPhoto } = photoFiles(readings);
    const outcome = await runImport([], {
      contents, store: (await seededStore()).store, readPhoto, writeCopy, now: 1_000, ...noNaming(),
      startError: () => new Error("The background photo reader did not load (test)"),
    });

    expect(outcome.startError).toBeUndefined();
  });
});

// spec/features/photo-import.md, "Placing photos", "Places a short walk apart": "The answers come
// with the import's naming of its new places, in the same asks ..., with no other service: the point
// of each visit the rule above put at an existing place ..., and the existing place's point when its
// nearest point of interest is not already known." "A place this import made is asked about anyway,
// for its name. An existing place asked about only for this check takes nothing from the answer."
// "The split is applied with the names, in the import's second change." "Offline, while "Look up
// names automatically" is Off, or when an ask fails, is busy or does not answer, the distance rule
// holds ... a later import never undoes a join." "After import": "how many places it kept apart
// from a place a short walk away, on "Places to check" ("1 place to check")", not among the named.
//
// NamingOutcome (src/ui/run-import.ts) gains, from the plan:
//   toCheck: number   // the places this import kept apart, on "Places to check"
describe("runImport keeping apart places a short walk apart", () => {
  // Arashiyama's café, and its station 67 m north; a point 1 km south; Kibune's shrine and its grounds 56 m north.
  const cafe = { lat: 35 + 51 / 3600, lng: 135 + 40 / 60 + 39 / 3600 };
  const station = { lat: 35 + 53.17 / 3600, lng: cafe.lng };
  const shrine = { lat: 35 + 7 / 60 + 18 / 3600, lng: 135 + 45 / 60 + 47 / 3600 };
  const upper = { lat: shrine.lat + 1.81 / 3600, lng: shrine.lng };
  const arabica = (distanceMeters: number): PoiCandidate => ({ name: "% Arabica Kyoto Arashiyama", tag: "amenity=cafe", distanceMeters, providerId: "osm:N5001" });
  const ekimae = (distanceMeters: number): PoiCandidate => ({ name: "嵐山駅", tag: "railway=station", distanceMeters, providerId: "osm:N5002" });
  const kibune: PoiCandidate = { name: "Kibune Shrine", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W5003" };
  const cafeSide = [arabica(6), ekimae(61)];
  const stationSide = [ekimae(4), arabica(63)];
  const answers = [{ at: cafe, found: cafeSide }, { at: station, found: stationSide }, { at: shrine, found: [kibune] }, { at: upper, found: [kibune] }];

  /** A content hash named for the photo, in hex as a real one is. */
  const hashOf = (name: string) => Buffer.from(name, "latin1").toString("hex").padEnd(64, "0");
  const kyoto = (hash: string, day: number, hour: number, minute: number, spot: { lat: number; lng: number }): PhotoReading => ({
    contentHash: hashOf(hash),
    capturedAt: { year: 2026, month: 10, day, hour, minute, second: 0 },
    offset: { kind: "offset", minutes: 540 },
    coords: { kind: "present", ...spot },
    modifiedAt: 0,
  });
  const cafeReadings = { "c1.jpg": kyoto("c1", 5, 10, 20, cafe), "c2.jpg": kyoto("c2", 5, 10, 31, cafe) };
  const stationReading = { "s1.jpg": kyoto("s1", 5, 16, 57, station) };
  const arashiyama = () => photoFiles({ ...cafeReadings, ...stationReading });
  const online = (poi: PointsOfInterest) => ({ writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" as const });

  const placeWith = (c: TripContents, hash: string) => {
    const photo = c.photos.find((p) => p.contentHash === hashOf(hash));
    const log = c.logs.find((l) => l.id === photo?.logId);
    return c.places.find((p) => p.id === log?.placeId);
  };
  const asked = (calls: { points: { lat: number; lng: number }[] }[]) => calls.flatMap((c) => c.points);
  const sameSpots = (a: { lat: number; lng: number }[], b: { lat: number; lng: number }[]) => a.length === b.length && b.every((p) => a.some((q) => near(p, q)));

  /** A trip holding the café's two photos, imported with the service not asked, as offline. */
  async function cafeImportedOffline() {
    const first = await seededStore();
    const once = photoFiles(cafeReadings);
    const imported = await runImport(once.files, { contents, store: first.store, readPhoto: once.readPhoto, ...online(answeringByPoint([]).poi), isOnline: () => false });
    const cafePlace = placeWith(imported.contents, "c1");
    if (!cafePlace) throw new Error("no place for the café");
    return { trip: imported.contents, cafePlace };
  }

  it("asks the station visit's point in the same ask as the café's new place, and keeps the station apart, named from its point of interest", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi) });

    expect(calls).toEqual([{ points: [cafe, station], names: "local" }]);
    const saved = await savedContents();
    expect(saved).toEqual(outcome.contents);
    expect(saved.places).toHaveLength(2);
    const cafePlace = placeWith(saved, "c1");
    const stationPlace = placeWith(saved, "s1");
    expect(stationPlace).toMatchObject({ name: "嵐山駅", providerId: "osm:N5002", source: "inferred", apartFrom: cafePlace?.id });
    expect(stationPlace?.candidates).toBeUndefined();
    expect(stationPlace?.lookUp).toBeUndefined();
    // The café, a place the import made, was asked for its name: it keeps what was found, unnamed.
    expect(cafePlace?.name).toBeUndefined();
    expect(cafePlace?.candidates).toEqual(cafeSide);
    expect(cafePlace?.lookUp).toBeUndefined();
    // The place kept apart counts to check, not among the places named.
    expect(outcome.naming).toMatchObject({ named: 0, toName: 1, toNamePhotos: 2, toCheck: 1 });
  });

  // The preload at import carries every point the import will ask about, the visits' points too,
  // in time order, since the preload joins consecutive stops into runs (the plan's preload revision
  // 4, item 5: "Runs are formed over all stops in time order").
  it("preloads the station visit's point with the café's new place, in time order, before asking", async () => {
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint(answers);
    const preloaded: { lat: number; lng: number }[][] = [];
    const preload = (points: { lat: number; lng: number }[]) => {
      expect(calls, "preloaded before the first ask").toEqual([]);
      preloaded.push(points.map((p) => ({ lat: p.lat, lng: p.lng })));
      return Promise.resolve();
    };
    const { files, readPhoto } = arashiyama();

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local" });

    expect(preloaded).toEqual([[cafe, station]]);
    expect(calls).toEqual([{ points: [cafe, station], names: "local" }]);
  });

  // Revision 4, item 5: the preload's runs are consecutive stops in visit order, so a visit put at
  // an existing place goes between the new places by its time, not after them all.
  it("preloads new places and the visits to check together in one time order", async () => {
    const { store } = await seededStore();
    const { poi } = answeringByPoint(answers);
    const preloaded: { lat: number; lng: number }[][] = [];
    const preload = (points: { lat: number; lng: number }[]) => {
      preloaded.push(points.map((p) => ({ lat: p.lat, lng: p.lng })));
      return Promise.resolve();
    };
    // Breakfast a kilometre south at 08:00, the café, the station at 16:57, then dinner a kilometre north at 19:00.
    const breakfast = { lat: cafe.lat - 0.009, lng: cafe.lng };
    const dinner = { lat: station.lat + 0.009, lng: cafe.lng };
    const { files, readPhoto } = photoFiles({
      "breakfast.jpg": kyoto("b1", 5, 8, 0, breakfast),
      ...cafeReadings,
      ...stationReading,
      "dinner.jpg": kyoto("d1", 5, 19, 0, dinner),
    });

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local" });

    expect(preloaded).toEqual([[breakfast, cafe, station, dinner]]);
  });

  // Revision 4, item 1, and revision 5, item 2 (photo-import.md, "Places a short walk apart"): the
  // preload searches along the run's line and does not look up the areas a stop lies in, so grounds
  // whose edge is more than 100 m from both bursts are not found. Each burst then has its own café
  // as its one clear nearest point of interest, and the later burst is kept apart.
  it("keeps apart two bursts deep inside grounds the preload does not find, each with its own café, the first place offering its own café first", async () => {
    const { store, savedContents } = await seededStore();
    // Photon, asked only if the preload did not answer, finds the grounds at 0 m from both bursts, as a box holding them.
    const photon = fakePointsOfInterest();
    photon.answer([{ ...kibune, at: shrine, extent: [shrine.lng - 0.003, shrine.lat + 0.003, shrine.lng + 0.003, shrine.lat - 0.003] }]);
    // Overpass, asked along the two bursts' line within 100 m: the two cafés; the grounds' outline is farther.
    const lowerCafe = { lat: shrine.lat + 10 / 111_195, lng: shrine.lng };
    const upperCafe = { lat: upper.lat + 8 / 111_195, lng: upper.lng };
    const overpassAnswer = { version: 0.6, elements: [
      { type: "node", id: 5101, lat: lowerCafe.lat, lon: lowerCafe.lng, tags: { name: "兵衛Cafe", amenity: "cafe" } },
      { type: "node", id: 5102, lat: upperCafe.lat, lon: upperCafe.lng, tags: { name: "貴船茶屋", amenity: "cafe" } },
    ] };
    const sent: string[] = [];
    const send: typeof globalThis.fetch = (_input, init) => {
      sent.push(init?.body instanceof URLSearchParams ? init.body.toString() : typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(new Response(JSON.stringify(overpassAnswer), { status: 200, headers: { "content-type": "application/json" } }));
    };
    const pointsOfInterest = keptPointsOfInterest(photon, mapMemory(), tripId, { now: () => 1_000, preloader: overpassPreloader(send) });
    const { files, readPhoto } = photoFiles({ "k1.jpg": kyoto("k1", 6, 11, 0, shrine), "k2.jpg": kyoto("k2", 6, 11, 3, shrine), "k3.jpg": kyoto("k3", 6, 11, 20, upper) });

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(pointsOfInterest) });

    expect(sent, "one preload query").toHaveLength(1);
    expect(photon.calls, "Photon asked nothing").toEqual([]);
    const saved = await savedContents();
    expect(saved.places).toHaveLength(2);
    const lower = placeWith(saved, "k1");
    const kept = placeWith(saved, "k3");
    expect(kept).toMatchObject({ name: "貴船茶屋", providerId: "osm:N5102", source: "inferred", apartFrom: lower?.id });
    expect(lower?.name, "nothing named on its own").toBeUndefined();
    expect(lower?.candidates?.[0]).toMatchObject({ name: "兵衛Cafe", providerId: "osm:N5101" });
    expect(lower?.candidates?.[0]?.distanceMeters).toBeCloseTo(10, 0);
    expect(outcome.naming).toMatchObject({ named: 0, toCheck: 1 });
  });

  it("carries the visits' points in the asks of 5 with the new places, each point once", async () => {
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint(answers);
    // Four stops before Arashiyama, each about a kilometre from the last.
    const before = Array.from({ length: 4 }, (_, i) => ({ lat: 35.05 + i / 100, lng: 135.7 + i / 100 }));
    const { files, readPhoto } = photoFiles({
      ...Object.fromEntries(before.map((spot, i) => [`early-${String(i)}.jpg`, kyoto(`e${String(i)}`, 5, 7, i * 10, spot)])),
      ...cafeReadings,
      ...stationReading,
    });

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi) });

    expect(calls.map((c) => c.points.length)).toEqual([5, 1]);
    expect(sameSpots(asked(calls), [...before, cafe, station])).toBe(true);
    expect(outcome.naming.toCheck).toBe(1);
  });

  it("asks nothing offline, and the distance rule holds: one place, nothing to check", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi), isOnline: () => false });

    expect(calls).toEqual([]);
    expect((await savedContents()).places).toHaveLength(1);
    expect(placeWith(await savedContents(), "s1")?.id).toBe(placeWith(await savedContents(), "c1")?.id);
    expect(outcome.naming).toMatchObject({ offline: true, toCheck: 0 });
  });

  it("asks nothing while looking up names automatically is Off, and the distance rule holds", async () => {
    const { store, savedContents } = await seededStore();
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi), lookUpAutomatically: () => false });

    expect(calls).toEqual([]);
    expect((await savedContents()).places).toHaveLength(1);
    expect(outcome.naming).toMatchObject({ off: true, toCheck: 0 });
  });

  it.each([
    ["fails", Object.assign(new Error("Overpass answered 500"), { name: "Error" })],
    ["is busy", Object.assign(new Error("Overpass is busy"), { name: "BusyError" })],
  ])("keeps the distance rule when the ask %s: one place, nothing to check", async (_, failure) => {
    const { store, savedContents } = await seededStore();
    const { poi } = answeringByPoint([{ at: cafe, found: cafeSide }, { at: station, found: failure }]);
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi) });

    const saved = await savedContents();
    expect(saved.places).toHaveLength(1);
    expect(saved.places[0]?.apartFrom).toBeUndefined();
    expect(placeWith(saved, "s1")?.id).toBe(placeWith(saved, "c1")?.id);
    expect(outcome.naming.toCheck).toBe(0);
  });

  it("asks about an existing place still owed a lookup for the check, which takes nothing from the answer", async () => {
    const { trip, cafePlace } = await cafeImportedOffline();
    expect(cafePlace.lookUp).toBe(true);
    const { store, savedContents } = await seededStore(trip);
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = photoFiles(stationReading);

    const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi) });

    expect(calls).toHaveLength(1);
    expect(sameSpots(asked(calls), [cafe, station])).toBe(true);
    const saved = await savedContents();
    expect(placeWith(saved, "s1")).toMatchObject({ name: "嵐山駅", apartFrom: cafePlace.id });
    // "it is not named, gets no candidates and keeps what it owed".
    expect(saved.places.find((p) => p.id === cafePlace.id)).toEqual(cafePlace);
    expect(outcome.naming).toMatchObject({ named: 0, toName: 0, toCheck: 1 });
  });

  it("asks only the visit's point when the existing place's nearest is known from its provider identifier", async () => {
    const { trip: offline, cafePlace } = await cafeImportedOffline();
    const trip: TripContents = {
      ...offline,
      places: offline.places.map((p) => (p.id === cafePlace.id ? { id: p.id, tripId, lat: p.lat, lng: p.lng, source: p.source, name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" } : p)),
    };
    const { store, savedContents } = await seededStore(trip);
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = photoFiles(stationReading);

    await runImport(files, { contents: trip, store, readPhoto, ...online(poi) });

    expect(calls).toEqual([{ points: [station], names: "local" }]);
    expect(placeWith(await savedContents(), "s1")).toMatchObject({ name: "嵐山駅", apartFrom: cafePlace.id });
  });

  it("asks about an existing place the user named by typing, and leaves its name as it was", async () => {
    const { trip: offline, cafePlace } = await cafeImportedOffline();
    const typed = { id: cafePlace.id, tripId, lat: cafePlace.lat, lng: cafePlace.lng, source: "manual" as const, name: "Our café" };
    const trip: TripContents = { ...offline, places: offline.places.map((p) => (p.id === cafePlace.id ? typed : p)) };
    const { store, savedContents } = await seededStore(trip);
    const { poi, calls } = answeringByPoint(answers);
    const { files, readPhoto } = photoFiles(stationReading);

    await runImport(files, { contents: trip, store, readPhoto, ...online(poi) });

    expect(sameSpots(asked(calls), [cafe, station])).toBe(true);
    const saved = await savedContents();
    expect(placeWith(saved, "s1")).toMatchObject({ name: "嵐山駅", apartFrom: cafePlace.id });
    expect(saved.places.find((p) => p.id === cafePlace.id)).toEqual(typed);
  });

  // "Only the import that put a visit at an existing place can keep it apart ... a later import
  // never undoes a join."
  it("never keeps apart a visit an earlier import put at a place, nor asks about it again", async () => {
    const first = await seededStore();
    const once = arashiyama();
    const offline = await runImport(once.files, { contents, store: first.store, readPhoto: once.readPhoto, ...online(answeringByPoint([]).poi), isOnline: () => false });
    expect(offline.contents.places).toHaveLength(1);
    const { store, savedContents } = await seededStore(offline.contents);
    const { poi, calls } = answeringByPoint(answers);
    const later = photoFiles({ "k1.jpg": kyoto("k1", 6, 11, 0, shrine), "k3.jpg": kyoto("k3", 6, 11, 20, upper) });

    const outcome = await runImport(later.files, { contents: offline.contents, store, readPhoto: later.readPhoto, ...online(poi) });

    expect(sameSpots(asked(calls), [shrine, upper])).toBe(true);
    const saved = await savedContents();
    expect(placeWith(saved, "s1")?.id).toBe(placeWith(saved, "c1")?.id);
    // Kibune's shrine is the clear nearest of both bursts: they stay one place too.
    expect(placeWith(saved, "k3")?.id).toBe(placeWith(saved, "k1")?.id);
    expect(saved.places).toHaveLength(2);
    expect(outcome.naming.toCheck).toBe(0);
  });

  it("changes nothing and asks nothing when the same photos are imported again after a split", async () => {
    const first = await seededStore();
    const once = arashiyama();
    const split = await runImport(once.files, { contents, store: first.store, readPhoto: once.readPhoto, ...online(answeringByPoint(answers).poi) });
    expect(split.contents.places).toHaveLength(2);
    const { store, savedContents } = await seededStore(split.contents);
    const { poi, calls } = answeringByPoint(answers);
    const again = arashiyama();

    const outcome = await runImport(again.files, { contents: split.contents, store, readPhoto: again.readPhoto, ...online(poi) });

    expect(calls).toEqual([]);
    expect(unstamped(await savedContents())).toEqual(unstamped(split.contents));
    expect(outcome.naming.toCheck).toBe(0);
  });

  // "when an ask ... does not answer, the distance rule holds for the visits not yet decided".
  it("keeps the distance rule when the ask does not answer: one place, nothing to check", async () => {
    const { store, savedContents } = await seededStore();
    const slow = fakePointsOfInterest(30, 30);
    slow.answer((point) => (near(point, station) ? stationSide : cafeSide), 60_000);
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(slow) });

    expect(slow.calls).toHaveLength(1);
    const saved = await savedContents();
    expect(saved.places).toHaveLength(1);
    expect(saved.places[0]?.apartFrom).toBeUndefined();
    expect(placeWith(saved, "s1")?.id).toBe(placeWith(saved, "c1")?.id);
    expect(outcome.naming).toMatchObject({ busy: "timeout", toCheck: 0 });
  });

  // "Offline ... the distance rule holds"; "A network lost while an ask is out counts as offline too".
  it("keeps the distance rule when the network is lost while the ask is out: one place, nothing to check", async () => {
    const { store, savedContents } = await seededStore();
    let up = true;
    const lost = new TypeError("Failed to fetch");
    const { poi, calls } = answeringByPoint([{ at: cafe, found: lost }, { at: station, found: lost }], () => { up = false; });
    const { files, readPhoto } = arashiyama();

    const outcome = await runImport(files, { contents, store, readPhoto, ...online(poi), isOnline: () => up });

    expect(calls).toHaveLength(1);
    const saved = await savedContents();
    expect(saved.places).toHaveLength(1);
    expect(saved.places[0]?.apartFrom).toBeUndefined();
    expect(placeWith(saved, "s1")?.id).toBe(placeWith(saved, "c1")?.id);
    expect(outcome.naming).toMatchObject({ offline: true, toCheck: 0 });
  });

  // "The summary says this as it does for naming ("After import"), except that an import that made
  // no new place and asked only points to check says nothing of being offline, Off, busy or not
  // answered, since nothing is owed; a failure is still shown as the error it is."
  describe("an import that made no new place, only a point to check", () => {
    /** The café already in the trip, named from its point of interest, so only the station visit's point is asked. */
    async function cafeNamed() {
      const { trip: offline, cafePlace } = await cafeImportedOffline();
      const trip: TripContents = {
        ...offline,
        places: offline.places.map((p) => (p.id === cafePlace.id ? { id: p.id, tripId, lat: p.lat, lng: p.lng, source: p.source, name: "% Arabica Kyoto Arashiyama", providerId: "osm:N5001" } : p)),
      };
      const { store, savedContents } = await seededStore(trip);
      return { trip, store, savedContents };
    }

    const busy = Object.assign(new Error("Overpass is busy"), { name: "BusyError" });
    const saysNothing = (naming: Awaited<ReturnType<typeof runImport>>["naming"]) => {
      expect(naming).toMatchObject({ named: 0, toName: 0, toCheck: 0 });
      expect(naming.offline).toBeUndefined();
      expect(naming.off).toBeUndefined();
      expect(naming.busy).toBeUndefined();
      expect(naming.error).toBeUndefined();
      expect(namingLines(naming)).toEqual([]);
      expect(namingFailures(naming)).toEqual([]);
    };

    it("says nothing of a busy service, the station joined to the café", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      const { poi, calls } = answeringByPoint([{ at: station, found: busy }]);
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi) });

      expect(calls).toEqual([{ points: [station], names: "local" }]);
      expect((await savedContents()).places).toHaveLength(1);
      saysNothing(outcome.naming);
    });

    it("says nothing of a service that does not answer", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      const slow = fakePointsOfInterest(30, 30);
      slow.answer(stationSide, 60_000);
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(slow) });

      expect(slow.calls).toHaveLength(1);
      expect((await savedContents()).places).toHaveLength(1);
      saysNothing(outcome.naming);
    });

    it("says nothing of a network lost while the ask is out", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      let up = true;
      const { poi } = answeringByPoint([{ at: station, found: new TypeError("Failed to fetch") }], () => { up = false; });
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi), isOnline: () => up });

      expect((await savedContents()).places).toHaveLength(1);
      saysNothing(outcome.naming);
    });

    it("says nothing of being offline, asking nothing", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      const { poi, calls } = answeringByPoint(answers);
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi), isOnline: () => false });

      expect(calls).toEqual([]);
      expect((await savedContents()).places).toHaveLength(1);
      saysNothing(outcome.naming);
    });

    it("says nothing of looking up names automatically being Off, asking nothing", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      const { poi, calls } = answeringByPoint(answers);
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi), lookUpAutomatically: () => false });

      expect(calls).toEqual([]);
      expect((await savedContents()).places).toHaveLength(1);
      saysNothing(outcome.naming);
    });

    it("still shows an ask that fails as the error it is", async () => {
      const { trip, store, savedContents } = await cafeNamed();
      const down = Object.assign(new Error("Overpass answered 500"), { name: "Error" });
      const { poi } = answeringByPoint([{ at: station, found: down }]);
      const { files, readPhoto } = photoFiles(stationReading);

      const outcome = await runImport(files, { contents: trip, store, readPhoto, ...online(poi) });

      expect((await savedContents()).places).toHaveLength(1);
      expect(outcome.naming).toMatchObject({ toName: 0, toCheck: 0, error: down });
      expect(namingFailures(outcome.naming).map((f) => f.error)).toEqual([down]);
    });
  });
});

// The preload at import (the plan's "PR B addition: preload at import", revisions 1 and 2;
// spec/features/photo-import.md, "Placing photos", "Turned off by the user"; spec/features/map.md,
// "What is sent"): once "Naming places…" is said, and before the first ask, the import hands every
// point it will ask about to the points of interest's `preload`, once, so that Overpass can answer
// them together and the asks be answered on the device. The preload never fails the import: what
// it did not answer is asked as before. It is not called while "Look up names automatically" is
// Off, nor offline, and it is told to stop once the setting is turned Off.
//
// NamingDeps' pointsOfInterest may have, from the plan:
//   preload?(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal, goOn: () => boolean): Promise<void>
//     // called with { names, waiting: true } and goOn = () => looksUp(deps)
describe("runImport preloading the places it will ask about", () => {
  const twoSpots = { "later.jpg": readingAt("b", 16, spotB), "earlier.jpg": readingAt("a", 10, spotA) };
  type Point = { lat: number; lng: number };
  /** A preload that answers nothing, recording what it was given and what happened before it. */
  function recordingPreload(during: (goOn: () => boolean) => void = () => undefined) {
    const given: { points: Point[]; options: { names: string; waiting?: true } }[] = [];
    const preload = (points: Point[], options: { names: string; waiting?: true }, _signal: AbortSignal, goOn: () => boolean) => {
      given.push({ points: points.map((p) => ({ lat: p.lat, lng: p.lng })), options });
      during(goOn);
      return Promise.resolve();
    };
    return { preload, given };
  }

  it("preloads every new place's point once, after saying 'Naming places…' and before the first ask", async () => {
    const { store } = await seededStore();
    const events: string[] = [];
    const { poi } = answeringByPoint([], () => { events.push("ask"); });
    const { preload, given } = recordingPreload(() => { events.push("preload"); });
    const { files, readPhoto } = photoFiles(twoSpots);

    await runImport(files, {
      contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local",
      onPlacing: () => events.push("placing"),
      onNaming: () => events.push("naming"),
    });

    expect(events).toEqual(["placing", "naming", "preload", "ask"]);
    expect(given).toEqual([{ points: [spotA, spotB], options: { names: "local", waiting: true } }]);
  });

  it("preloads all of many new places in one call, in time order, and still asks 5 to an ask", async () => {
    const spots = Array.from({ length: 12 }, (_, i) => ({ lat: 24 + i / 100, lng: 121 + i / 100 }));
    const { store } = await seededStore();
    const { poi, calls } = answeringByPoint([]);
    const { preload, given } = recordingPreload();
    const { files, readPhoto } = photoFiles(Object.fromEntries(spots.map((spot, i): [string, PhotoReading] => [`${String(11 - i).padStart(2, "0")}.jpg`, {
      contentHash: i.toString(16).padStart(64, "d"),
      capturedAt: { year: 2026, month: 10, day: 1, hour: i, minute: 0, second: 0 },
      offset: { kind: "offset", minutes: 540 },
      coords: { kind: "present", ...spot },
      modifiedAt: 0,
    }])));

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local" });

    expect(given.map((g) => g.points)).toEqual([spots]);
    expect(calls.map((c) => c.points.length)).toEqual([5, 5, 2]);
  });

  it.each<[string, { isOnline: () => boolean; lookUpAutomatically?: () => boolean }]>([
    ["Off", { isOnline: () => true, lookUpAutomatically: () => false }],
    ["offline", { isOnline: () => false }],
    ["Off and offline", { isOnline: () => false, lookUpAutomatically: () => false }],
  ])("preloads nothing while %s", async (_, state) => {
    const { store } = await seededStore();
    const { poi } = answeringByPoint([]);
    const { preload, given } = recordingPreload();
    const { files, readPhoto } = photoFiles(twoSpots);

    await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, names: "local", ...state });

    expect(given).toEqual([]);
  });

  it("preloads nothing when the same photos are imported again, as nothing is asked", async () => {
    const { store } = await seededStore();
    const { poi } = answeringByPoint([]);
    const { files, readPhoto } = photoFiles(twoSpots);
    const first = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" });
    const { preload, given } = recordingPreload();

    await runImport(files, { contents: first.contents, store, readPhoto, writeCopy, now: 2_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local" });

    expect(given).toEqual([]);
  });

  it("comes to the same outcome with a preload that answers nothing as without one", async () => {
    const answers = [{ at: spotA, found: [ximen, market] }, { at: spotB, found: [fongDa] }];
    const without = await seededStore();
    const plain = answeringByPoint(answers);
    const a = photoFiles(twoSpots);
    const expected = await runImport(a.files, { contents, store: without.store, readPhoto: a.readPhoto, writeCopy, now: 1_000, pointsOfInterest: plain.poi, isOnline: () => true, names: "local" });

    const withIt = await seededStore();
    const preloaded = answeringByPoint(answers);
    const { preload, given } = recordingPreload();
    const b = photoFiles(twoSpots);
    const outcome = await runImport(b.files, { contents, store: withIt.store, readPhoto: b.readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...preloaded.poi, preload }, isOnline: () => true, names: "local" });

    expect(given).toHaveLength(1);
    expect(outcome.naming).toEqual(expected.naming);
    expect(preloaded.calls).toEqual(plain.calls);
    const byPlace = (c: TripContents) => [spotA, spotB].map((spot) => {
      const p = placeAt(c, spot);
      return [p?.name, p?.candidates, p?.lookUp];
    });
    expect(byPlace(await withIt.savedContents())).toEqual(byPlace(await without.savedContents()));
  });

  // Revision 1, item 4: turned Off during the preload, the outcome says Off as today.
  it("turned Off during the preload, tells the preload to stop, asks nothing, and says Off with the places owed a lookup", async () => {
    const { store, savedContents } = await seededStore();
    let on = true;
    const { poi, calls } = answeringByPoint([{ at: spotA, found: [ximen] }]);
    const goOnSaid: boolean[] = [];
    const { preload } = recordingPreload((goOn) => {
      goOnSaid.push(goOn());
      on = false;
      goOnSaid.push(goOn());
    });
    const { files, readPhoto } = photoFiles(twoSpots);

    const outcome = await runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local", lookUpAutomatically: () => on });

    expect(goOnSaid, "goOn follows the setting").toEqual([true, false]);
    expect(calls).toEqual([]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, off: true });
    const saved = await savedContents();
    expect(saved.places.map((p) => [p.candidates, p.lookUp])).toEqual([[undefined, true], [undefined, true]]);
  });
});
