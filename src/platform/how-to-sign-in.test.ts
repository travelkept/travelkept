import { afterEach, beforeEach, expect, test, vi } from "vitest";

// "How does this platform sign in?": spec/platform.md, "The Android app" ("Google sign-in for
// Drive", "Rules for the app"); spec/features/sync.md, "Signing in". Google refuses its web
// sign-in inside the app's embedded page, so there the app signs in with Android's own Google
// authorization, when its bridge says it can (`signIn: true` in its hello reply). A phone without
// Google Play services (`signIn: false`) offers none. An app installed before the capability
// existed says nothing of it, and is told to update. In a browser, the web's sign-in. What a user
// sees of it is in tests/e2e/phone-android-sign-in.spec.ts.

type Platform = typeof import("./index");

/** A stand-in for the app's bridge that answers hello, with `signIn` as given, or without it when undefined. */
function bridge(signIn: boolean | undefined) {
  const target = new EventTarget();
  return Object.assign(target, {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(data: unknown) {
      if (typeof data !== "string") return;
      const message = JSON.parse(data) as { type?: string };
      if (message.type !== "hello") return;
      const reply: Record<string, unknown> = { type: "photo-access", state: "granted", arrayBuffers: true };
      if (signIn !== undefined) reply.signIn = signIn;
      setTimeout(() => {
        const event = new MessageEvent("message", { data: JSON.stringify(reply) });
        this.onmessage?.(event);
        target.dispatchEvent(event);
      }, 0);
    },
  });
}

async function load(withBridge: false | { signIn: boolean | undefined }): Promise<Platform> {
  vi.resetModules();
  vi.stubGlobal("window", globalThis);
  if (withBridge) vi.stubGlobal("TravelKeptAndroid", bridge(withBridge.signIn));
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
  await expect(platform.howToSignIn()).resolves.toBe("web");
});

test("signs in through the app when its bridge says it can", async () => {
  const platform = await load({ signIn: true });
  await expect(platform.howToSignIn()).resolves.toBe("app");
});

// "Where sign-in cannot work, it is not offered: in the Android app on a phone without Google
// Play services."
test("offers no sign-in in the app on a phone without Google Play services", async () => {
  const platform = await load({ signIn: false });
  await expect(platform.howToSignIn()).resolves.toBe("none");
});

// An app installed before this release reports no `signIn` at all: the user is told to update it.
test("asks for the latest app when the app's bridge says nothing of sign-in", async () => {
  const platform = await load({ signIn: undefined });
  await expect(platform.howToSignIn()).resolves.toBe("update-app");
});

test("never offers the web's sign-in inside the app, whatever its bridge says", async () => {
  for (const signIn of [true, false, undefined]) {
    const platform = await load({ signIn });
    await expect(platform.howToSignIn()).resolves.not.toBe("web");
  }
});
