// Installing the app and keeping its storage (spec/platform.md, "Installing").

/** How the app can be installed here: the browser's own prompt, or steps the user follows. */
export type InstallHint = "prompt" | "share-to-home-screen" | "add-to-dock";

/** What deciding the hint needs from the environment, as plain values so it can be tested. */
export interface InstallEnv {
  /** Running in its own window: display mode standalone, or the iPhone's home-screen flag. */
  standalone: boolean;
  /** The browser has offered its install prompt and it is not used up. */
  canPrompt: boolean;
  userAgent: string;
  maxTouchPoints: number;
}

/** How to install the app here, or undefined when it is installed or cannot be. */
export function installHint(env: InstallEnv): InstallHint | undefined {
  if (env.standalone) return undefined;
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
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

/**
 * Starts holding the browser's install offer. Called once at start, before anything renders,
 * since the browser can offer as soon as the page loads.
 */
export function watchInstallOffers(): void {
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
  });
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
