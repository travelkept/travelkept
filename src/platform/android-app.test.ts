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

    await platform.saveDownload("Kyoto weekend 2026-10-22.zip", new Blob([file], { type: "application/zip" }));

    const messages = bridge.posted.filter((m) => !(m instanceof Uint8Array) && (m as { type: string }).type !== "hello");
    expect(messages[0]).toEqual({ type: "save-start", name: "Kyoto weekend 2026-10-22.zip", size: 1000, mime: "application/zip" });
    expect(messages.at(-1)).toEqual({ type: "save-end" });
    expect(joined(bridge.chunks())).toEqual(file);
  });

  // Android adds the extension of the type it is given to a name without it: an image saved as a
  // zip became "… 2026-12-12.jpg.zip".
  test.each([
    ["202612 大陸行 2026-12-12.jpg", "image/jpeg", "image/jpeg"],
    ["202612 大陸行 2026-12-12.jpg", "", "image/jpeg"],
    ["Photo.JPEG", "", "image/jpeg"],
    ["map.png", "", "image/png"],
    ["Kyoto weekend 2026-10-22.zip", "application/zip", "application/zip"],
    ["Kyoto weekend 2026-10-22.zip", "", "application/zip"],
    ["notes", "", "application/octet-stream"],
  ])("tells the app the type of %s (Blob type %j) as %s", async (name, blobType, mime) => {
    const bridge = app();
    const platform = await load(bridge);

    await platform.saveDownload(name, new Blob([bytes(10)], { type: blobType }));

    const start = bridge.posted.find((m) => !(m instanceof Uint8Array) && (m as { type: string }).type === "save-start");
    expect(start).toEqual({ type: "save-start", name, size: 10, mime });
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

// ---- Google sign-in through the app: spec/platform.md, "The Android app" ("Google sign-in for
// Drive"); spec/drive-spike.md, "Sign-in in the Android app". The page posts
// {type:"sign-in", account, forget}; the app answers, in order, sign-in-granted, -refused, -closed
// or -failed. {type:"sign-out", token, account} gets no answer. Sign-in replies and save replies
// share the bridge, and neither settles the other.

const signInPosts = (bridge: FakeBridge) => bridge.posted.filter((m) => !(m instanceof Uint8Array) && ["sign-in", "sign-out"].includes((m as { type?: string }).type ?? ""));

/** "pending" when `promise` has not settled shortly after. */
async function settledState(promise: Promise<unknown>): Promise<"pending" | "resolved" | "rejected"> {
  const timeout = new Promise<"pending">((resolve) => setTimeout(() => { resolve("pending"); }, 30));
  return Promise.race([promise.then(() => "resolved" as const, () => "rejected" as const), timeout]);
}

async function signInPosted(bridge: FakeBridge, count: number) {
  await vi.waitFor(() => {
    expect(signInPosts(bridge).filter((m) => (m as { type: string }).type === "sign-in")).toHaveLength(count);
  });
}

describe("appAuthorize", () => {
  test("asks the app for a fresh sign-in with no account and nothing to forget, and gives the token it grants", async () => {
    const bridge = app();
    const platform = await load(bridge);

    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    expect(signInPosts(bridge)).toEqual([{ type: "sign-in", account: null, forget: null }]);
    bridge.answer({ type: "sign-in-granted", token: "ya29.app-token" });

    await expect(answer).resolves.toEqual({ kind: "granted", token: "ya29.app-token" });
  });

  test("names the account to renew and the token to forget", async () => {
    const bridge = app();
    const platform = await load(bridge);

    const answer = platform.appAuthorize("ana@example.com", "ya29.old");
    await signInPosted(bridge, 1);
    expect(signInPosts(bridge)).toEqual([{ type: "sign-in", account: "ana@example.com", forget: "ya29.old" }]);
    bridge.answer({ type: "sign-in-granted", token: "ya29.new" });
    await expect(answer).resolves.toEqual({ kind: "granted", token: "ya29.new" });
  });

  test("answers refused with the app's reason", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-refused", reason: "consent refused (test)" });
    await expect(answer).resolves.toEqual({ kind: "refused", reason: "consent refused (test)" });
  });

  test("answers closed when the user backed out of Google's sheet", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-closed" });
    await expect(answer).resolves.toEqual({ kind: "closed" });
  });

  test("rejects with the app's message when sign-in failed", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-failed", message: "Play services error 8 (test)" });
    await expect(answer).rejects.toThrow("Play services error 8 (test)");
  });

  test("waits for the app's answer", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    expect(await settledState(answer)).toBe("pending");
  });

  test("gives each request the app's answers in order", async () => {
    const bridge = app();
    const platform = await load(bridge);

    const first = platform.appAuthorize(undefined, undefined);
    const second = platform.appAuthorize("ana@example.com", "ya29.first");
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-granted", token: "ya29.first" });
    await expect(first).resolves.toEqual({ kind: "granted", token: "ya29.first" });
    expect(await settledState(second)).toBe("pending");

    await signInPosted(bridge, 2);
    bridge.answer({ type: "sign-in-closed" });
    await expect(second).resolves.toEqual({ kind: "closed" });
    expect(signInPosts(bridge)).toEqual([
      { type: "sign-in", account: null, forget: null },
      { type: "sign-in", account: "ana@example.com", forget: "ya29.first" },
    ]);
  });

  test("takes the next request after one failed", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const first = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-failed", message: "broken (test)" });
    await expect(first).rejects.toThrow();

    const second = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 2);
    bridge.answer({ type: "sign-in-granted", token: "ya29.again" });
    await expect(second).resolves.toEqual({ kind: "granted", token: "ya29.again" });
  });
});

