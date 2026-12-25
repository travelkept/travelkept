import { afterEach, beforeEach, expect, test, vi } from "vitest";

// "How does this platform sign in?": spec/platform.md, "The Android app", "Rules for the app".
// Google refuses its web sign-in inside the app's embedded page, so there the web's is not
// offered; in a browser it is. What a user sees of it is in
// tests/e2e/phone-android-sign-in.spec.ts.

type Platform = typeof import("./index");

async function load(withBridge: boolean): Promise<Platform> {
  vi.resetModules();
  vi.stubGlobal("window", globalThis);
  if (withBridge) {
    const posted: unknown[] = [];
    vi.stubGlobal("TravelKeptAndroid", Object.assign(new EventTarget(), { posted, postMessage: (m: unknown) => { posted.push(m); } }));
  }
  return import("./index");
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("signs in on the web in a browser", async () => {
  const platform = await load(false);
  expect(platform.howToSignIn()).toBe("web");
});

test("offers no web sign-in inside the Android app", async () => {
  const platform = await load(true);
  expect(platform.howToSignIn()).toBe("none");
});
