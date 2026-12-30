import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { chooseImport, fixturePaths, holdReads, installReadGate, releaseReads, savedTrip, spots, tripName } from "./import-helpers";
import { pin } from "./map-helpers";
import { binLink } from "./recently-deleted-shared";
import { spotE, unnamed, track, keptLine, importSummary, historyDialog, keptItem, anyKeptItem, button, card, openTripMenu, closeTripMenu, importTrack, photoTrip, keptTrip, importBurst, keptFiles, openKeptDialog, refuseRemoves } from "./kept-history-shared";
import { saveFromSheet } from "./share-helpers";

// The part of an imported location history kept on this device for the trip, and later photo
// imports placing from it: spec/features/location-history.md, "What is kept" (shown in the trip
// menu, its dialog, Forget it, waiting while work runs, a kept part that cannot be read, not in
// the demo, deleting the trip) and "The result" (the kept line and Forget it);
// spec/features/photo-import.md, "After import" (the summary's row); spec/features/trips.md,
// "Deleting a trip" (the confirm's words); spec/trip-format.md, "Where the folders live" (beside
// the trips' folders, never in an export). The rules with many cases are in
// src/domain/kept-history.test.ts, src/storage/kept-history.test.ts and tests/run-kept-history.test.ts.
//
// The trip is four fixture photos with coordinates, imported on Thursday 1 October 2026 in
// Taipei: spot A at 10:00 and 10:10, spot B at 16:00 and 16:10. The GPX track, written here with
// made-up points, passes spot E around 15:00. The burst without coordinates at 15:00 and 15:04
// (no-gps-moved.jpg, no-gps-burst.jpg) is imported afterwards, so only the kept part can place it.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the history import's result, the dialog "Location history", says "Location history kept on
//   this device for 1 Oct" with a button "Forget it", which then reads "Location history forgotten.";
// - the trip menu ("Trip menu") has, after "Import location history…", an item "Location history:
//   1 Oct…" opening a dialog "Location history" with the words of "What is kept" and the buttons
//   "Forget it" and "Keep it"; "Location history: can't be read…" when it cannot be read, whose
//   dialog says "Couldn't read the location history kept on this device" with "View details",
//   "Forget it" and "Close";
// - a photo import's summary has "2 placed from location history" with "Placed where your history
//   says you were";
// - the Delete now confirm in Recently deleted says "the location history kept for it" when one
//   is kept, and never the Delete trip confirm, from the trip menu or the trip's row menu on the
//   list ("Menu for <trip>");
// - the history import's result says "Couldn't keep the location history on this device" with
//   "View details" when keeping failed, and "Couldn't read the location history kept on this
//   device" with "View details" and "Forget it" when the kept part cannot be read.
test.use({ timezoneId: "Asia/Taipei" });

// "Nothing new is kept when the file holds no position within the trip's span."
test("keeps nothing of a history from other dates", async ({ page }) => {
  await photoTrip(page);
  const september = track.replaceAll("2026-10-01", "2026-09-12").replaceAll("2026-10-08", "2026-09-13");

  const result = await importTrack(page, september);

  await expect(result).toContainText("No photo in this trip is waiting for a place.");
  await expect(result).not.toContainText("kept on this device");
  await expect(button(result, "Forget it")).toHaveCount(0);
  expect(await keptFiles(page)).toEqual({});
  await button(result, "Close").click();
  await openTripMenu(page);
  await expect(anyKeptItem(page)).toHaveCount(0);
});

// "Forget it ... A forget that fails says so, with the full error a click away, and the part stays kept."
test("says on the result when forgetting fails, with the error a click away, and keeps it", async ({ page }) => {
  await refuseRemoves(page);
  await photoTrip(page);
  const result = await importTrack(page);
  await expect(result).toContainText(keptLine);
  await page.evaluate(() => Object.assign(window, { failRemoves: true }));

  await button(result, "Forget it").click();

  const details = result.getByRole("button", { name: "View details" });
  await expect(details).toBeVisible();
  await expect(result).not.toContainText("Location history forgotten.");
  await details.click();
  await expect(page.getByText(/could not be removed \(test\)/)).toBeVisible();
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);
});

