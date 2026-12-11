// Installing the app and keeping its storage (spec/platform.md, "Installing").
import { inAndroidApp } from "./android-app";

/**
 * How the app can be installed here: the browser's own prompt, steps the user follows, or the
 * Android app's download.
 */
export type InstallHint = "prompt" | "share-to-home-screen" | "add-to-dock" | "get-android-app";

/** What deciding the hint needs from the environment, as plain values so it can be tested. */
export interface InstallEnv {
  /** Running in its own window: display mode standalone, or the iPhone's home-screen flag. */
  standalone: boolean;
  /** The browser has offered its install prompt and it is not used up. */
  canPrompt: boolean;
  userAgent: string;
  maxTouchPoints: number;
  /** The Android app's download address, when this site's address says where it is. */
  apkUrl?: string | undefined;
  /** The page runs inside the Android app, which is already the app. */
  inApp?: boolean;
}

const GITHUB_PAGES = ".github.io";

/**
 * Where the Android app is downloaded from, derived from the address the page is served at
 * (spec/platform.md, "Installing"): GitHub Pages serves `<owner>.github.io/<repo>/`, and the app is
 * that repository's latest release. A root site, `<owner>.github.io`, is the repository of that
 * name. Anywhere else the address says nothing, so there is none; this keeps a fork right without
 * configuration.
 */
export function apkAddress(pageAddress: string): string | undefined {
  let url: URL;
  try {
    url = new URL(pageAddress);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || !url.hostname.endsWith(GITHUB_PAGES)) return undefined;
  const owner = url.hostname.slice(0, -GITHUB_PAGES.length);
  if (owner === "" || owner.includes(".")) return undefined;
  // A file name such as a root site's "/index.html" is not a repository.
  const first = url.pathname.split("/")[1] ?? "";
  const repo = first !== "" && !(url.pathname === `/${first}` && first.includes(".")) ? first : `${owner}${GITHUB_PAGES}`;
  return `https://github.com/${owner}/${repo}/releases/latest/download/TravelKept.apk`;
}

/** How to install the app here, or undefined when it is installed or cannot be. */
export function installHint(env: InstallEnv): InstallHint | undefined {
  if (env.standalone || env.inApp) return undefined;
  // The phone uses the app only: it replaces Chrome's own install, which would keep photo locations out.
  if (env.apkUrl !== undefined && /Android/.test(env.userAgent)) return "get-android-app";
  if (env.canPrompt) return "prompt";
  // Every browser on an iPhone or iPad can add to the home screen through Share. An iPad asking
  // for desktop sites reports itself as a Mac, and a Mac has no touch screen, so touch tells them apart.
  const mac = env.userAgent.includes("Macintosh");
  if (/iPhone|iPad|iPod/.test(env.userAgent) || (mac && env.maxTouchPoints > 1)) return "share-to-home-screen";
  // Safari names its version in "Version/"; other browsers on a Mac name themselves too.
  const safariVersion = /Version\/(\d+)[\d.]* Safari\//.exec(env.userAgent)?.[1];
  const otherBrowser = /Chrome|Chromium|Edg|OPR|Firefox/.test(env.userAgent);
  if (mac && !otherBrowser && safariVersion !== undefined && Number(safariVersion) >= 17) return "add-to-dock";
  return undefined;
}

/** The browser's `beforeinstallprompt` event, which the DOM types do not have. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallPromptEvent | undefined;
let servedAt = "";
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

/**
 * Starts holding the browser's install offer. Called once at start, before anything renders,
 * since the browser can offer as soon as the page loads. `pageAddress` is where the site is
 * served, which says where the Android app is downloaded.
 */
export function watchInstallOffers(pageAddress: string): void {
  servedAt = pageAddress;
  window.addEventListener("beforeinstallprompt", (e) => {
    // Keeps the browser from showing its own banner, so the offer waits for the app's button.
    e.preventDefault();
    offer = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    offer = undefined;
    changed();
  });
}

/** Calls `listener` whenever the install hint may have changed; returns how to stop. */
export function onInstallChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** How to install the app here now. */
export function currentInstallHint(): InstallHint | undefined {
  const flagged = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return installHint({
    standalone: flagged || window.matchMedia("(display-mode: standalone)").matches,
    canPrompt: offer !== undefined,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    apkUrl: apkAddress(servedAt),
    inApp: inAndroidApp(),
  });
}

/** The Android app's download address for this site, if it has one. */
export function currentApkAddress(): string | undefined {
  return apkAddress(servedAt);
}

/**
 * Opens the browser's install prompt. An offer can be prompted only once, so it is dropped
 * whatever the user answers: accepted, the app is installed; declined, the button comes back
 * only when the browser offers again.
 */
export async function promptInstall(): Promise<void> {
  const shown = offer;
  if (!shown) return;
  offer = undefined;
  changed();
  await shown.prompt();
}

/**
 * Asks the browser to keep the app's storage unless it already does. The answer is not used:
 * nothing is shown either way. A browser without the request has nothing to ask.
 */
export async function keepStorage(): Promise<void> {
  // Typed as always there, but missing in older browsers.
  const storage = navigator.storage as StorageManager | undefined;
  if (typeof storage?.persist !== "function") return;
  if (await storage.persisted()) return;
  await storage.persist();
}
