import { expect, type Page } from "@playwright/test";

// A stand-in for the Android app's bridge (spec/platform.md, "The Android app"): the global
// object `TravelKeptAndroid` that `WebViewCompat.addWebMessageListener` creates, with
// `postMessage(data)` and an `onmessage` handler receiving events with `.data`. As the real one,
// it takes only strings and ArrayBuffers, and its replies are strings. Every message below is
// JSON text.
//
// The protocol it plays:
// - the page posts {type:"hello"} once; the app answers
//   {type:"photo-access", state:"granted"|"limited"|"refused", arrayBuffers};
// - saving: {type:"save-start", name, size}, then the file's bytes in order, each chunk an
//   ArrayBuffer (when arrayBuffers is true) or {type:"save-chunk", base64}, at most 512 KB of
//   file bytes each, then {type:"save-end"}; the app answers {type:"save-done"} or
//   {type:"save-failed", message}.

/** The largest chunk of file bytes the page may post at once. */
export const chunkLimit = 512 * 1024;

export interface BridgeOptions {
  /** What the app reports of its photo permission. */
  state: "granted" | "limited" | "refused";
  /** Whether the app takes ArrayBuffer messages; when not, chunks come as base64. */
  arrayBuffers: boolean;
  /** "done" answers each save at once, "fail" reports it failed, "hold" answers only on `releaseSave`. */
  save: "done" | "fail" | "hold";
}

/** What the bridge received, by message, with chunks summarised. */
export type Received =
  | { kind: "message"; data: unknown }
  | { kind: "arrayBuffer"; size: number }
  | { kind: "other"; type: string };

export interface SavedFile {
  name: string;
  /** The size `save-start` announced. */
  size: number;
  /** The reassembled file, as base64. */
  base64: string;
  /** The file bytes in each chunk, in order. */
  chunkSizes: number[];
  /** How each chunk came: "arrayBuffer" or "base64". */
  chunkKinds: string[];
}

export interface BridgeRecord {
  received: Received[];
  saves: SavedFile[];
}

declare global {
  interface Window {
    /** The fake bridge's record and controls, for the test to read back. */
    fakeBridge?: BridgeRecord & { release: () => void; setState: (state: BridgeOptions["state"]) => void };
  }
}

export const failureMessage = "No space left in Downloads (test)";

/** Runs the page as the Android app: the bridge exists before any of the page's code runs. */
export async function runInApp(page: Page, options: Partial<BridgeOptions> = {}) {
  const settings: BridgeOptions = { state: "granted", arrayBuffers: true, save: "done", ...options };
  await page.addInitScript(
    ({ settings, failureMessage }) => {
      const record = { received: [] as unknown[], saves: [] as unknown[] };
      let current: { name: string; size: number; parts: Uint8Array[]; chunkSizes: number[]; chunkKinds: string[] } | undefined;
      let held: (() => void) | undefined;

      const toBase64 = (bytes: Uint8Array) => {
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(binary);
      };
      const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

      class Bridge extends EventTarget {
        onmessage: ((event: MessageEvent) => void) | null = null;
        postMessage(data: unknown) {
          if (data instanceof ArrayBuffer) {
            record.received.push({ kind: "arrayBuffer", size: data.byteLength });
            if (!settings.arrayBuffers) throw new Error("this app takes no ArrayBuffer messages");
            const bytes = new Uint8Array(data.slice(0));
            current?.parts.push(bytes);
            current?.chunkSizes.push(bytes.length);
            current?.chunkKinds.push("arrayBuffer");
            return;
          }
          // As the real bridge: a message is a string or an ArrayBuffer, nothing else. The page
          // sends JSON text.
          if (typeof data !== "string") {
            record.received.push({ kind: "other", type: Object.prototype.toString.call(data) });
            throw new TypeError("the bridge takes a string or an ArrayBuffer");
          }
          const message = JSON.parse(data) as { type: string; name?: string; size?: number; base64?: string };
          if (message.type === "save-chunk") {
            const bytes = fromBase64(message.base64 ?? "");
            record.received.push({ kind: "message", data: { type: "save-chunk", size: bytes.length } });
            current?.parts.push(bytes);
            current?.chunkSizes.push(bytes.length);
            current?.chunkKinds.push("base64");
            return;
          }
          record.received.push({ kind: "message", data: message });
          if (message.type === "hello") {
            this.answer({ type: "photo-access", state: settings.state, arrayBuffers: settings.arrayBuffers });
          } else if (message.type === "save-start") {
            current = { name: message.name ?? "", size: message.size ?? -1, parts: [], chunkSizes: [], chunkKinds: [] };
          } else if (message.type === "save-end" && current) {
            const file = current;
            current = undefined;
            const all = new Uint8Array(file.parts.reduce((n, p) => n + p.length, 0));
            let at = 0;
            for (const part of file.parts) {
              all.set(part, at);
              at += part.length;
            }
            record.saves.push({ name: file.name, size: file.size, base64: toBase64(all), chunkSizes: file.chunkSizes, chunkKinds: file.chunkKinds });
            const reply = () => {
              this.answer(settings.save === "fail" ? { type: "save-failed", message: failureMessage } : { type: "save-done" });
            };
            if (settings.save === "hold") held = reply;
            else reply();
          }
        }
        /** Answers as the app does: a JSON string, later, never inside the page's own call. */
        answer(reply: unknown) {
          setTimeout(() => {
            const event = new MessageEvent("message", { data: JSON.stringify(reply) });
            this.onmessage?.(event);
            this.dispatchEvent(event);
          }, 0);
        }
      }

      Object.defineProperty(window, "TravelKeptAndroid", { value: new Bridge(), configurable: true });
      window.fakeBridge = Object.assign(record as BridgeRecord, {
        /** The user changes the permission in Android's settings; the page is not reloaded. */
        setState: (state: "granted" | "limited" | "refused") => {
          settings.state = state;
        },
        release: () => {
          const reply = held;
          held = undefined;
          if (reply) {
            // Back to answering at once, as "done".
            settings.save = "done";
            reply();
          }
        },
      });
    },
    { settings, failureMessage },
  );
}

/** What the bridge has received and saved so far. */
export function bridgeRecord(page: Page): Promise<BridgeRecord> {
  return page.evaluate(() => {
    const record = window.fakeBridge;
    if (!record) throw new Error("no fake bridge on this page");
    return { received: record.received, saves: record.saves };
  });
}

/** Waits until the bridge has received a whole file, and gives it. */
export async function savedFile(page: Page): Promise<SavedFile> {
  await expect.poll(async () => (await bridgeRecord(page)).saves.length, { message: "the app was handed a file to save" }).toBeGreaterThan(0);
  const [file] = (await bridgeRecord(page)).saves;
  if (!file) throw new Error("no file saved");
  return file;
}

/** Answers a save that was held back. */
export const releaseSave = (page: Page) => page.evaluate(() => window.fakeBridge?.release());

/** The messages the page posted, without chunks, by type. */
export async function postedTypes(page: Page): Promise<string[]> {
  return (await bridgeRecord(page)).received.flatMap((r) => (r.kind === "message" ? [(r.data as { type: string }).type] : []));
}

/** The user agent of the app on a Samsung phone: Android's WebView, not Chrome. */
export const appUserAgent =
  "Mozilla/5.0 (Linux; Android 16; SM-S936B Build/BP2A.250605.031; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36";
