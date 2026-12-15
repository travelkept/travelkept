// What drawing the map needs from the environment (spec/features/map.md, "Map provider").

/**
 * The map's name fields to label places with, in order, for a locale such as "zh-TW": the device's
 * language first, then the place's own name ("Labels in the device's language"). Chinese names
 * come in two scripts, so the locale's script is tried before Chinese in general.
 */
export function labelLanguages(locale: string): string[] {
  let language = "", script = "";
  try {
    const full = new Intl.Locale(locale).maximize();
    language = full.language;
    script = full.script ?? "";
  } catch {
    // A locale the browser cannot parse labels places in their own names only.
  }
  const chain = language === "zh" && script ? [`name:zh-${script}`, "name:zh"] : language ? [`name:${language}`] : [];
  return [...chain, "name"];
}

/** The device's language, as a locale such as "zh-TW". */
export function deviceLanguage(): string {
  return navigator.language;
}

let webgl: boolean | undefined;

/** Whether this browser can draw the map, which needs WebGL. */
export function canDrawMap(): boolean {
  if (webgl === undefined) {
    const canvas = document.createElement("canvas");
    webgl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) !== null;
  }
  return webgl;
}

/** Whether the device says it has a network, to tell a map that failed from one that is offline. */
export function isOnline(): boolean {
  return navigator.onLine;
}

/**
 * Calls `callback` each time the device comes back online, until the returned function is called.
 * Going offline says nothing: what is waiting for a network finds out when it next tries.
 */
export function onOnline(callback: () => void): () => void {
  window.addEventListener("online", callback);
  return () => { window.removeEventListener("online", callback); };
}
