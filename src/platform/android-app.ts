// The Android app's bridge, seen from the page (spec/platform.md, "The Android app"). The app puts
// an object named `TravelKeptAndroid` on the page, which takes strings and ArrayBuffers, and
// answers with strings. Every message here is JSON text. Without it, every browser lacks all three
// capabilities: saving a file to Downloads (an image to Pictures), reading photo locations, and Google sign-in that is
// not the web's.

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

/** What Android's Google authorization answered. A failure is thrown instead. */
export type AppAuthAnswer = { kind: "granted"; token: string } | { kind: "refused"; reason: string } | { kind: "closed" };

type Reply =
  // `signIn` is missing from an app installed before sign-in existed.
  | { type: "photo-access"; state: "granted" | "limited" | "refused"; arrayBuffers: boolean; signIn?: boolean }
  | { type: "save-done" }
  | { type: "save-failed"; message: string }
  | { type: "sign-in-granted"; token: string }
  | { type: "sign-in-refused"; reason: string }
  | { type: "sign-in-closed" }
  | { type: "sign-in-failed"; message: string };

// Other areas' unit tests load this module where there is no page, hence no app.
const bridge = typeof window === "undefined" ? undefined : window.TravelKeptAndroid;

interface Access {
  locations: PhotoLocations;
  arrayBuffers: boolean;
  signIn: boolean | undefined;
}

/** Everyone waiting on an answer to a request, oldest first, since the app answers in order. */
const waiting: ((access: Access) => void)[] = [];
let settleSave: { resolve: () => void; reject: (e: Error) => void } | undefined;
let settleSignIn: { resolve: (answer: AppAuthAnswer) => void; reject: (e: Error) => void } | undefined;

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
    // Every reply is named, so that one kind never settles another's request.
    switch (reply.type) {
      case "photo-access":
        waiting.shift()?.({ locations: reply.state === "granted" ? "kept" : "allow-in-settings", arrayBuffers: reply.arrayBuffers, signIn: reply.signIn });
        break;
      case "save-done":
        settleSave?.resolve();
        break;
      case "save-failed":
        settleSave?.reject(new Error(reply.message));
        break;
      case "sign-in-granted":
        settleSignIn?.resolve({ kind: "granted", token: reply.token });
        break;
      case "sign-in-refused":
        settleSignIn?.resolve({ kind: "refused", reason: reply.reason });
        break;
      case "sign-in-closed":
        settleSignIn?.resolve({ kind: "closed" });
        break;
      case "sign-in-failed":
        settleSignIn?.reject(new Error(reply.message));
        break;
      default:
        // Does not compile while a kind of reply is left out above.
        reply satisfies never;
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

/**
 * Whether the app says this phone can sign in to Google, or undefined for an app installed before
 * it could say (spec/platform.md, "The Android app", "An app older than its site").
 */
export async function appCanSignIn(): Promise<boolean | undefined> {
  return (await startup)?.signIn;
}

/** Signs in one at a time: the app's answers name no request. */
let signingIn: Promise<unknown> = Promise.resolve();

/**
 * Asks Android's own Google authorization for a token (spec/platform.md, "The Android app",
 * "Google sign-in for Drive"): with an `account`, a renewal with nothing to choose, and without,
 * a fresh sign-in. The app clears `forget`, the token the page last had, from its cache first, so a
 * stale one is not handed back. Rejects when the app could not sign in.
 */
export function appAuthorize(account: string | undefined, forget: string | undefined): Promise<AppAuthAnswer> {
  if (!bridge) return Promise.reject(new Error("There is no Android app to sign in through"));
  const result = signingIn.then(() => new Promise<AppAuthAnswer>((resolve, reject) => {
    settleSignIn = { resolve, reject };
    bridge.postMessage(JSON.stringify({ type: "sign-in", account: account ?? null, forget: forget ?? null }));
  }));
  signingIn = result.catch(() => undefined);
  return result;
}

/** Has the app revoke its access for `account` and drop `token`. It gives no answer. */
export function appSignOut(token: string | undefined, account: string | undefined): void {
  bridge?.postMessage(JSON.stringify({ type: "sign-out", token: token ?? null, account: account ?? null }));
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/** The types a page saves, by the name's extension, for a file whose Blob says none. */
const TYPES_BY_EXTENSION: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", zip: "application/zip" };

/**
 * The file's type as the app is told it: the Blob's own, or else the one its name's extension
 * says. Android adds the extension of the type it is given to a name without it, so a wrong type
 * would rename the file (spec/platform.md, "The Android app").
 */
function saveType(name: string, blob: Blob): string {
  if (blob.type) return blob.type;
  const dot = name.lastIndexOf(".");
  return (dot < 0 ? undefined : TYPES_BY_EXTENSION[name.slice(dot + 1).toLowerCase()]) ?? "application/octet-stream";
}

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
    app.postMessage(JSON.stringify({ type: "save-start", name, size: blob.size, mime: saveType(name, blob) }));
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
