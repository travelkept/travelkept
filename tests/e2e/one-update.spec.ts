import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { createTripAndImport, holdReads, installReadGate, releaseReads, storedTripIds, tripName } from "./import-helpers";
import { readyText, reloadButton, expectReloadReady, expectReloadHeld } from "./update-shared";
import { openExportSheet, preview, sheetButton } from "./share-helpers";
import { choice, importFromList, kyoto, kyotoLater, seed, tripHeading, writeZip } from "./trip-list-shared";

// The update notice: spec/platform.md, "Working offline", "When a new version arrives" and "Never
// cutting off work". The development build has no service worker, so "?update-ready" (development
// only, like "?demo") makes a stand-in report a new version right after the page loads. The real
// worker is tested on the built app (built-app.spec.ts).
test.use({ timezoneId: "Asia/Taipei" });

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

test("disables Reload while a trip is being exported, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  await createTripAndImport(page);
  // The address names the open trip (spec/features/trips.md, "Several trips"), so it opens again with the switch beside it.
  await page.goto(`/?update-ready&trip=${(await storedTripIds(page))[0] ?? "?"}`);
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expectReloadReady(page);

  await openExportSheet(page);
  await holdReads(page);
  await sheetButton(page, "Export").click();

  await expectReloadHeld(page);

  await releaseReads(page);
  // Building the file is the work; a sheet with its file ready holds none (trips.md, "Exporting a trip").
  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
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

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(zip);
  await expect(preview(page)).toBeVisible();
  await holdReads(page);
  await preview(page).getByRole("button", { name: "Import", exact: true }).click();

  await expectReloadHeld(page);

  await releaseReads(page);
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expectReloadReady(page);
});

// spec/features/trips.md, "Exporting a trip": "Replacing and merging are work the update notice
// waits for, like importing."
test("disables Reload while a file is being merged into a trip, saying to finish first", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { kyoto });
  await page.goto("/?update-ready");
  await expectReloadReady(page);
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));
  const merge = choice(page).getByRole("button", { name: "Merge", exact: true });
  await expect(merge).toBeVisible();

  await holdReads(page);
  await merge.click();

  await expectReloadHeld(page);

  await releaseReads(page);
  await expect(tripHeading(page, "Kyoto again").or(tripHeading(page, "Kyoto weekend"))).toBeVisible();
  await expectReloadReady(page);
});
