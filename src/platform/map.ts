// What drawing the map needs from the environment (spec/features/map.md, "Map provider").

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