describe("appSignOut", () => {
  // Decided: sign-out revokes the app's access natively, so the app is told the account too.
  test("tells the app the token and the account to sign out, and expects no answer", async () => {
    const bridge = app();
    const platform = await load(bridge);
    platform.appSignOut("ya29.app-token", "ana@example.com");
    expect(signInPosts(bridge)).toEqual([{ type: "sign-out", token: "ya29.app-token", account: "ana@example.com" }]);
  });

  // After a reload the page has the account but no token.
  test("sends null for a token it does not have", async () => {
    const bridge = app();
    const platform = await load(bridge);
    platform.appSignOut(undefined, "ana@example.com");
    expect(signInPosts(bridge)).toEqual([{ type: "sign-out", token: null, account: "ana@example.com" }]);
  });
});

describe("sign-in and saving share the bridge", () => {
  test("a sign-in answer during a save neither settles nor fails the save", async () => {
    const bridge = app({ save: "hold" });
    const platform = await load(bridge);
    const saving = platform.saveDownload("a.zip", new Blob([bytes(100)]));
    await vi.waitFor(() => {
      expect(bridge.types()).toContain("save-end");
    });

    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-granted", token: "ya29.during-save" });
    await expect(answer).resolves.toEqual({ kind: "granted", token: "ya29.during-save" });
    expect(await settledState(saving)).toBe("pending");

    bridge.answerSave();
    await expect(saving).resolves.toBeUndefined();
  });

  test("a failed sign-in during a save does not fail the save", async () => {
    const bridge = app({ save: "hold" });
    const platform = await load(bridge);
    const saving = platform.saveDownload("a.zip", new Blob([bytes(100)]));
    await vi.waitFor(() => {
      expect(bridge.types()).toContain("save-end");
    });

    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);
    bridge.answer({ type: "sign-in-failed", message: "Play services error (test)" });
    await expect(answer).rejects.toThrow();
    expect(await settledState(saving)).toBe("pending");

    bridge.answerSave();
    await expect(saving).resolves.toBeUndefined();
  });

  test("a save's answer does not settle a sign-in on its way", async () => {
    const bridge = app();
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);

    await platform.saveDownload("a.zip", new Blob([bytes(100)]));
    expect(await settledState(answer)).toBe("pending");

    bridge.answer({ type: "sign-in-closed" });
    await expect(answer).resolves.toEqual({ kind: "closed" });
  });

  test("a failed save does not fail a sign-in on its way", async () => {
    const bridge = app({ save: "fail" });
    const platform = await load(bridge);
    const answer = platform.appAuthorize(undefined, undefined);
    await signInPosted(bridge, 1);

    await expect(platform.saveDownload("a.zip", new Blob([bytes(100)]))).rejects.toThrow();
    expect(await settledState(answer)).toBe("pending");

    bridge.answer({ type: "sign-in-granted", token: "ya29.after" });
    await expect(answer).resolves.toEqual({ kind: "granted", token: "ya29.after" });
  });
});
