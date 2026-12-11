import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// The Android app's bridge, seen from the page: spec/platform.md, "The Android app". The page
// asks once ({type:"hello"}) what the app may do with photo locations, and saves files through it
// in chunks of at most 512 KB. Without the bridge, every browser answers that locations are lost
// on this device. The bridge is stood in for by a small event target with the same surface as the
// object `WebViewCompat.addWebMessageListener` creates.

type Platform = typeof import("./index");
const chunkLimit = 512 * 1024;

interface Options {
  state?: "granted" | "limited" | "refused";
  arrayBuffers?: boolean;
  /** How the app answers "save-end": at once, as failed, or only when `answerSave` is called. */
  save?: "done" | "fail" | "hold";
}

class FakeBridge extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null;
  /** Everything posted, chunks as their bytes. */
  posted: unknown[] = [];
  private pending: (() => void) | undefined;
  constructor(public options: Required<Options>) {
    super();
  }
  postMessage(data: unknown) {
    if (data instanceof ArrayBuffer) {
      this.posted.push(new Uint8Array(data.slice(0)));
      return;
    }
    // As the real bridge: a string or an ArrayBuffer only. The page sends JSON text.
    if (typeof data !== "string") throw new TypeError("the bridge takes a string or an ArrayBuffer");
    const parsed: unknown = JSON.parse(data);
    this.posted.push(parsed);
    const type = (parsed as { type?: string }).type;
    if (type === "hello") this.answer({ type: "photo-access", state: this.options.state, arrayBuffers: this.options.arrayBuffers });
    if (type === "save-end") {
      const reply = () => {
        this.answer(this.options.save === "fail" ? { type: "save-failed", message: "Downloads is full (test)" } : { type: "save-done" });
      };
      if (this.options.save === "hold") this.pending = reply;
      else reply();
    }
  }
  answerSave() {
    this.pending?.();
  }
  answer(reply: unknown) {
    setTimeout(() => {
      const event = new MessageEvent("message", { data: JSON.stringify(reply) });
      this.onmessage?.(event);
      this.dispatchEvent(event);
    }, 0);
  }
  types(): string[] {
    return this.posted.map((m) => (m instanceof Uint8Array ? "bytes" : ((m as { type?: string }).type ?? "?")));
  }
  /** The file bytes posted between "save-start" and "save-end", chunk by chunk. */
  chunks(): Uint8Array[] {
    return this.posted.flatMap((m) => {
      if (m instanceof Uint8Array) return [m];
      const message = m as { type?: string; base64?: string };
      if (message.type === "save-chunk") return [Uint8Array.from(atob(message.base64 ?? ""), (c) => c.charCodeAt(0))];
      return [];
    });
  }
}

/** Loads the platform area afresh, as a new page would, with `bridge` around it or none. */
async function load(bridge?: FakeBridge): Promise<Platform> {
  vi.resetModules();
  vi.stubGlobal("window", globalThis);
  if (bridge) vi.stubGlobal("TravelKeptAndroid", bridge);
  return import("./index");
}

function app(options: Options = {}): FakeBridge {
  return new FakeBridge({ state: "granted", arrayBuffers: true, save: "done", ...options });
}

/** Bytes that do not repeat, so a chunk out of place shows. */
function bytes(length: number, seed = 1): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  let x = seed | 1;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

const joined = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("photoLocations", () => {
  test("says locations are lost on this device when the page has no app around it", async () => {
    const platform = await load();
    await expect(platform.photoLocations()).resolves.toBe("lost-on-this-device");
  });

  test.each([
    ["granted", "kept"],
    ["limited", "allow-in-settings"],
    ["refused", "allow-in-settings"],
  ] as const)("maps the app's photo access %s to %s", async (state, answer) => {
    const bridge = app({ state });
    const platform = await load(bridge);
    await expect(platform.photoLocations()).resolves.toBe(answer);
  });

  test("asks the app at each import, so a change made in Android's settings shows at the next one", async () => {
    const bridge = app({ state: "refused" });
    const platform = await load(bridge);

    await expect(platform.photoLocations()).resolves.toBe("allow-in-settings");
    bridge.options.state = "granted";
    await expect(platform.photoLocations()).resolves.toBe("kept");
    await platform.saveDownload("a.zip", new Blob([bytes(10)]));

    // Once as the page started, then once for each question, and none for a save.
    expect(bridge.types().filter((t) => t === "hello")).toEqual(["hello", "hello", "hello"]);
  });
});

