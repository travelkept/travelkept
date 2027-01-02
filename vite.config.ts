import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cspPlugin } from "./scripts/allowed-hosts.ts";
import { buildCommit } from "./scripts/build-commit.ts";
import { signInClientId } from "./scripts/sign-in-client.ts";

/** The app's version, whose one source is package.json (spec/platform.md, "Versions"). */
const version = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version;

/** The checkout's commit, or nothing where there is no git or no repository. */
function gitHead(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

export default defineConfig({
  // Relative paths, so the build runs at an origin's root or in a folder of it
  // (spec/platform.md, "Hosting and keys", "Any path works").
  base: "./",
  // The Google sign-in client, the one key the build bakes in (spec/platform.md, "Hosting and
  // keys"), and the app's version and the commit it is built from ("Versions"). Vite inlines every
  // entry here, so nothing else is added.
  define: {
    __SIGN_IN_CLIENT_ID__: JSON.stringify(signInClientId(process.env)),
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(buildCommit(process.env, gitHead)),
  },
  build: {
    // The licence of every bundled package, MapLibre GL JS's BSD notice among them, goes with
    // every copy of the build.
    license: { fileName: "licenses.md" },
  },
  // Workers as modules, so the HEIC decoder loads on demand in the photo worker too: the default
  // worker format would fold a dynamic import into the worker's one file.
  worker: { format: "es" },
  plugins: [
    react(),
    // The built page refuses any host not listed (spec/platform.md, "Where data goes").
    cspPlugin(),
    // The service worker that keeps every file of the build for offline use (spec/platform.md,
    // "Working offline"). The app registers it itself (src/platform/update.ts), so nothing is
    // injected, and keeps its own manifest in public/. A new version waits ("prompt") until the
    // user presses Reload. None in development.
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      strategies: "generateSW",
      workbox: {
        globPatterns: ["**/*"],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        // The map background already seen, kept up to a bounded amount so a trip viewed online
        // shows its map offline (spec/platform.md, "Working offline"), which OpenFreeMap's terms
        // allow (spec/features/map.md, "Map provider"). The style and its tile list change when
        // OpenFreeMap publishes new tiles, so they come from the network when it answers; tiles,
        // fonts and icons at an address never change, so a kept copy is used first.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/(styles\/[^/]+|planet)\/?$/,
            handler: "NetworkFirst",
            options: {
              cacheName: "map-style",
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\//,
            handler: "CacheFirst",
            options: {
              cacheName: "map-tiles",
              // NOTE: about 50 MB at a typical 10 kB a tile. Enough for a few trips' areas at the
              // zooms they were viewed at; raise it if trips viewed before a flight show gaps.
              expiration: { maxEntries: 5000, maxAgeSeconds: 60 * 60 * 24 * 90 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
