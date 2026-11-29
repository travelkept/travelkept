import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the development build: "/" opens the browser's own storage, empty in each
// test, and "/?demo" the demo trip (spec/implementation-guidelines.md, "Verification by running").
// Screenshots land in test-results.
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  projects: [
    // both-*.spec.ts runs at either size: screens that are the same idea on a phone and a desktop.
    { name: "phone", testMatch: ["phone-*.spec.ts", "both-*.spec.ts"], use: { ...devices["Pixel 7"] } },
    { name: "desktop", testMatch: ["desktop-*.spec.ts", "both-*.spec.ts"], use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: "npm run dev -- --port 5174 --strictPort",
    url: "http://localhost:5174",
    reuseExistingServer: !process.env.CI,
  },
  use: { baseURL: "http://localhost:5174" },
});
