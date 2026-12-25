import { expect, test, type Page } from "@playwright/test";
import { chooseImport, createTrip, fixturePaths, holdReads, installReadGate, releaseReads, storedTripIds, tripName } from "./import-helpers";
import { expectReloadReady, expectReloadHeld } from "./update-shared";

// The update notice: spec/platform.md, "Working offline", "When a new version arrives" and "Never
// cutting off work". The development build has no service worker, so "?update-ready" (development
// only, like "?demo") makes a stand-in report a new version right after the page loads. The real
// worker is tested on the built app (built-app.spec.ts).
test.use({ timezoneId: "Asia/Taipei" });
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

test("says a new version is ready, with a Reload button", async ({ page }) => {
  await page.goto("/?update-ready");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();

  await expectReloadReady(page);
  await page.screenshot({ path: test.info().outputPath("update-notice.png"), animations: "disabled" });
});

test("disables Reload while photos are being imported, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  await createTrip(page);
  // The address names the open trip (spec/features/trips.md, "Several trips"), so it opens again with the switch beside it.
  await page.goto(`/?update-ready&trip=${(await storedTripIds(page))[0] ?? "?"}`);
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expectReloadReady(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths());

  await expectReloadHeld(page);
  await page.screenshot({ path: test.info().outputPath("update-notice-importing.png"), animations: "disabled" });

  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expectReloadReady(page);
});
