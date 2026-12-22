// Stand-ins for browser functions inside the app's photo worker, the background worker that reads
// photos and writes their stored copies (spec/features/photo-import.md, "Choosing photos";
// spec/platform.md). The worker's script is fetched as the browser asks for it and a few lines
// are put before it: they replace the worker's own createImageBitmap and Blob reads with ones that
// first ask the page, over a BroadcastChannel, whether they may go on. The page answers once its
// gates (installDecodeGate, installReadGate in import-helpers.ts) let the same call through on the
// page, so holding decodes or reads holds them in the worker too. Only browser functions are
// replaced, never the app's code.
import type { Page } from "@playwright/test";

/**
 * The photo worker's script: "/src/providers/photo-worker.ts?worker_file&type=module" in
 * development, "assets/photo-worker-<hash>.js" in the build. Not the pool, photo-workers.ts.
 */
export const photoWorkerScript = /\/photo-worker(?:\.ts\?|-[\w-]+\.js(?:\?|$))/;

const channelName = "travelkept-e2e-photo-worker";

/** A picture decode asked for, by the name of the file decoded (when it is a file) and its options. */
export interface Decode {
  name?: string;
  options: Record<string, unknown>;
}

/**
 * What the page keeps for the stand-in, at `window.e2eWorkerGate`: the gates to consult, each
 * called once per call the worker asks about, as the page's own gate is once per call on the page,
 * and the decodes the worker asked for. A gate's init script pushes its wait into `decode` or `read`.
 */
export interface WorkerGate {
  decode: (() => Promise<void>)[];
  read: (() => Promise<void>)[];
  decodes: Decode[];
  answering?: true;
}

/** Runs first in the photo worker, before the app's code. Must not refer to anything outside it. */
function workerStandIn(name: string) {
  const channel = new BroadcastChannel(name);
  const me = Math.random().toString(36).slice(2);
  let next = 0;
  const waiting = new Map<string, () => void>();
  channel.onmessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; id?: string } | undefined;
    if (data?.type !== "go" || data.id === undefined) return;
    waiting.get(data.id)?.();
    waiting.delete(data.id);
  };
  const ask = (kind: "decode" | "read", detail: Record<string, unknown> = {}) =>
    new Promise<void>((resolve) => {
      const id = `${me}:${String(next++)}`;
      waiting.set(id, resolve);
      channel.postMessage({ type: "ask", kind, id, ...detail });
    });

  const blob = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const method of ["arrayBuffer", "text", "bytes"]) {
    const original = blob[method];
    if (typeof original !== "function") continue;
    blob[method] = function (this: Blob, ...args: unknown[]) {
      return ask("read").then(() => original.apply(this, args));
    };
  }
  const originalStream = blob.stream as (this: Blob) => ReadableStream<Uint8Array>;
  Blob.prototype.stream = function (this: Blob) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        await ask("read");
        reader ??= originalStream.call(this).getReader();
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
    }) as ReturnType<Blob["stream"]>;
  };
  if (typeof FileReader !== "undefined") {
    const reader = FileReader.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const method of ["readAsArrayBuffer", "readAsDataURL", "readAsText", "readAsBinaryString"]) {
      const original = reader[method];
      if (typeof original !== "function") continue;
      reader[method] = function (this: FileReader, ...args: unknown[]) {
        void ask("read").then(() => {
          original.apply(this, args);
        });
      };
    }
  }
  const scope = globalThis as unknown as { createImageBitmap: (...args: unknown[]) => Promise<ImageBitmap> };
  const originalBitmap = scope.createImageBitmap.bind(globalThis);
  scope.createImageBitmap = (...args: unknown[]) => {
    const [source, options] = args;
    const file = typeof File !== "undefined" && source instanceof File ? source.name : undefined;
    return ask("decode", { name: file, options: options ?? {} }).then(() => originalBitmap(...args));
  };
}

