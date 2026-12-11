import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LogId, PhotoId, PhotoReading, PlaceId, TripContents, TripId } from "../src/domain";
import { TripStore } from "../src/storage";
import { fakeFolder } from "../src/storage/trip-store";
import { runImport } from "../src/ui";

// spec/features/photo-import.md, "When something fails": saving that fails stops the import and
// shows the error; copies are written before trip.json, so the trip as saved is unchanged. A
// failed write cannot be caused from a browser, so this runs the import routine over the
// in-memory folder; everything else about importing is tested end to end.

// `onPlacing` is said once every file is read, before the photos are placed and saved
// (spec/features/photo-import.md, "Choosing photos"); spelled out here until ImportDeps has it.
type Deps = Parameters<typeof runImport>[1] & { onPlacing?: () => void };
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
    expect(gave((await heldImport(swapped)).outcome).contents).not.toEqual(inOrder.contents);

    await fc.assert(
      fc.asyncProperty(fc.array(fc.nat(), { minLength: mixed.length, maxLength: mixed.length }), async (choices) => {
        let i = 0;
        const run = await heldImport(mixed, () => choices[i++] ?? 0);
        expect(run.mostAtOnce).toBeLessThanOrEqual(3);
        expect(gave(run.outcome)).toEqual(inOrder);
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
