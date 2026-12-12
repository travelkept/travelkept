import type { Photo } from "../domain";
import { writeCopy as writeCopyHere } from "./photo-copy";
import { readPhoto as readPhotoHere, type ReadPhoto } from "./photo-reader";
import type { PhotoJob, WorkerReply } from "./photo-worker";

/** The part of a browser `Worker` the pool uses, so tests can stand in for one. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message" | "error" | "messageerror", listener: (event: unknown) => void): void;
  terminate(): void;
}

export interface PhotoWorkersOptions {
  /** How many workers at most; each does one photo at a time. */
  size?: number;
  /** Makes a worker; null where the browser has none (src/platform says). Defaults to the app's photo worker. */
  makeWorker?: (() => WorkerLike) | null;
  /** The work done on the page, where a worker cannot be used. */
  here?: { readPhoto: (file: File) => Promise<ReadPhoto>; writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob> };
}

const appWorker = (): WorkerLike => new Worker(new URL("./photo-worker.ts", import.meta.url), { type: "module" });

interface Slot {
  worker: WorkerLike;
  ready: boolean;
  gone: boolean;
  running: (Waiting & { id: number }) | undefined;
}
interface Waiting {
  job: PhotoJob;
  resolve: (value: never) => void;
  reject: (error: unknown) => void;
}

/** Gives back the stack that cloning dropped from an error, so its report reads as it would on the page. */
function withStack(error: unknown, stack: string | undefined): unknown {
  if (stack !== undefined && error instanceof Error && !error.stack) {
    try {
      error.stack = stack;
    } catch {
      // A stack that cannot be set is only left out.
    }
  }
  return error;
}

/**
 * Reads photos and writes their stored copies in background workers, a few at once, so the page
 * keeps responding during a large import (spec/platform.md, "Work in the background"). Workers are
 * made when the first photo is waiting. Where there is no worker support the work runs on the page,
 * saying nothing. When a worker exists but cannot be made or fails to load, the work runs on the
 * page too and `startError` says why, for the import's summary.
 */
export function photoWorkers(options: PhotoWorkersOptions = {}) {
  const size = options.size ?? 3;
  const makeWorker = options.makeWorker === undefined ? appWorker : options.makeWorker;
  const here = options.here ?? { readPhoto: readPhotoHere, writeCopy: writeCopyHere };
  const slots: Slot[] = [];
  const queue: Waiting[] = [];
  let onThePage = makeWorker === null;
  let failure: unknown;
  let ids = 0;

  const runHere = (w: Waiting) => {
    const work = w.job.kind === "read" ? here.readPhoto(w.job.file) : here.writeCopy(w.job.pixels, w.job.photo);
    work.then(w.resolve as (value: unknown) => void, w.reject);
  };

  // A worker that fails to load is not tried again: every photo, waiting or later, runs on the page.
  const giveUp = (reason: unknown) => {
    onThePage = true;
    failure ??= reason;
    for (const slot of slots.filter((s) => !s.running)) retire(slot);
  };

  const retire = (slot: Slot) => {
    if (slot.gone) return;
    slot.gone = true;
    slot.worker.terminate();
    slots.splice(slots.indexOf(slot), 1);
  };

  const pump = () => {
    if (onThePage) {
      for (const w of queue.splice(0)) runHere(w);
      return;
    }
    for (const slot of slots) {
      const next = slot.ready && !slot.running ? queue.shift() : undefined;
      if (!next) continue;
      const id = ids++;
      slot.running = { ...next, id };
      slot.worker.postMessage({ id, job: next.job });
    }
    // One worker for each photo waiting, up to the size, made as they are needed.
    while (slots.length < size && queue.length > slots.filter((s) => !s.running).length) {
      const slot = start();
      if (!slot) {
        pump();
        return;
      }
      slots.push(slot);
    }
  };

  const start = (): Slot | undefined => {
    let worker: WorkerLike;
    try {
      worker = (makeWorker ?? appWorker)();
    } catch (error) {
      giveUp(error);
      return undefined;
    }
    const slot: Slot = { worker, ready: false, gone: false, running: undefined };
    // A crashed worker's job fails with the worker's error and the next job gets a new worker.
    // NOTE: a worker the browser terminates silently (for memory, say) fires no event, so its job
    // would not settle; that is not handled. Nor is a worker file whose fetch stalls: photos wait
    // until the browser gives up on it and says so, then run on the page.
    const crash = (error: unknown) => {
      const job = slot.running;
      retire(slot);
      job?.reject(error);
      pump();
    };
    worker.addEventListener("message", (event) => {
      const reply = (event as { data: WorkerReply }).data;
      if (slot.gone) return;
      if (reply.kind === "ready") {
        slot.ready = true;
        pump();
        return;
      }
      const job = slot.running;
      if (job?.id !== reply.id) return;
      slot.running = undefined;
      if (reply.kind === "done") (job.resolve as (value: unknown) => void)(reply.value);
      else job.reject(withStack(reply.error, reply.stack));
      pump();
    });
    worker.addEventListener("error", (event) => {
      if (slot.gone) return;
      // The page would otherwise report the worker's error as its own, uncaught.
      (event as { preventDefault?: () => void }).preventDefault?.();
      const { error, message } = event as { error?: unknown; message?: string };
      if (slot.ready) {
        crash(error ?? new Error(message ?? "The background photo reader failed"));
      } else {
        // A script that cannot be fetched fires an error event with no error in it.
        giveUp(error ?? new Error("The background photo reader did not load"));
        retire(slot);
        pump();
      }
    });
    worker.addEventListener("messageerror", () => {
      if (slot.gone) return;
      crash(new Error("A reply from the background photo reader could not be read"));
    });
    return slot;
  };

  const run = <T>(job: PhotoJob) =>
    new Promise<T>((resolve, reject) => {
      queue.push({ job, resolve, reject });
      pump();
    });

  return {
    readPhoto: (file: File) => run<ReadPhoto>({ kind: "read", file }),
    writeCopy: (pixels: Blob, photo: Photo) => run<Blob>({ kind: "copy", pixels, photo }),
    /** Why background workers could not start, when they could not; undefined if they did or are not supported. */
    startError: (): unknown => failure,
  };
}
