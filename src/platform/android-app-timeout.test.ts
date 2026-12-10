import { afterEach, expect, test, vi } from "vitest";

// An app that never answers the page's hello must not leave the import summary waiting: after 3
// seconds the page treats the device as one that hides photo locations (spec/platform.md, "The
// Android app").

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("resolves to lost-on-this-device when the app does not answer within 3 seconds", async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("TravelKeptAndroid", Object.assign(new EventTarget(), { postMessage: () => undefined }));
  const platform = await import("./index");
  let answer: string | undefined;
  void platform.photoLocations().then((a) => { answer = a; });

  await vi.advanceTimersByTimeAsync(2900);
  expect(answer).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(answer).toBe("lost-on-this-device");
});
