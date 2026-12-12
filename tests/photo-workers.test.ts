import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, TripId } from "../src/domain";
import { photoWorkers, type ReadPhoto, type WorkerLike } from "../src/providers";

// spec/features/photo-import.md, "Choosing photos": photos are read, and their stored copies
// written, a few at once in the background, so the screen keeps responding during a large import.
// spec/platform.md: where the browser has no background worker the same work runs on the page,
// with the same result, and says nothing; a worker that exists but fails to start also falls back
// to the page, and the import's summary says so (startError). A real worker needs a browser, so
// these drive the pool through a stand-in worker that speaks the worker's messages: it receives
// `{ id, job }` and answers `{ kind: "ready" }` once, then `{ kind: "done", id, value }` or
// `{ kind: "failed", id, error }`. What runs inside a real worker is tested end to end.

type Job = { kind: "read"; file: File } | { kind: "copy"; pixels: Blob; photo: Photo };
interface Posted {
  id: unknown;
  job: Job;
}
type Listener = (event: unknown) => void;

/** A stand-in worker the test answers for: it holds every job posted to it until told. */
interface FakeWorker extends WorkerLike {
  posted: Posted[];
  /** Jobs posted and not yet answered. */
  running: Posted[];
  terminated: boolean;
  emit(type: "message" | "error" | "messageerror", event: unknown): void;
  done(job: Posted, value: unknown): void;
  fail(job: Posted, error: unknown): void;
}

/** How a stand-in worker starts: says it is ready, or fails to load (an error before ready). */
type Start = "ready" | { error: unknown };

