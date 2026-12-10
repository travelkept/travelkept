// The Android app's bridge, seen from the page (spec/platform.md, "The Android app"). The app puts
// an object named `TravelKeptAndroid` on the page, which takes strings and ArrayBuffers, and
// answers with strings. Every message here is JSON text. Without it, every browser lacks both
// capabilities: saving a file to Downloads, and reading photo locations.

/** Whether the page runs inside the Android app: its bridge is on the page. */
export function inAndroidApp(): boolean {
  return bridge !== undefined;
}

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

interface Access {
  locations: PhotoLocations;
  arrayBuffers: boolean;
}

/** Everyone waiting on an answer to a request, oldest first, since the app answers in order. */
const waiting: ((access: Access) => void)[] = [];
let settleSave: { resolve: () => void; reject: (e: Error) => void } | undefined;

/** Asks the app what it may do with photo locations now: the user can change it in settings at any time. */
function askAccess(app: Bridge): Promise<Access> {
  return new Promise<Access>((resolve) => {
    waiting.push(resolve);
    app.postMessage(JSON.stringify({ type: "hello" }));
  });
}

// Asked once as the page starts, which also tells the page how the app takes file bytes. The app
// always answers, so nothing waits on a timeout.
let startup: Promise<Access> | undefined;

if (bridge) {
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
      waiting.shift()?.({ locations: reply.state === "granted" ? "kept" : "allow-in-settings", arrayBuffers: reply.arrayBuffers });
    } else if (reply.type === "save-done") {
      settleSave?.resolve();
    } else {
      settleSave?.reject(new Error(reply.message));
    }
  });
  startup = askAccess(bridge);
}

/**
 * What importing photos can know of their locations on this device, asked afresh each time so a
 * change made in Android's settings shows at the next import (spec/platform.md, "The Android app").
 */
export async function photoLocations(): Promise<PhotoLocations> {
  if (!bridge) return "lost-on-this-device";
  return (await askAccess(bridge)).locations;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/**
 * Hands the file to the app in chunks, and resolves when the app says it is saved. When the page
 * itself fails while sending, the app is told to throw the partial file away, and the failure is
 * the one thrown.
 */
async function saveThroughApp(app: Bridge, name: string, blob: Blob): Promise<void> {
  const arrayBuffers = (await startup)?.arrayBuffers ?? false;
  const saved = new Promise<void>((resolve, reject) => { settleSave = { resolve, reject }; });
  // Never left unhandled if sending fails before anything awaits it.
  saved.catch(() => undefined);
  try {
    app.postMessage(JSON.stringify({ type: "save-start", name, size: blob.size }));
    for (let at = 0; at < blob.size; at += CHUNK_LIMIT) {
      const chunk = await blob.slice(at, at + CHUNK_LIMIT).arrayBuffer();
      if (arrayBuffers) app.postMessage(chunk);
      else app.postMessage(JSON.stringify({ type: "save-chunk", base64: toBase64(new Uint8Array(chunk)) }));
    }
    app.postMessage(JSON.stringify({ type: "save-end" }));
  } catch (e) {
    settleSave = undefined;
    app.postMessage(JSON.stringify({ type: "save-abort" }));
    throw e;
  }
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
