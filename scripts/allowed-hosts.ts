// Where the user's data may go (spec/platform.md, "Where data goes"). This one list of hosts makes
// the built page's Content-Security-Policy (vite.config.ts), and the privacy check holds a whole
// session's requests to it. A new host is added here, or the browser refuses it.

import type { Plugin } from "vite";

export interface AllowedHost {
  host: string;
  /** The paths the app asks this host for, each a prefix. */
  paths: readonly string[];
  purpose: string;
  when: string;
  /** What kind of data it receives. */
  sends: string;
  /** What the CSP names, where that is narrower than the whole host. */
  source?: string;
}

export const allowedHosts: readonly AllowedHost[] = [
  {
    host: "tiles.openfreemap.org",
    // Any path: the style names its own tiles, fonts and icons.
    paths: ["/"],
    purpose: "the map's background",
    when: "always",
    sends: "the map area in view",
  },
  {
    host: "photon.komoot.io",
    paths: ["/api", "/reverse"],
    purpose: "place names",
    when: "when you look up a name",
    sends: "a place's coordinates, and the words you type when you search",
  },
  {
    host: "overpass-api.de",
    paths: ["/api/interpreter"],
    purpose: "points of interest",
    when: "when Photon fails or is busy",
    sends: "a place's coordinates",
  },
  {
    host: "accounts.google.com",
    paths: ["/gsi/client"],
    purpose: "Google's sign-in",
    when: "only if you sign in to sync",
    sends: "the app's sign-in client",
    source: "https://accounts.google.com/gsi/",
  },
  {
    host: "www.googleapis.com",
    paths: ["/oauth2/v3/userinfo", "/drive/v3/files", "/upload/drive/v3/files"],
    purpose: "your account's email, and sync to your Drive",
    when: "only if you sign in to sync",
    sends: "a sign-in token, and your trips to your own Drive",
  },
  {
    host: "oauth2.googleapis.com",
    paths: ["/tokeninfo"],
    purpose: "checking a sign-in in the Android app",
    when: "only if you sign in to sync",
    sends: "a sign-in token",
  },
];

/** Hosts the code names only in links the user opens, which the page never fetches, and where. */
export const linkOnlyHosts: readonly { host: string; files: readonly string[] }[] = [
  { host: "www.google.com", files: ["src/platform/map-link.ts"] },
  { host: "uri.amap.com", files: ["src/platform/map-link.ts"] },
  { host: "github.com", files: ["src/platform/install.ts"] },
  { host: "one.google.com", files: ["src/ui/account-words.ts"] },
  { host: "openfreemap.org", files: ["src/providers/base-map.ts"] },
  { host: "www.openmaptiles.org", files: ["src/providers/base-map.ts"] },
  { host: "www.openstreetmap.org", files: ["src/providers/base-map.ts"] },
];

/**
 * The Content-Security-Policy of the built page. No frame-ancestors or reporting: a meta tag, which
 * is all GitHub Pages allows, ignores them.
 */
export function cspContent(hosts: readonly AllowedHost[] = allowedHosts): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'wasm-unsafe-eval' is for the HEIC decoder, which is WebAssembly.
    "script-src": ["'self'", "'wasm-unsafe-eval'", "https://accounts.google.com/gsi/client"],
    // NOTE: 'unsafe-inline' allows inline styles, not scripts. The built app's specs need it
    // (tests/e2e/built-pin-card.spec.ts adds a style element to grow text); the app's own screens
    // passed without it. Styles can ask only the hosts below for anything, so it opens no new way out.
    "style-src": ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...hosts.map((h) => h.source ?? `https://${h.host}`)],
    // MapLibre starts its worker from a blob.
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["https://accounts.google.com/gsi/"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/**
 * Puts the CSP first in the built page's head, since it covers only what follows it. Not in
 * development, where Vite's reloading needs inline scripts and a WebSocket.
 */
export function cspPlugin(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: cspContent() }, injectTo: "head-prepend" },
    ],
  };
}
