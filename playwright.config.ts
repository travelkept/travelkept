import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive the app with the demo trip, which development builds load
// (spec/implementation-guidelines.md, "Verification by running"). Screenshots land in test-results.
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: "npm run dev -- --port 5174 --strictPort",
    url: "http://localhost:5174",
    reuseExistingServer: !process.env.CI,
  },
  use: { baseURL: "http://localhost:5174" },
});
