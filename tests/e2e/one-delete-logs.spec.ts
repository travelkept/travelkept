import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { cancelDelete, confirmDelete, deleteButton, deletedNote, expectNoLayerSteps, openDelete, photosLine, startChoosingAt } from "./delete-helpers";
import { chooseImport, emptyPanel, fixturePaths, sha256 } from "./import-helpers";
import { mapArea, pin, pinCard } from "./map-helpers";
import { cards, checkbox, choose, expectNotChoosing, installSaveControl, mergeTrip, oneMergeable, openMergeTrip, photoFiles, saved, startHeldExport, startMerging, tick, tripMenu as tripMenuButton, type MergeTrip } from "./merge-helpers";
import { tripHeading, listHeading, yuPin, filesOf, expectUnchanged, savedWithout, openFromList } from "./delete-logs-shared";

// Choosing logs from the cards and deleting them: spec/features/timeline.md, "Choosing logs"
// ("Starting", "Choosing"), "Deleting logs" ("What can be deleted", "Confirming", "What goes",
// "After"), "Layout" (the back button's layers: a delete's confirmation, then choosing), "Read-only
// view"; spec/trip-format.md, "Deleting photos"; spec/features/photo-import.md, "Duplicates" (a
// deleted photo imported again is new); spec/concepts.md, "Invariants". The trip is
// merge-helpers.ts's mergeTrip, a day in Shanghai; what the screens offer is in delete-helpers.ts.
// The rule's many cases are in src/domain/delete.test.ts, the words in src/ui/delete-words.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- What can be deleted.

test("'Delete' waits while no log is ticked", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await expect(deleteButton(page)).toBeDisabled();
  await tick(page, "y10");
  await expect(deleteButton(page)).toBeEnabled();
  await checkbox(page, "y10").click();
  await expect(deleteButton(page)).toBeDisabled();
});

// "'Delete 1 log?' when they hold no photos, with the line ... when they hold any".
test("asks 'Delete 1 log?' without the photos line for a log with no photos, and says '1 log deleted'", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "note");
  const dialog = await openDelete(page, "Delete 1 log?");
  await expect(dialog.getByText(photosLine, { exact: true })).toHaveCount(0);
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(logById(page, "note")).toHaveCount(0);
});

// "A pin card open for a place the delete removed closes."
test("asks 'Delete 1 log and 1 photo?', removes the emptied place, and closes its pin card", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "tea");
  await pin(page, "Teahouse").click();
  const card = pinCard(page, "Teahouse");
  await expect(card).toBeVisible();
  await expect(checkbox(page, "tea")).toBeChecked();

  const dialog = await openDelete(page, "Delete 1 log and 1 photo?");
  await expect(dialog.getByText(photosLine, { exact: true })).toBeVisible();
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(pin(page, "Teahouse")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await expect(mapArea(page).getByText("Teahouse")).toHaveCount(0);

  const trip = await savedWithout(page, "tea");
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund", "yu"]);
});

// "a place another log is still at stays".
test("keeps a place another log is still at", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "y14");
  const dialog = await openDelete(page, "Delete 1 log and 1 photo?");
  await confirmDelete(dialog).click();
  await expect(logById(page, "y14")).toHaveCount(0);
  await expect(yuPin(page)).toHaveCount(1);
  const trip = await savedWithout(page, "y14");
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund", "tea", "yu"]);
});

// "A save that fails shows the error and leaves the trip and the choice as they were."
test("a failed save shows the error and leaves the trip and the choice as they were", async ({ page }) => {
  await installSaveControl(page);
  await openMergeTrip(page);
  const filesBefore = await photoFiles(page);
  await choose(page, "y10", "tea");
  const dialog = await openDelete(page, "Delete 2 logs and 3 photos?");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await confirmDelete(dialog).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "tea")).toBeChecked();
  await expect(pin(page, "Teahouse")).toHaveCount(1);
  await expect(deletedNote(page, "2 logs deleted")).toHaveCount(0);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await expectUnchanged(page);
  expect(await photoFiles(page)).toEqual(filesBefore);
});

// "'Delete' waits ... while the trip has work running."
test("'Delete' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await expect(deleteButton(page)).toBeEnabled();
  await startHeldExport(page);
  await expect(deleteButton(page)).toBeDisabled();
  await expect(checkbox(page, "y10")).toBeChecked();
});

// "Delete applies it in one save of the trip, and waits while the trip has work running".
test("the dialog's Delete waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  const dialog = await openDelete(page, "Delete 1 log and 2 photos?");
  await expect(confirmDelete(dialog)).toBeEnabled();
  // The export is started from the trip menu under the dialog, as work already running would be.
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.getFile = () => new Promise<File>(() => undefined);
  });
  await tripMenuButton(page).dispatchEvent("click");
  await page.getByText("Export trip", { exact: true }).dispatchEvent("click");
  await expect(confirmDelete(dialog)).toBeDisabled();
  await expect(cancelDelete(dialog)).toBeEnabled();
  await expect(logById(page, "y10")).toHaveCount(1);
});

// "A trip with no log left shows what an empty trip shows."
test("deleting every log shows the empty trip", async ({ page }) => {
  await openMergeTrip(page, oneMergeable);
  await startChoosingAt(page, "note");
  await tick(page, "find");
  await tick(page, "y10");
  const dialog = await openDelete(page, "Delete 3 logs and 3 photos?");
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "3 logs deleted")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(emptyPanel(page)).toBeVisible();
  await expect.poll(async () => (await saved(page)).logs.length).toBe(0);
  expect((await saved(page)).photos).toEqual([]);
  await expect.poll(async () => (await photoFiles(page)).length).toBe(0);
});

test("the delete is kept after a reload, with the photos' files gone", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  const dialog = await openDelete(page, "Delete 1 log and 2 photos?");
  await confirmDelete(dialog).click();
  await savedWithout(page, "y10");

  await page.reload();
  await expect(tripHeading(page)).toBeVisible();
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length - 1);
  await expect(logById(page, "y10")).toHaveCount(0);
  expect(filesOf(await photoFiles(page), "a1", "a2")).toEqual([]);
  expect(await photoFiles(page)).toHaveLength(mergeTrip.photos.length - 2);
});

// "Layout": closed by a delete, choosing leaves no step behind.
test("after a delete, one back leaves the trip", async ({ page }) => {
  await openFromList(page);
  await choose(page, "y10");
  const dialog = await openDelete(page, "Delete 1 log and 2 photos?");
  await confirmDelete(dialog).click();
  await expectNotChoosing(page);
  await expectNoLayerSteps(page);
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// "A deleted photo is not remembered: importing it again brings it back as a new photo"
// (photo-import.md, "Duplicates"; concepts.md, "Invariants").
test("a deleted photo imported again comes back as a new photo", async ({ page }) => {
  const hash = sha256("gps-and-zone.jpg");
  const trip: MergeTrip = { ...mergeTrip, photos: mergeTrip.photos.map((p) => (p.id === "t1" ? { ...p, contentHash: hash } : p)) };
  await openMergeTrip(page, trip);
  await startChoosingAt(page, "tea");
  await confirmDelete(await openDelete(page, "Delete 1 log and 1 photo?")).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect.poll(async () => (await saved(page)).photos.some((p) => p.contentHash === hash)).toBe(false);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await saved(page)).photos.filter((p) => p.contentHash === hash).length).toBe(1);
  expect((await saved(page)).photos).toHaveLength(mergeTrip.photos.length);
});
