import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

// A browser without file storage for the site, as some private windows are: the app says so
// instead of accepting work it would lose on reload.
test("says it cannot keep trips when the browser has no file storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "storage", { value: undefined });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This browser can't keep your trips" })).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("no-storage.png"), animations: "disabled" });
});

// spec/implementation-guidelines.md, "Errors": storage that exists but fails is an error, shown as
// itself and copyable, not covered by the "can't keep your trips" message.
test("shows the real error when the browser's storage fails to open, ready to copy", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    navigator.storage.getDirectory = () => Promise.reject(new DOMException("The operation is insecure.", "SecurityError"));
  });
  await page.goto("/");

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't open this device's storage: SecurityError: The operation is insecure.");
  await expect(page.getByText("This browser can't keep your trips")).toHaveCount(0);
  await notice.getByRole("button", { name: "Copy error" }).click();
  await expect(notice.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("SecurityError");
  // The copied error names the app's version (spec/platform.md, "Versions").
  expect(copied).toContain(`Version: TravelKept ${version}`);
  await page.screenshot({ path: test.info().outputPath("storage-error.png"), animations: "disabled" });
});
