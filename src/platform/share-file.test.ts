import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Sharing the trip file with the device's share sheet: spec/features/trips.md, "Exporting a
// trip", "Share or save". Share is offered only where the browser can share this file
// (`navigator.canShare` with the file), never in the Android app, which saves to Downloads; closing
// the share sheet is not an error. The browser's share API is stood in for on `navigator`.

type Platform = typeof import("./index");

/** Loads the platform area afresh, as a new page would, with `navigator` as given and the Android app's bridge or none. */
async function load(nav: Partial<Navigator>, inApp = false): Promise<Platform> {
  vi.resetModules();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", { userAgent: "test", ...nav });
  if (inApp) vi.stubGlobal("TravelKeptAndroid", Object.assign(new EventTarget(), { postMessage: () => undefined, onmessage: null }));
  return import("./index");
}

const file = new File([new Uint8Array([0x50, 0x4b, 3, 4])], "Kyoto 2026-11-20.zip", { type: "application/zip" });

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("canShareFile", () => {
  test("is true where the browser says it can share this file", async () => {
    const canShare = vi.fn(() => true);
    const platform = await load({ canShare, share: vi.fn(() => Promise.resolve()) });

    expect(platform.canShareFile(file)).toBe(true);
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
  });

  test("is false where the browser says it cannot share this file", async () => {
    const platform = await load({ canShare: () => false, share: vi.fn(() => Promise.resolve()) });
    expect(platform.canShareFile(file)).toBe(false);
  });

  test("is false where the browser has no way to ask", async () => {
    const platform = await load({});
    expect(platform.canShareFile(file)).toBe(false);
  });

  test("is false where asking throws", async () => {
    const platform = await load({
      canShare: () => {
        throw new TypeError("files are not supported (test)");
      },
      share: vi.fn(() => Promise.resolve()),
    });
    expect(platform.canShareFile(file)).toBe(false);
  });

  // "The Android app, which cannot use a browser download, offers Save alone."
  test("is false in the Android app, whatever its web view says", async () => {
    const platform = await load({ canShare: () => true, share: vi.fn(() => Promise.resolve()) }, true);
    expect(platform.canShareFile(file)).toBe(false);
  });
});

describe("shareFile", () => {
  test("hands the file to the share sheet and says it was shared", async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(() => Promise.resolve());
    const platform = await load({ canShare: () => true, share });

    await expect(platform.shareFile(file)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]?.[0]?.files).toEqual([file]);
  });

  // "Closing the share sheet is not an error and says nothing."
  test("says it was cancelled when the user closes the share sheet", async () => {
    const platform = await load({ canShare: () => true, share: () => Promise.reject(new DOMException("Share canceled (test)", "AbortError")) });
    await expect(platform.shareFile(file)).resolves.toBe("cancelled");
  });

  // "... or sharing fails for any reason but the user closing the share sheet": the screen falls
  // back to Save, so the failure must reach it.
  test.each([
    ["the browser refuses", new DOMException("Permission denied (test)", "NotAllowedError")],
    ["the data cannot be shared", new DOMException("Unsupported file (test)", "DataError")],
    ["anything else", new TypeError("broken (test)")],
  ])("fails when %s", async (_, error) => {
    const platform = await load({ canShare: () => true, share: () => Promise.reject(error) });
    await expect(platform.shareFile(file)).rejects.toBe(error);
  });
});
