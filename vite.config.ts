import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative paths, so the build runs at an origin's root or in a folder of it
  // (spec/platform.md, "Hosting and keys", "Any path works").
  base: "./",
  plugins: [
    react(),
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
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
