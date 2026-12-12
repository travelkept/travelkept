/**
 * The photo worker: reads photos and writes their stored copies away from the page, so a large
 * import keeps the screen responding (spec/platform.md, "Work in the background"). It is the entry
 * of a background worker, started by `photoWorkers` and reached only through `new URL`.
 */
import type { Photo } from "../domain";
import { writeCopy } from "./photo-copy";
import { readPhoto } from "./photo-reader";

/** What the page asks of a worker. */
export type PhotoJob = { kind: "read"; file: File } | { kind: "copy"; pixels: Blob; photo: Photo };
/**
 * What a worker answers: "ready" once, so a worker that failed to load is told apart from a slow
 * one, then one "done" or "failed" for each job, by its id.
 */
export type WorkerReply = { kind: "ready" } | { kind: "done"; id: number; value: unknown } | { kind: "failed"; id: number; error: unknown; stack?: string };

interface Scope {
  postMessage(message: WorkerReply): void;
  addEventListener(type: "message", listener: (event: MessageEvent<{ id: number; job: PhotoJob }>) => void): void;
}
const scope = self as unknown as Scope;

scope.addEventListener("message", (event) => {
  const { id, job } = event.data;
  const work = job.kind === "read" ? readPhoto(job.file) : writeCopy(job.pixels, job.photo);
  work.then(
    (value) => {
      scope.postMessage({ kind: "done", id, value });
    },
    (error: unknown) => {
      // The error goes back as itself, so its name and message reach the summary; one the browser
      // cannot clone is sent as its text. Cloning drops the stack of a DOMException, which the
      // error's report shows, so it goes beside it.
      try {
        scope.postMessage({ kind: "failed", id, error, ...(error instanceof Error && { stack: error.stack }) });
      } catch {
        scope.postMessage({ kind: "failed", id, error: new Error(String(error)) });
      }
    },
  );
});
scope.postMessage({ kind: "ready" });
