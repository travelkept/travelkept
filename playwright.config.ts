import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the development build: "/" opens the browser's own storage, empty in each
// test, and "/?demo" the demo trip (spec/implementation-guidelines.md, "Verification by running").
// built-*.spec.ts instead drives the production build, served from a folder as a hosted copy is
// (spec/platform.md, "Hosting and keys"). Screenshots land in test-results.
const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } };
const devURL = "http://localhost:5174";
const builtURL = "http://localhost:5175/travelkept/";

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: !!process.env.CI,
  // Every test runs on its own, in any worker and in any order, so CI's shards split the run by
  // test rather than by whole file and come out even. Each test opens its own browser context, with
  // storage empty, and no spec shares state between its tests.
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  projects: [
    // both-*.spec.ts runs at either size: screens that are the same idea on a phone and a desktop.
    // one-*.spec.ts holds behaviour the same at either size, so it runs once, at phone size
    // (spec/implementation-guidelines.md, "Verification by running").
    { name: "phone", testMatch: ["phone-*.spec.ts", "both-*.spec.ts", "one-*.spec.ts"], use: { ...devices["Pixel 7"], baseURL: devURL } },
    { name: "desktop", testMatch: ["desktop-*.spec.ts", "both-*.spec.ts"], use: { ...desktop, baseURL: devURL } },
    // The served build has no screen of its own, so one size is enough.
    { name: "built", testMatch: ["built-*.spec.ts"], use: { ...desktop, baseURL: builtURL } },
  ],
  webServer: [
    {
      // Mode "e2e" draws the map from the plain base map, so the tests need no network
      // (spec/implementation-guidelines.md, "End-to-end tests drive the built app with fake providers").
      command: "npm run dev -- --port 5174 --strictPort --mode e2e",
      url: devURL,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Built here and never reused, so a lone e2e run cannot test a stale build.
      command: "npm run build && npx vite preview --base /travelkept/ --port 5175 --strictPort",
      url: builtURL,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