function fakeWorker(start: Start): FakeWorker {
  const listeners = new Map<string, Listener[]>();
  const worker: FakeWorker = {
    posted: [],
    running: [],
    terminated: false,
    postMessage(message: unknown) {
      const m = message as Posted;
      worker.posted.push(m);
      worker.running.push(m);
    },
    addEventListener(type: "message" | "error" | "messageerror", listener: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    terminate() {
      worker.terminated = true;
    },
    emit(type, event) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    done(job, value) {
      worker.running = worker.running.filter((j) => j !== job);
      worker.emit("message", { data: { kind: "done", id: job.id, value } });
    },
    fail(job, error) {
      worker.running = worker.running.filter((j) => j !== job);
      worker.emit("message", { data: { kind: "failed", id: job.id, error } });
    },
  };
  // A real worker says it is ready, or fails to load, only after it is made and listened to.
  setTimeout(() => {
    if (start === "ready") worker.emit("message", { data: { kind: "ready" } });
    else worker.emit("error", start.error);
  }, 0);
  return worker;
}

/** A factory of stand-in workers that keeps every worker it made. */
function factory(start: Start = "ready") {
  const made: FakeWorker[] = [];
  return {
    made,
    makeWorker: () => {
      const w = fakeWorker(start);
      made.push(w);
      return w;
    },
    /** Every job running in a worker not terminated. */
    running: () => made.filter((w) => !w.terminated).flatMap((w) => w.running.map((job) => ({ worker: w, job }))),
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 5; i++) await flush();
};

const file = (name: string) => new File([name], name, { type: "image/jpeg" });
const readOf = (name: string): ReadPhoto => ({ kind: "read", reading: { contentHash: name.padEnd(64, "0"), coords: { kind: "absent" }, modifiedAt: 0 }, pixels: new Blob([`pixels of ${name}`]) });
const tripId = "trip-1" as TripId;
const photo: Photo = {
  id: "p1" as PhotoId,
  tripId,
  logId: "l1" as LogId,
  contentHash: "a".repeat(64),
  time: { instant: Date.UTC(2026, 9, 1, 1), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
};

/** The page's own functions, standing in for the main-thread readPhoto and writeCopy, counting their calls. */
function onThePage() {
  const calls: string[] = [];
  return {
    calls,
    here: {
      readPhoto: (f: File) => {
        calls.push(`read ${f.name}`);
        return Promise.resolve(readOf(f.name));
      },
      writeCopy: (pixels: Blob, p: Photo) => {
        calls.push(`copy ${p.id}`);
        return Promise.resolve(new Blob(["copy on the page"]));
      },
    },
  };
}

/** How a promise ended, without letting a rejection go unhandled. */
function outcome<T>(promise: Promise<T>) {
  const state: { ok?: T; error?: unknown; settled: boolean } = { settled: false };
  promise.then(
    (value) => Object.assign(state, { ok: value, settled: true }),
    (error: unknown) => Object.assign(state, { error, settled: true }),
  );
  return state;
}

const fileOf = (job: Posted) => (job.job.kind === "read" ? job.job.file.name : `copy ${job.job.photo.id}`);

describe("photoWorkers sharing photo work among background workers", () => {
  it("makes no worker until there is a photo to work on", async () => {
    const workers = factory();
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
    await settle();
    expect(workers.made).toHaveLength(0);

    void pool.readPhoto(file("a.jpg"));
    await settle();
    expect(workers.made.length).toBeGreaterThan(0);
  });

  it("works on three photos at once, one per worker, and starts the next as one finishes", async () => {
    const workers = factory();
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
    const names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
    const reads = names.map((n) => outcome(pool.readPhoto(file(n))));
    const copy = outcome(pool.writeCopy(new Blob(["px"]), photo));
    await settle();

    expect(workers.made.length).toBeLessThanOrEqual(3);
    expect(workers.running()).toHaveLength(3);
    for (const w of workers.made) expect(w.running.length).toBeLessThanOrEqual(1);

    let mostAtOnce = 0;
    while (workers.running().length > 0) {
      mostAtOnce = Math.max(mostAtOnce, workers.running().length);
      const [first] = workers.running();
      if (!first) break;
      first.worker.done(first.job, first.job.job.kind === "read" ? readOf(first.job.job.file.name) : new Blob(["copy"]));
      await settle();
      for (const w of workers.made) expect(w.running.length).toBeLessThanOrEqual(1);
    }

    expect(mostAtOnce).toBe(3);
    expect(workers.made.length).toBeLessThanOrEqual(3);
    expect(reads.map((r) => r.ok)).toEqual(names.map(readOf));
    expect(copy.ok).toBeInstanceOf(Blob);
  });

  it("takes the number of workers it is given", async () => {
    const workers = factory();
    const pool = photoWorkers({ size: 2, makeWorker: workers.makeWorker, here: onThePage().here });
    for (const n of ["a.jpg", "b.jpg", "c.jpg"]) void pool.readPhoto(file(n));
    await settle();

    expect(workers.made.length).toBeLessThanOrEqual(2);
    expect(workers.running()).toHaveLength(2);
  });

  it("gives each caller its own result, whatever order the workers finish in", async () => {
    const names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg", "f.jpg"];
    await fc.assert(
      fc.asyncProperty(fc.array(fc.nat(), { minLength: names.length + 1, maxLength: names.length + 1 }), async (picks) => {
        const workers = factory();
        const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
        const reads = names.map((n) => outcome(pool.readPhoto(file(n))));
        const copy = outcome(pool.writeCopy(new Blob(["px"]), photo));
        await settle();
        let i = 0;
        while (workers.running().length > 0) {
          const running = workers.running();
          const chosen = running[(picks[i++] ?? 0) % running.length];
          if (!chosen) break;
          chosen.worker.done(chosen.job, chosen.job.job.kind === "read" ? readOf(fileOf(chosen.job)) : `copy of ${chosen.job.job.photo.id}`);
          await settle();
        }
        expect(reads.map((r) => r.ok)).toEqual(names.map(readOf));
        expect(copy.ok).toBe("copy of p1");
      }),
      { numRuns: 30 },
    );
  });

  // photo-import.md, "When something fails": a photo that cannot be read does not stop the
  // import; its error is shown as itself.
  it("rejects only the call whose photo failed, with the worker's own error", async () => {
    const workers = factory();
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
    const names = ["a.jpg", "damaged.jpg", "c.jpg"];
    const reads = names.map((n) => outcome(pool.readPhoto(file(n))));
    await settle();
    const broken = new DOMException("The source image could not be decoded.", "InvalidStateError");

    for (const { worker, job } of workers.running()) {
      if (fileOf(job) === "damaged.jpg") worker.fail(job, broken);
      else worker.done(job, readOf(fileOf(job)));
    }
    await settle();

    expect(reads[0]?.ok).toEqual(readOf("a.jpg"));
    expect(reads[1]?.error).toBe(broken);
    expect(reads[2]?.ok).toEqual(readOf("c.jpg"));
  });

  it("keeps working after a photo failed in a worker", async () => {
    const workers = factory();
    const pool = photoWorkers({ size: 1, makeWorker: workers.makeWorker, here: onThePage().here });
    const first = outcome(pool.readPhoto(file("damaged.jpg")));
    const second = outcome(pool.readPhoto(file("b.jpg")));
    await settle();
    const [failing] = workers.running();
    failing?.worker.fail(failing.job, new Error("broken (test)"));
    await settle();
    const [next] = workers.running();
    next?.worker.done(next.job, readOf("b.jpg"));
    await settle();

    expect(String(first.error)).toMatch(/broken \(test\)/);
    expect(second.ok).toEqual(readOf("b.jpg"));
  });

  it("rejects the running photo when its worker crashes, and finishes the next ones on a new worker", async () => {
    const workers = factory();
    const pool = photoWorkers({ size: 1, makeWorker: workers.makeWorker, here: onThePage().here });
    const first = outcome(pool.readPhoto(file("a.jpg")));
    const second = outcome(pool.readPhoto(file("b.jpg")));
    await settle();
    const [crashed] = workers.made;
    expect(crashed?.running.map(fileOf)).toEqual(["a.jpg"]);

    const error = new Error("worker crashed (test)");
    crashed?.emit("error", { message: error.message, error });
    await settle();

    expect(first.settled).toBe(true);
    expect(String(first.error)).toMatch(/worker crashed \(test\)/);
    expect(crashed?.terminated).toBe(true);
    const replacement = workers.made.find((w) => w !== crashed && !w.terminated);
    expect(replacement?.running.map(fileOf)).toEqual(["b.jpg"]);
    const [job] = replacement?.running ?? [];
    if (job) replacement?.done(job, readOf("b.jpg"));
    await settle();
    expect(second.ok).toEqual(readOf("b.jpg"));
  });

  it("rejects the running photo when its worker's reply cannot be read, and finishes the next ones on a new worker", async () => {
    const workers = factory();
    const pool = photoWorkers({ size: 1, makeWorker: workers.makeWorker, here: onThePage().here });
    const first = outcome(pool.readPhoto(file("a.jpg")));
    const second = outcome(pool.writeCopy(new Blob(["px"]), photo));
    await settle();
    const [garbled] = workers.made;

    garbled?.emit("messageerror", { data: undefined });
    await settle();

    expect(first.settled).toBe(true);
    expect(first.ok).toBeUndefined();
    expect(first.error).toBeDefined();
    expect(garbled?.terminated).toBe(true);
    const replacement = workers.made.find((w) => w !== garbled && !w.terminated);
    const [job] = replacement?.running ?? [];
    expect(job && fileOf(job)).toBe("copy p1");
    if (job) replacement?.done(job, "copy of p1");
    await settle();
    expect(second.ok).toBe("copy of p1");
  });

  it("says nothing about starting when the workers started", async () => {
    const workers = factory();
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
    const read = outcome(pool.readPhoto(file("a.jpg")));
    await settle();
    const [running] = workers.running();
    running?.worker.done(running.job, readOf("a.jpg"));
    await settle();

    expect(read.ok).toEqual(readOf("a.jpg"));
    expect(pool.startError()).toBeUndefined();
  });
});

// spec/platform.md: where a background worker cannot run, the work runs on the page as before,
// with the same result.
describe("photoWorkers falling back to the page", () => {
  it("works on the page, saying nothing, when the browser has no background worker", async () => {
    const page = onThePage();
    const pool = photoWorkers({ makeWorker: null, here: page.here });

    expect(await pool.readPhoto(file("a.jpg"))).toEqual(readOf("a.jpg"));
    expect(await (await pool.writeCopy(new Blob(["px"]), photo)).text()).toBe("copy on the page");
    expect(page.calls).toEqual(["read a.jpg", "copy p1"]);
    expect(pool.startError()).toBeUndefined();
  });

  it("works on the page, saying nothing, by default where there is no Worker", async () => {
    // Node, which runs these tests, has no global Worker, as a browser without one would not.
    expect(typeof (globalThis as { Worker?: unknown }).Worker).toBe("undefined");
    const page = onThePage();
    const pool = photoWorkers({ here: page.here });

    expect(await pool.readPhoto(file("a.jpg"))).toEqual(readOf("a.jpg"));
    expect(page.calls).toEqual(["read a.jpg"]);
    expect(pool.startError()).toBeUndefined();
  });

  it("works on the page, and says why, when a worker cannot be made", async () => {
    const page = onThePage();
    const refused = new DOMException("Workers are not allowed here (test)", "SecurityError");
    const pool = photoWorkers({
      makeWorker: () => {
        throw refused;
      },
      here: page.here,
    });

    expect(await pool.readPhoto(file("a.jpg"))).toEqual(readOf("a.jpg"));
    expect(await (await pool.writeCopy(new Blob(["px"]), photo)).text()).toBe("copy on the page");
    expect(page.calls).toEqual(["read a.jpg", "copy p1"]);
    expect(pool.startError()).toBe(refused);
  });

  it("works on the page, photos already waiting and later ones alike, when the worker fails to load", async () => {
    // A worker whose script cannot be fetched fires an error event, with no error object, before it is ready.
    const workers = factory({ error: { type: "error" } });
    const page = onThePage();
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: page.here });

    const waiting = await Promise.all(["a.jpg", "b.jpg", "c.jpg", "d.jpg"].map((n) => pool.readPhoto(file(n))));
    expect(waiting).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"].map(readOf));
    expect(await pool.readPhoto(file("e.jpg"))).toEqual(readOf("e.jpg"));
    expect(await (await pool.writeCopy(new Blob(["px"]), photo)).text()).toBe("copy on the page");

    expect([...page.calls].sort()).toEqual(["copy p1", "read a.jpg", "read b.jpg", "read c.jpg", "read d.jpg", "read e.jpg"]);
  });

  it("says the background photo reader did not load when a worker fails to load without an error", async () => {
    const workers = factory({ error: { type: "error" } });
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });
    expect(pool.startError()).toBeUndefined();

    await pool.readPhoto(file("a.jpg"));

    const error = pool.startError();
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/background photo reader did not load/i);
  });

  it("gives the worker's own error when a worker fails to load with one", async () => {
    const thrown = new SyntaxError("Unexpected token '<' (test)");
    const workers = factory({ error: { type: "error", message: thrown.message, error: thrown } });
    const pool = photoWorkers({ makeWorker: workers.makeWorker, here: onThePage().here });

    await pool.readPhoto(file("a.jpg"));

    expect(pool.startError()).toBe(thrown);
  });
});
