import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { createTrip, createTripAndImport, fixturePaths, holdReads, installReadGate, releaseReads, storedTripIds, tripName } from "./import-helpers";

// The update notice: spec/platform.md, "Working offline", "When a new version arrives" and "Never
// cutting off work". The development build has no service worker, so "?update-ready" (development
// only, like "?demo") makes a stand-in report a new version right after the page loads. The real
// worker is tested on the built app (built-app.spec.ts).
test.use({ timezoneId: "Asia/Taipei" });

const readyText = "A new version is ready";
const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });
/** The notice: the nearest block holding both its text and its Reload button. */
const notice = (page: Page) =>
  page.getByText(readyText).locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]");
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

/** Expects the notice to be up with Reload pressable, and nothing about finishing first. */
async function expectReloadReady(page: Page) {
  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
  await expect(notice(page)).not.toContainText(/finish/i);
}

/** Expects Reload to be disabled, the notice saying to finish first. */
async function expectReloadHeld(page: Page) {
  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reloadButton(page)).toBeDisabled();
  await expect(notice(page)).toContainText(/finish/i);
}

test("says a new version is ready, with a Reload button", async ({ page }) => {
  await page.goto("/?update-ready");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();

  await expectReloadReady(page);
  await page.screenshot({ path: test.info().outputPath("update-notice.png"), animations: "disabled" });
});

test("reloads the page when Reload is pressed", async ({ page }) => {
  await page.goto("/?update-ready");
  await expectReloadReady(page);
  // A mark on this page's window: a reload gives a fresh window without it.
  await page.evaluate(() => Object.assign(window, { beforeReload: true }));

  const navigated = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await reloadButton(page).click();
  await navigated;

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { beforeReload?: boolean }).beforeReload)).toBeUndefined();
});

test("shows no notice when no new version is ready", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();

  await expect(page.getByText(readyText)).toHaveCount(0);
  await expect(reloadButton(page)).toHaveCount(0);
});

// "None in development, so nothing is served stale while working on the app."
test("registers no service worker in development", async ({ page }) => {
  await page.goto("/?update-ready");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  const registrations = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope));
  expect(registrations).toEqual([]);
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});

test("disables Reload while photos are being imported, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  await createTrip(page);
  // The address names the open trip (spec/features/trips.md, "Several trips"), so it opens again with the switch beside it.
  await page.goto(`/?update-ready&trip=${(await storedTripIds(page))[0] ?? "?"}`);
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expectReloadReady(page);

  await holdReads(page);
  await page.getByRole("button", { name: "Add to this trip" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  await (await chooser).setFiles(fixturePaths());

  await expectReloadHeld(page);
  await page.screenshot({ path: test.info().outputPath("update-notice-importing.png"), animations: "disabled" });

  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expectReloadReady(page);
});

test("disables Reload while a trip is being exported, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  await createTripAndImport(page);
  // The address names the open trip (spec/features/trips.md, "Several trips"), so it opens again with the switch beside it.
  await page.goto(`/?update-ready&trip=${(await storedTripIds(page))[0] ?? "?"}`);
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expectReloadReady(page);

  await holdReads(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();

  await expectReloadHeld(page);

  await releaseReads(page);
  await download;
  await expectReloadReady(page);
});

test("disables Reload while a trip is being imported, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  const trip = { schemaVersion: 1, trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" }, places: [], logs: [], photos: [] };
  const zip = test.info().outputPath("kyoto.zip");
  writeFileSync(zip, zipSync({ "kyoto/trip.json": strToU8(JSON.stringify(trip, null, 2)) }, { level: 0 }));
  await page.goto("/?update-ready");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expectReloadReady(page);

  await holdReads(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(zip);

  await expectReloadHeld(page);

  await releaseReads(page);
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expectReloadReady(page);
});