/** Runs in the page: answers the worker's asks once the page's gates allow, and keeps its decodes. */
function pageAnswerer(name: string) {
  const w = window as unknown as { e2eWorkerGate?: WorkerGate };
  const gate = (w.e2eWorkerGate ??= { decode: [], read: [], decodes: [] });
  if (gate.answering) return;
  gate.answering = true;
  const channel = new BroadcastChannel(name);
  channel.onmessage = async (event: MessageEvent) => {
    const data = event.data as { type?: string; kind?: string; id?: string; name?: string; options?: Record<string, unknown> } | undefined;
    if (data?.type !== "ask") return;
    if (data.kind === "decode") gate.decodes.push({ ...(data.name !== undefined && { name: data.name }), options: data.options ?? {} });
    // As on the page, where the read gate also holds createImageBitmap.
    for (const wait of gate.read) await wait();
    if (data.kind === "decode") for (const wait of gate.decode) await wait();
    channel.postMessage({ type: "go", id: data.id });
  };
}

const standingIn = new WeakSet<Page>();

/**
 * Puts the stand-in before the photo worker's script, and has the page answer it. Once per page;
 * call before the page opens the app.
 */
export async function standInForPhotoWorker(page: Page): Promise<void> {
  if (standingIn.has(page)) return;
  standingIn.add(page);
  await page.addInitScript(pageAnswerer, channelName);
  await page.route(photoWorkerScript, async (route) => {
    try {
      const response = await route.fetch();
      if (!response.ok()) {
        await route.fulfill({ response });
        return;
      }
      const body = await response.text();
      await route.fulfill({ response, body: `(${workerStandIn.toString()})(${JSON.stringify(channelName)});\n${body}` });
    } catch (error) {
      // A test can end while the app is still loading the worker. Closing the page then disposes
      // the fetched script, and nothing is left waiting for it. Any other failure is the test's.
      if (page.isClosed()) return;
      throw error;
    }
  });
}

/**
 * Records, from now on, every picture decode on the page and in the photo worker, and every JPEG
 * the page itself encodes (OffscreenCanvas or canvas), so a test can tell where the photo work ran.
 */
export async function watchPhotoWork(page: Page): Promise<void> {
  await standInForPhotoWorker(page);
  await page.addInitScript(() => {
    const decodes: { name?: string; options: Record<string, unknown> }[] = [];
    const encodes: string[] = [];
    Object.assign(window, { pageDecodes: decodes, pageEncodes: encodes });
    const original = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    Object.assign(window, {
      createImageBitmap: (...args: unknown[]) => {
        const [source, options] = args;
        decodes.push({ ...(source instanceof File && { name: source.name }), options: (options ?? {}) as Record<string, unknown> });
        return original(...args);
      },
    });
    if (typeof OffscreenCanvas !== "undefined") {
      const convert = Object.getOwnPropertyDescriptor(OffscreenCanvas.prototype, "convertToBlob")?.value as (this: OffscreenCanvas, options?: ImageEncodeOptions) => Promise<Blob>;
      OffscreenCanvas.prototype.convertToBlob = function (this: OffscreenCanvas, options?: ImageEncodeOptions) {
        if (options?.type === "image/jpeg") encodes.push("OffscreenCanvas");
        return convert.call(this, options);
      };
    }
    const toBlob = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "toBlob")?.value as (this: HTMLCanvasElement, callback: BlobCallback, type?: string, quality?: number) => void;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, callback: BlobCallback, type?: string, quality?: number) {
      if (type === "image/jpeg") encodes.push("canvas");
      toBlob.call(this, callback, type, quality);
    };
  });
}

/** The decodes seen since `watchPhotoWork`: on the page, and in the photo worker. */
export async function photoWork(page: Page): Promise<{ page: Decode[]; worker: Decode[]; pageEncodes: string[] }> {
  return page.evaluate(() => {
    const w = window as unknown as { pageDecodes?: Decode[]; pageEncodes?: string[]; e2eWorkerGate?: WorkerGate };
    return { page: w.pageDecodes ?? [], worker: w.e2eWorkerGate?.decodes ?? [], pageEncodes: w.pageEncodes ?? [] };
  });
}

/** How many times each of `names` was decoded in `decodes`. */
export const decodeCounts = (decodes: Decode[], names: string[]): Record<string, number> =>
  Object.fromEntries(names.map((n) => [n, decodes.filter((d) => d.name === n).length]));

/** Makes the photo worker's script fail to load, as a missing file on the server would. */
export async function failPhotoWorkerLoad(page: Page): Promise<void> {
  await page.route(photoWorkerScript, (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "Not found (test)" }));
}