describe("saveDownload in the app", () => {
  test("sends start, the bytes, then end, and resolves when the app says the file is saved", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const file = bytes(1000);

    await platform.saveDownload("Kyoto weekend 2026-10-22.zip", new Blob([file]));

    const messages = bridge.posted.filter((m) => !(m instanceof Uint8Array) && (m as { type: string }).type !== "hello");
    expect(messages[0]).toEqual({ type: "save-start", name: "Kyoto weekend 2026-10-22.zip", size: 1000 });
    expect(messages.at(-1)).toEqual({ type: "save-end" });
    expect(joined(bridge.chunks())).toEqual(file);
  });

  test.each([true, false])("sends a file larger than one chunk in order, no chunk over 512 KB (ArrayBuffers: %s)", async (arrayBuffers) => {
    const bridge = app({ arrayBuffers });
    const platform = await load(bridge);
    const file = bytes(Math.round(1.5 * 1024 * 1024), 7);

    await platform.saveDownload("big.zip", new Blob([file]));

    const chunks = bridge.chunks();
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => c.length > 0 && c.length <= chunkLimit)).toBe(true);
    expect(joined(chunks)).toEqual(file);
    // Each chunk as the app takes it: ArrayBuffers, or base64 messages when it takes none.
    const kinds = new Set(bridge.posted.flatMap((m) => (m instanceof Uint8Array ? ["arrayBuffer"] : (m as { type: string }).type === "save-chunk" ? ["base64"] : [])));
    expect([...kinds]).toEqual([arrayBuffers ? "arrayBuffer" : "base64"]);
    // Everything about the file comes after its start and before its end.
    const types = bridge.types().filter((t) => t !== "hello");
    expect(types[0]).toBe("save-start");
    expect(types.at(-1)).toBe("save-end");
    expect(types.slice(1, -1).every((t) => t === "bytes" || t === "save-chunk")).toBe(true);
  });

  test("reassembles every file whole, whatever its size and however the app takes chunks", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(fc.integer({ min: 0, max: 3 * chunkLimit }), fc.constantFrom(chunkLimit - 1, chunkLimit, chunkLimit + 1, 2 * chunkLimit)),
        fc.boolean(),
        fc.integer({ min: 1, max: 1000 }),
        async (size, arrayBuffers, seed) => {
          const bridge = app({ arrayBuffers });
          const platform = await load(bridge);
          const file = bytes(size, seed);

          await platform.saveDownload("trip.zip", new Blob([file]));

          const chunks = bridge.chunks();
          expect(chunks.every((c) => c.length <= chunkLimit)).toBe(true);
          expect(chunks.length).toBe(Math.ceil(size / chunkLimit));
          expect(joined(chunks)).toEqual(file);
          expect(bridge.types().filter((t) => t === "save-start" || t === "save-end")).toEqual(["save-start", "save-end"]);
        },
      ),
      { numRuns: 15 },
    );
  });

  test("waits for the app's answer before resolving", async () => {
    const bridge = app({ save: "hold" });
    const platform = await load(bridge);
    let settled = false;

    const saving = platform.saveDownload("a.zip", new Blob([bytes(100)])).finally(() => {
      settled = true;
    });
    await vi.waitFor(() => {
      expect(bridge.types()).toContain("save-end");
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);

    bridge.answerSave();
    await saving;
    expect(settled).toBe(true);
  });

  test("rejects with the app's reason when the app could not save the file", async () => {
    const bridge = app({ save: "fail" });
    const platform = await load(bridge);

    await expect(platform.saveDownload("a.zip", new Blob([bytes(100)]))).rejects.toThrow("Downloads is full (test)");
  });

  test("saves the next file after one failed", async () => {
    const bridge = app({ save: "fail" });
    const platform = await load(bridge);
    await expect(platform.saveDownload("a.zip", new Blob([bytes(100)]))).rejects.toThrow();

    bridge.options.save = "done";
    await expect(platform.saveDownload("b.zip", new Blob([bytes(100, 3)]))).resolves.toBeUndefined();
  });

  test("tells the app to drop the partial file when the page fails while sending, and rejects with that failure", async () => {
    const bridge = app();
    const platform = await load(bridge);
    class Unreadable extends Blob {
      override slice(): Blob {
        const failing = new Blob([]);
        failing.arrayBuffer = () => Promise.reject(new Error("read failed (test)"));
        return failing;
      }
    }

    await expect(platform.saveDownload("a.zip", new Unreadable([bytes(2000)]))).rejects.toThrow("read failed (test)");

    const types = bridge.types().filter((t) => t !== "hello");
    expect(types).toEqual(["save-start", "save-abort"]);
  });
});
