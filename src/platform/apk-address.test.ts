import { describe, expect, it } from "vitest";
import { installHint, apkAddress } from "./index";

// Where the Android app is downloaded: spec/platform.md, "Installing".
describe("apkAddress", () => {
  const apk = (owner: string, repo: string) => `https://github.com/${owner}/${repo}/releases/latest/download/TravelKept.apk`;

  it("is the repository's latest release on a GitHub Pages project site", () => {
    expect(apkAddress("https://alice.github.io/travelkept/")).toBe(apk("alice", "travelkept"));
    expect(apkAddress("https://alice.github.io/travelkept/?trip=abc#x")).toBe(apk("alice", "travelkept"));
    expect(apkAddress("https://alice.github.io/travelkept")).toBe(apk("alice", "travelkept"));
  });

  it("is the repository named like the site on a root GitHub Pages site", () => {
    expect(apkAddress("https://alice.github.io/")).toBe(apk("alice", "alice.github.io"));
    expect(apkAddress("https://alice.github.io/?trip=abc")).toBe(apk("alice", "alice.github.io"));
    expect(apkAddress("https://alice.github.io/index.html")).toBe(apk("alice", "alice.github.io"));
    expect(apkAddress("https://alice.github.io/travelkept/index.html")).toBe(apk("alice", "travelkept"));
  });

  it.each([
    ["a custom domain", "https://trips.example.com/app/"],
    ["localhost", "http://localhost:5173/"],
    ["plain http on github.io", "http://alice.github.io/travelkept/"],
    ["a lookalike host", "https://github.io.evil.com/travelkept/"],
    ["a nested host", "https://a.b.github.io/travelkept/"],
    ["no owner", "https://.github.io/travelkept/"],
    ["not an address", "not an address"],
    ["empty", ""],
  ])("is nothing on %s", (_, address) => {
    expect(apkAddress(address)).toBeUndefined();
  });
});

describe("installHint with the Android app", () => {
  const chrome = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
  const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  const linux = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const base = { standalone: false, canPrompt: false, maxTouchPoints: 5, apkUrl: "https://github.com/a/b/releases/latest/download/TravelKept.apk" };

  it("points an Android browser to the app, even when it offers its own prompt", () => {
    expect(installHint({ ...base, userAgent: chrome })).toBe("get-android-app");
    expect(installHint({ ...base, canPrompt: true, userAgent: chrome })).toBe("get-android-app");
  });

  it("says nothing inside the app or once installed", () => {
    expect(installHint({ ...base, userAgent: chrome, inApp: true })).toBeUndefined();
    expect(installHint({ ...base, canPrompt: true, userAgent: chrome, inApp: true })).toBeUndefined();
    expect(installHint({ ...base, userAgent: chrome, standalone: true })).toBeUndefined();
  });

  it("keeps today's behaviour with no known address, and off Android", () => {
    expect(installHint({ ...base, apkUrl: undefined, canPrompt: true, userAgent: chrome })).toBe("prompt");
    expect(installHint({ ...base, apkUrl: undefined, userAgent: chrome })).toBeUndefined();
    expect(installHint({ ...base, userAgent: iPhone })).toBe("share-to-home-screen");
    expect(installHint({ ...base, canPrompt: true, userAgent: linux })).toBe("prompt");
  });
});
