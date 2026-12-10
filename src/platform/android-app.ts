// The Android app's bridge, seen from the page (spec/platform.md, "The Android app"). The app puts
// an object named `TravelKeptAndroid` on the page, which takes strings and ArrayBuffers, and
// answers with strings. Every message here is JSON text. Without it, every browser lacks both
// capabilities: saving a file to Downloads, and reading photo locations.

/** What importing photos can know of their locations here. */
export type PhotoLocations =
  /** The app may read them: a photo without one lost it before it reached this phone. */
  | "kept"
  /** The app may not read them all, but the user can allow it in Android's settings. */
  | "allow-in-settings"
  /** This device hides them from the page, and nothing here can change that. */
  | "lost-on-this-device";

/** The most file bytes in one chunk, which keeps each message small whatever the file's size. */
const CHUNK_LIMIT = 512 * 1024;
/** How long the app has to answer the page's hello before the page goes on without it. */
const HELLO_TIMEOUT_MS = 3000;

/** The object `WebViewCompat.addWebMessageListener` puts on the page. */
interface Bridge extends EventTarget {
  postMessage: (message: string | ArrayBuffer) => void;
}

declare global {
  interface Window {
    TravelKeptAndroid?: Bridge;
  }
}

type Reply = { type: "photo-access"; state: "granted" | "limited" | "refused"; arrayBuffers: boolean } | { type: "save-done" } | { type: "save-failed"; message: string };

// Other areas' unit tests load this module where there is no page, hence no app.
const bridge = typeof window === "undefined" ? undefined : window.TravelKeptAndroid;

interface Greeting {
  locations: PhotoLocations;
  arrayBuffers: boolean;
}

/** An app that never answers is treated as one that can do nothing, so the page is never stuck on it. */
const unanswered: Greeting = { locations: "lost-on-this-device", arrayBuffers: false };

let settleSave: { resolve: () => void; reject: (e: Error) => void } | undefined;
let greeted: Promise<Greeting> = Promise.resolve(unanswered);

if (bridge) {
  let greet: (g: Greeting) => void = () => undefined;
  greeted = new Promise<Greeting>((resolve) => { greet = resolve; });
  const timer = setTimeout(() => { greet(unanswered); }, HELLO_TIMEOUT_MS);

  bridge.addEventListener("message", (event) => {
    const data: unknown = (event as MessageEvent).data;
    if (typeof data !== "string") return;
    let reply: Reply;
    try {
      reply = JSON.parse(data) as Reply;
    } catch {
      // Not one of ours, so it is not an answer to anything asked.
      return;
    }
    if (reply.type === "photo-access") {
      clearTimeout(timer);
      greet({ locations: reply.state === "granted" ? "kept" : "allow-in-settings", arrayBuffers: reply.arrayBuffers });
    } else if (reply.type === "save-done") {
      settleSave?.resolve();
    } else {
      settleSave?.reject(new Error(reply.message));
    }
  });
  bridge.postMessage(JSON.stringify({ type: "hello" }));
}

/** What importing photos can know of their locations on this device (spec/platform.md, "The Android app"). */
export async function photoLocations(): Promise<PhotoLocations> {
  return (await greeted).locations;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/** Hands the file to the app in chunks, and resolves when the app says it is saved. */
async function saveThroughApp(app: Bridge, name: string, blob: Blob): Promise<void> {
  const { arrayBuffers } = await greeted;
  const saved = new Promise<void>((resolve, reject) => { settleSave = { resolve, reject }; });
  // Never left unhandled if posting fails before anything awaits it.
  saved.catch(() => undefined);
  app.postMessage(JSON.stringify({ type: "save-start", name, size: blob.size }));
  for (let at = 0; at < blob.size; at += CHUNK_LIMIT) {
    const chunk = await blob.slice(at, at + CHUNK_LIMIT).arrayBuffer();
    if (arrayBuffers) app.postMessage(chunk);
    else app.postMessage(JSON.stringify({ type: "save-chunk", base64: toBase64(new Uint8Array(chunk)) }));
  }
  app.postMessage(JSON.stringify({ type: "save-end" }));
  await saved;
}

/** Saves in turn: the app holds one file being written at a time. */
let saving: Promise<void> = Promise.resolve();

/**
 * Saves a file where the device keeps downloads: through the app on Android, which a page cannot
 * do there, and by a link download in a browser. Resolves once the file is saved; rejects with the
 * reason when it could not be.
 */
export function saveDownload(name: string, blob: Blob): Promise<void> {
  if (!bridge) {
    linkDownload(name, blob);
    return Promise.resolve();
  }
  const result = saving.then(() => saveThroughApp(bridge, name, blob));
  saving = result.catch(() => undefined);
  return result;
}

function linkDownload(name: string, blob: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // The download has its own copy once started, so the object URL can go on the next turn.
  setTimeout(() => { URL.revokeObjectURL(link.href); });
}
