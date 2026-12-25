import { expect, test, type Page } from "@playwright/test";
import { kyotoAndTokyo, openAddPlace, panel, placeField } from "./add-place-helpers";
import { dragEvent, dragOver, dropFiles, dropOverlay, filesToDrop } from "./drop-helpers";
import {
  addControl, chooseImport, createTrip, emptyPanel, fixturePaths, holdReads, installReadGate, progressSeen, releaseReads, savedTrip, watchProgress,
} from "./import-helpers";
import { mapArea } from "./map-helpers";
import { openTrip, summary, cards, dropOnMap } from "./drop-photos-shared";

// Dragging photos onto the trip screen: spec/features/photo-import.md, "Choosing photos" (anywhere
// on the screen, the overlay, what is skipped and counted, when a drop does nothing and never
// reaches the browser) and "After import" (the summary's count of files skipped). Dropping works
// whichever arrangement the window shows, so every case runs at both sizes. Folders cannot be
// built in a page, so their walk is unit-tested in src/ui/dropped-files.test.ts; the signatures
// that tell a photo from another file are unit-tested in src/providers/photo-reader.test.ts.
//
// The summary's line for skipped files reads "1 file skipped: not a photo" and "2 files skipped:
// not photos".
test.use({ timezoneId: "Asia/Taipei" });
/** Waits long enough for an import that was going to start to have shown itself. */
const settle = (page: Page) => page.waitForTimeout(1000);
/** Fixtures placed from their own coordinates: log A at 10:00 and 10:10, log B at 16:00 and 16:10. */
const twoVisits = ["gps-and-zone.jpg", "visit-a-second.jpg", "large.jpg", "rotated.jpg"];

// ---- A drop imports, anywhere on the screen.

test("imports photos dropped on an empty trip's map, as Import photos would", async ({ page }) => {
  await createTrip(page);
  await watchProgress(page);

  const cancelled = await dropFiles(page, mapArea(page), twoVisits);

  expect(cancelled, "the browser never opens the dropped files itself").toEqual({ over: true, drop: true });
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(summary(page)).toHaveAccessibleName("4 photos imported");
  await expect(summary(page)).toContainText("4 on the map");
  await expect(summary(page)).not.toContainText("skipped");
  await expect(dropOverlay(page)).toBeHidden();
  const counts = await progressSeen(page);
  expect(counts.length, "the import showed its progress").toBeGreaterThan(0);
  expect(counts.every((p) => p.endsWith(" of 4"))).toBe(true);
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(emptyPanel(page)).toHaveCount(0);
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(4);
});

test("skips every dropped file that is not a photo, a video among them, saying how many", async ({ page }) => {
  await createTrip(page);

  await dropOnMap(page, ["gps-and-zone.jpg", "notes.txt", "clip.mp4"]);

  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
  await expect(summary(page)).toContainText("2 files skipped: not photos");
  await expect(summary(page)).not.toContainText("Not imported");
  await summary(page).getByRole("button", { name: "Close" }).click();
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(1);
});

test("skips files that are not photos chosen in the picker too, saying how many", async ({ page }) => {
  await createTrip(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "notes.txt", "clip.mp4"]));

  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
  await expect(summary(page)).toContainText("2 files skipped: not photos");
});

test("imports a dropped photo with no type and no extension, told by its signature", async ({ page }) => {
  await createTrip(page);

  await dropOnMap(page, ["photo-without-extension"]);

  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
  await expect(summary(page)).toContainText("1 on the map");
  await expect(summary(page)).not.toContainText("skipped");
});

// A HEIC with no type is still a photo by its signature, and imported like any other
// (spec/features/photo-import.md, "Choosing photos", "Reading metadata"): never skipped.
test("imports a dropped HEIC with no type, told by its signature", async ({ page }) => {
  await createTrip(page);

  await dropOnMap(page, ["gps-and-zone.jpg", "iphone.heic"]);

  await expect(summary(page)).toHaveAccessibleName("2 photos imported", { timeout: 30_000 });
  await expect(summary(page)).toContainText("2 on the map");
  await expect(summary(page)).not.toContainText("Not imported");
  await expect(summary(page)).not.toContainText("skipped");
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(2);
});

// ---- When a drop does nothing: "while the trip has work running, while 'Add a place' or a dialog
// ... is open, and where nothing can be saved ... A drop it ignores never reaches the browser."

test("ignores a drop while Add a place is open, keeping what was typed in it", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await placeField(page).fill("清水");
  const url = page.url();
  const transfer = await filesToDrop(page, ["gps-and-zone.jpg"]);

  const over = await dragOver(placeField(page), transfer);
  await expect(dropOverlay(page)).toBeHidden();
  const drop = await dragEvent(placeField(page), "drop", transfer);

  expect({ over: over.over, drop }, "the browser never opens the dropped file itself").toEqual({ over: true, drop: true });
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await expect(placeField(page)).toHaveValue("清水");
  expect(page.url()).toBe(url);
  expect((await savedTrip(page)).tripJson.logs).toHaveLength(kyotoAndTokyo.logs.length);
});

test("ignores a drop while an import runs, importing only what was chosen first", async ({ page }) => {
  await installReadGate(page);
  await createTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  const transfer = await filesToDrop(page, ["large.jpg"]);

  const over = await dragOver(mapArea(page), transfer);
  await expect(dropOverlay(page)).toBeHidden();
  const drop = await dragEvent(mapArea(page), "drop", transfer);
  expect({ over: over.over, drop }).toEqual({ over: true, drop: true });

  await releaseReads(page);
  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
  await summary(page).getByRole("button", { name: "Close" }).click();
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(1);
});

test("ignores a drop while the import's summary is open", async ({ page }) => {
  await createTrip(page);
  await dropOnMap(page, ["gps-and-zone.jpg"]);
  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });

  const cancelled = await dropFiles(page, summary(page), ["large.jpg"]);

  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await settle(page);
  await expect(summary(page)).toHaveAccessibleName("1 photo imported");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(1);
});

test("ignores a drop while the delete confirm is open", async ({ page }) => {
  await openTrip(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByRole("button", { name: "Delete trip" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();

  const cancelled = await dropFiles(page, confirm, ["gps-and-zone.jpg"]);

  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  await expect(confirm).toBeVisible();
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(0);
});

// A file dropped where the app takes none must not make the browser open it and leave the app.
test("cancels a drop on the trip list, importing nothing and showing no overlay", async ({ page }) => {
  await createTrip(page);
  await page.getByRole("button", { name: "Back to trips" }).click();
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();

  const cancelled = await dropFiles(page, page.locator("body"), ["gps-and-zone.jpg"]);

  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  expect((await savedTrip(page)).tripJson.photos).toHaveLength(0);
});

test("ignores a drop in the demo, where nothing can be saved, without letting the browser open it", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]").first()).toBeVisible();
  const before = await cards(page).count();

  const cancelled = await dropFiles(page, mapArea(page), ["gps-and-zone.jpg"]);

  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await settle(page);
  await expect(summary(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(before);
  await expect(addControl(page)).toHaveCount(0);
});
