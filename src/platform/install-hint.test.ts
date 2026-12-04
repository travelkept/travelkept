import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { installHint } from "./index";

// What the app says about installing, per browser: spec/platform.md, "Installing".
// The user agents are ones these browsers send.
const ua = {
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  windowsEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  linuxChrome: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  iPhoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iPhoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iPhoneFirefox: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  iPhoneEdge: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.2903.68 Mobile/15E148 Safari/605.1.15",
  iPadSafari: "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1",
  // iPadOS asks for desktop sites by default and then reports itself as a Mac.
  macSafari18: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  macSafari17: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
  macSafari26: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  macSafari16: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  macEdge: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macFirefox: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0",
  windowsFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
};

const env = (userAgent: string, over: Partial<Parameters<typeof installHint>[0]> = {}) => ({
  standalone: false,
  canPrompt: false,
  userAgent,
  maxTouchPoints: 0,
  ...over,
});

describe("installHint", () => {
  it("offers the browser's own prompt when it has one", () => {
    expect(installHint(env(ua.androidChrome, { canPrompt: true, maxTouchPoints: 5 }))).toBe("prompt");
    expect(installHint(env(ua.windowsEdge, { canPrompt: true }))).toBe("prompt");
    expect(installHint(env(ua.macChrome, { canPrompt: true }))).toBe("prompt");
  });

  it("says nothing once installed, even when the browser still offers its prompt", () => {
    expect(installHint(env(ua.androidChrome, { standalone: true, canPrompt: true, maxTouchPoints: 5 }))).toBeUndefined();
    expect(installHint(env(ua.iPhoneSafari, { standalone: true, maxTouchPoints: 5 }))).toBeUndefined();
    expect(installHint(env(ua.macSafari17, { standalone: true }))).toBeUndefined();
  });

  it.each([
    ["Safari on an iPhone", ua.iPhoneSafari],
    ["Chrome on an iPhone", ua.iPhoneChrome],
    ["Firefox on an iPhone", ua.iPhoneFirefox],
    ["Edge on an iPhone", ua.iPhoneEdge],
    ["Safari on an iPad that says so", ua.iPadSafari],
  ])("gives the home-screen steps in %s", (_, userAgent) => {
    expect(installHint(env(userAgent, { maxTouchPoints: 5 }))).toBe("share-to-home-screen");
  });

  it("gives the home-screen steps on an iPad reporting itself as a Mac, told apart by its touch screen", () => {
    expect(installHint(env(ua.macSafari18, { maxTouchPoints: 5 }))).toBe("share-to-home-screen");
  });

  it.each([
    ["17", ua.macSafari17],
    ["18", ua.macSafari18],
    ["26", ua.macSafari26],
  ])("gives the Dock steps in Safari %s on a Mac", (_, userAgent) => {
    expect(installHint(env(userAgent))).toBe("add-to-dock");
  });

  it.each([
    ["Safari 16 on a Mac, which cannot add to the Dock", ua.macSafari16],
    ["Chrome on a Mac not offering its prompt", ua.macChrome],
    ["Edge on a Mac not offering its prompt", ua.macEdge],
    ["Firefox on a Mac", ua.macFirefox],
    ["Firefox on Windows", ua.windowsFirefox],
    ["Firefox on Android", ua.androidFirefox],
    ["Chrome on Android not offering its prompt", ua.androidChrome],
    ["Chrome on Linux not offering its prompt", ua.linuxChrome],
    ["an unknown browser", "SomeBrowser/1.0"],
    ["an empty user agent", ""],
  ])("says nothing in %s", (_, userAgent) => {
    expect(installHint(env(userAgent))).toBeUndefined();
  });

  // "Installed means the app runs in its own window ... whatever the browser offers."
  it("says nothing when installed, whatever the browser", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...Object.values(ua)), fc.string()), fc.boolean(), fc.nat(10), (userAgent, canPrompt, maxTouchPoints) => {
        expect(installHint({ standalone: true, canPrompt, userAgent, maxTouchPoints })).toBeUndefined();
      }),
    );
  });

  it("offers the prompt whenever the browser has one and the app is not installed", () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...Object.values(ua)), fc.string()), fc.nat(10), (userAgent, maxTouchPoints) => {
        expect(installHint({ standalone: false, canPrompt: true, userAgent, maxTouchPoints })).toBe("prompt");
      }),
    );
  });
});