// photo-import.md, "The map shows the import": the places of the logs holding its new photos,
// "whether placed from their own coordinates, by estimate or from kept location history"; the first
// log in the frame becomes current.
test("frames the place the kept history gave the new photos, making its log current", async ({ page }) => {
  await keptTrip(page);
  await expect(pin(page, unnamed(spots.A))).toBeVisible();

  await importBurst(page);

  await expect(pin(page, unnamed(spotE))).toHaveAttribute("aria-current", "location");
});

// trip-format.md, "Where the folders live": in the app's storage on this device, so it outlasts the page.
test("is still kept after the app is opened again", async ({ page }) => {
  await keptTrip(page);

  await page.reload();
  await expect(card(page, "10:00").first()).toBeVisible();

  await openTripMenu(page);
  await expect(keptItem(page)).toBeVisible();
  await closeTripMenu(page);
  const summary = await importBurst(page);
  await expect(summary).toContainText("2 placed from location history");
});

// "Forget it ... waits while the trip has work running."
test("Forget it waits while the trip has work running", async ({ page }) => {
  await installReadGate(page);
  await keptTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["no-gps-moved.jpg", "no-gps-burst.jpg"]));
  await expect(page.getByRole("heading", { name: /^(Importing photos|Placing photos…)$/ })).toBeVisible();

  await openTripMenu(page);
  await expect(keptItem(page)).toBeVisible();
  // Either the item waits, or its dialog's Forget it does.
  if (await keptItem(page).isEnabled()) {
    await keptItem(page).click();
    await expect(button(historyDialog(page), "Forget it")).toBeDisabled();
    await button(historyDialog(page), "Keep it").click();
  } else {
    await expect(keptItem(page)).toBeDisabled();
    await closeTripMenu(page);
  }

  await releaseReads(page);
  await expect(importSummary(page)).toBeVisible({ timeout: 30_000 });
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);
  await button(importSummary(page), "Close").click();
  const dialog = await openKeptDialog(page);
  await expect(button(dialog, "Forget it")).toBeEnabled();
});

// "Neither the item nor the result's line is offered in the read-only view or the demo, where nothing is kept."
test("shows nothing kept in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTripMenu(page);
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  await expect(anyKeptItem(page)).toHaveCount(0);
  await expect(page.getByText(/^Location history: /)).toHaveCount(0);
});

test("the delete confirms of a trip with none kept do not mention it", async ({ page }) => {
  await photoTrip(page);
  await openTripMenu(page);
  await page.getByRole("button", { name: "Delete trip" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("It moves to Recently deleted on this device, where you can restore it for 30 days.");
  await expect(confirm).not.toContainText("location history");
  await button(confirm, "Delete").click();

  await binLink(page).click();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByRole("button", { name: "Delete now", exact: true }).click();
  const forGood = page.getByRole("dialog");
  await expect(forGood).toContainText("It is removed for good from this device. This cannot be undone.");
  await expect(forGood).not.toContainText("location history");
});

test("deleting from the row of a trip with none kept does not mention it", async ({ page }) => {
  await photoTrip(page);
  await page.goto("/");

  await page.getByRole("button", { name: `Menu for ${tripName}`, exact: true }).click();
  await page.getByRole("button", { name: "Delete trip", exact: true }).click();

  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("It moves to Recently deleted on this device, where you can restore it for 30 days.");
  await expect(confirm).not.toContainText("location history");
});

// "It is never ... in an exported archive."
test("an exported trip holds nothing of the kept history", async ({ page }) => {
  await keptTrip(page);

  await openTripMenu(page);
  await page.getByText("Export trip", { exact: true }).click();
  const saved = await saveFromSheet(page);
  const path = test.info().outputPath(saved.suggestedFilename());
  await saved.saveAs(path);

  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  const id = (await savedTrip(page)).tripJson.trip.id;
  expect(Object.keys(entries).filter((name) => !name.startsWith(`${id}/`))).toEqual([]);
  const text = Object.values(entries).map((bytes) => Buffer.from(bytes).toString("latin1")).join("\n");
  // Spot E is only in the kept part: no photo of the trip was placed there.
  expect(text).not.toContain(String(spotE.lng));
});
