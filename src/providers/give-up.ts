/**
 * Giving up on a service that does not answer (spec/features/map.md, "Map provider"): after about
 * 8 seconds the ask fails, as any failure does, so a hung connection never looks like an answer
 * still to come. Shared by every provider that asks a service, and their fakes.
 */

/** How long a service is waited for. */
export const SERVICE_TIMEOUT_MS = 8000;

/**
 * Runs `work` with a signal that aborts when the caller's does or once `timeoutMs` has passed, and
 * settles at that moment even if the work ignores its signal, as a hung connection can. The
 * caller's abort rejects as an AbortError, which callers drop as superseded; running out of time
 * rejects with an error saying `service` did not answer, which they report.
 */
export function giveUpAfter<T>(service: string, timeoutMs: number, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const aborted = () => {
      controller.abort();
      reject(new DOMException("The request was aborted.", "AbortError"));
    };
    if (signal.aborted) {
      aborted();
      return;
    }
    const timer = setTimeout(() => {
      const error = new Error(`${service} did not answer within ${String(timeoutMs / 1000)} s`);
      error.name = "TimeoutError";
      controller.abort(error);
      reject(error);
    }, timeoutMs);
    signal.addEventListener("abort", aborted, { once: true });
    const settled = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
    };
    work(controller.signal).then(
      (value) => { settled(); resolve(value); },
      (e: unknown) => { settled(); reject(e instanceof Error ? e : new Error(String(e))); },
    );
  });
}
