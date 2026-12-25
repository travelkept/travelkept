import { expect, test, type Locator, type Page } from "@playwright/test";
import { cancelDelete, confirmDelete, deleteDialog, deleteLogButton, deletedNote, expectNoLayerSteps, photosLine, redParts, removeButtons, removePhoto, undoButtons, undoRemove } from "./delete-helpers";
import { cancelButton, descriptionField, editButton, editTrip, firstPhotoTime, moveButton, moveDialog, openEdit, openEditTrip, openTodo, photoToggle, photoToggles, save, saveButton, saved, savedLog, surface, timeMayBeWrong, todoButton, todoHeading, utc, withLogs, type EditTrip } from "./edit-helpers";
import { fixturePaths, holdReads, installReadGate, releaseReads, sha256 } from "./import-helpers";
import { installSaveControl, mergeButton, openMergeTrip, photoFiles, reason, startMerging, tick } from "./merge-helpers";
import { card, cards, line, oneMarked, filesOf, mark } from "./remove-photos-shared";

// Removing photos in a log's edit form, and deleting a log from it: spec/features/timeline.md,
// "Editing a log" ("Photos": Move never leaves a log with no photos; "Removing photos"; "Adding
// photos": the rule counts only the photos not being removed), "Deleting logs" ("From the edit
// form", "After"), "Layout" (a delete's confirmation is a layer above the form; a form opened from
// the to-do list); spec/trip-format.md, "Deleting photos". The trip is edit-helpers.ts's editTrip,
// a day in Taipei: morning at the Temple holds 10:00 (photo 1), 10:10 (photo 2, estimated) and
// 10:20 (photo 3). What the screens offer is in delete-helpers.ts; the rule's many cases are in
// src/domain/edit.test.ts, "editLog removing photos", the words in src/ui/delete-words.test.ts.
test.use({ timezoneId: "Asia/Taipei" });
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));
const keepsOne = "A log keeps at least one photo.";
const onlyMarked = "The photo will be removed. The log stays, without photos.";

const addPhotoButton = (form: Locator) => form.getByRole("button", { name: "Add photo", exact: true });
const newTiles = (form: Locator) => form.getByRole("img", { name: /^New photo, / }).or(form.getByLabel(/^New photo, /));

/** Opens the picker from the form's "Add photo" and chooses `files` (fixture names) in it. */
async function addPhotos(page: Page, form: Locator, files: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await addPhotoButton(form).click();
  await (await chooser).setFiles(fixturePaths(files));
}

/** Whether photo `n`'s toggle can no longer be selected: gone, or disabled and not selected. */
const cannotSelect = async (toggle: Locator) =>
  (await toggle.count()) === 0 || ((await toggle.isDisabled()) && (await toggle.getAttribute("aria-pressed")) !== "true" && !(await toggle.isChecked().catch(() => false)));

test("Undo unmarks a photo, and nothing is removed", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await undoRemove(form, 1).click();

  await expect(undoButtons(form)).toHaveCount(0);
  await expect(removePhoto(form, 1)).toBeVisible();
  await expect(line(form, oneMarked)).toHaveCount(0);
  await save(form);
  await expect(card(page, "morning")).toContainText("3 photos");
  expect((await saved(page)).photos).toHaveLength(editTrip.photos.length);
});

test("the note counts the photos marked", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await expect(line(form, oneMarked)).toBeVisible();
  await mark(form, 3);
  await expect(line(form, "2 photos will be removed when you save.")).toBeVisible();
  await expect(line(form, oneMarked)).toHaveCount(0);
});

// "Cancel unmarks them."
test("Cancel unmarks every photo, and the form opens again with none marked", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await mark(form, 2);
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect(card(page, "morning")).toContainText("3 photos");
  expect(await saved(page)).toEqual(editTrip);

  const where = surface(page, "morning", "Temple");
  await editButton(where).click();
  await expect(saveButton(where)).toBeVisible();
  await expect(undoButtons(where)).toHaveCount(0);
  await expect(removeButtons(where)).toHaveCount(3);
});

// "it has no to-do reasons (a log written by hand is never marked)".
test("a log with no place left without photos leaves the to-do list", async ({ page }) => {
  await openEditTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 5");
  const form = await openEdit(page, "burst", "Note");
  await mark(form, 1);
  await mark(form, 2);
  await expect(line(form, "All 2 photos will be removed. The log stays, without photos.")).toBeVisible();
  await save(form);

  await expect(card(page, "burst")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 3");
  await expect.poll(async () => (await savedLog(page, "burst"))?.todo ?? []).toEqual([]);
  expect(await savedLog(page, "burst")).toMatchObject({ timeSetByUser: true, photosSetByUser: true });
});

// "no 'Use the first photo's time' (the form stops offering it once every photo is marked)".
test("'Use the first photo's time' is not offered once every photo is marked", async ({ page }) => {
  await openEditTrip(page, withLogs({ morning: { time: { instant: utc("09:30"), zone: "+08:00", zoneSource: "metadata" }, timeSetByUser: true } }));
  const form = await openEdit(page, "morning", "Temple");
  await expect(firstPhotoTime(form)).toBeVisible();
  await mark(form, 1);
  await mark(form, 2);
  await expect(firstPhotoTime(form)).toBeVisible();
  await mark(form, 3);
  await expect(firstPhotoTime(form)).toHaveCount(0);
  await undoRemove(form, 3).click();
  await expect(firstPhotoTime(form)).toBeVisible();
});

// "('The photo will be removed. The log stays, without photos.' for a log's only photo)".
test("with a log's only photo marked, the note says the photo will be removed and the log stays", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await mark(form, 1);
  await expect(line(form, onlyMarked)).toBeVisible();
  await expect(form.getByText(/^All \d+ photos? will be removed/)).toHaveCount(0);
  await undoRemove(form, 1).click();
  await expect(line(form, onlyMarked)).toHaveCount(0);
});

// "and it cannot be merged": a log emptied in the form is named as one with no photos.
test("a log left without photos cannot be merged: Merge names it as having no photos", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y12", "Yu Garden");
  await mark(form, 1);
  // Its only photo marked: "The photo will be removed. The log stays, without photos."
  await expect(line(form, onlyMarked)).toBeVisible();
  await save(form);
  await expect.poll(async () => (await saved(page)).photos.some((p) => p.logId === "y12")).toBe(false);

  await startMerging(page);
  await tick(page, "y11");
  await tick(page, "y12");
  await expect(reason(page, "Yu Garden at 12:00 has no photos")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

// ---- Removing and the other photo controls.

// "it cannot be selected (marking a selected photo unselects it)".
test("marking a selected photo unselects it, and a marked photo cannot be selected", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:10").click();
  await expect(moveButton(form)).toHaveText(/^Move 1 to/);

  await mark(form, 2);
  await expect(moveButton(form)).toHaveCount(0);
  await expect.poll(() => cannotSelect(photoToggle(form, "10:10")), { message: "the marked photo cannot be selected" }).toBe(true);
  // The others still can.
  await photoToggle(form, "10:20").click();
  await expect(moveButton(form)).toHaveText(/^Move 1 to/);
});

// "Moving never leaves a log with no photos: with all of its photos selected, or all of those not
// being removed, Move waits and says 'A log keeps at least one photo.'"
test("with every photo not marked selected, Move waits and says a log keeps at least one photo", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await photoToggle(form, "10:10").click();
  await photoToggle(form, "10:20").click();

  await expect(moveButton(form)).toBeDisabled();
  await expect(form).toContainText(keepsOne);
  await undoRemove(form, 1).click();
  await expect(moveButton(form)).toBeEnabled();
  await expect(form).not.toContainText(keepsOne);
});

// "Once photos are moved in the form, the × of the last photo left waits, as moving never leaves a
// log with no photos; Cancel undoes the move."
test("after a move in the form, the last photo left cannot be marked, and Cancel brings its × back", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:10").click();
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 2).getByRole("button", { name: /^A new log at Temple/ }).click();
  await expect(moveDialog(page, 2)).toHaveCount(0);

  await expect(photoToggles(form)).toHaveCount(1);
  await expect(removeButtons(form)).toHaveCount(1);
  await expect(removeButtons(form).first()).toBeDisabled();
  await removeButtons(form).first().click({ force: true });
  await expect(undoButtons(form)).toHaveCount(0);

  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  expect(await saved(page)).toEqual(editTrip);
  await editButton(form).click();
  await expect(saveButton(form)).toBeVisible();
  await expect(removeButtons(form)).toHaveCount(3);
  for (const n of [1, 2, 3]) await expect(removePhoto(form, n)).toBeEnabled();
});

// The same rule with two photos left after a move: marking one leaves the other the last.
test("after a move leaves two photos, marking one makes the other's × wait, and Undo frees it", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log at Temple/ }).click();
  await expect(photoToggles(form)).toHaveCount(2);
  await expect(removeButtons(form)).toHaveCount(2);
  await expect(removePhoto(form, 1)).toBeEnabled();
  await expect(removePhoto(form, 2)).toBeEnabled();

  await mark(form, 2);
  await expect(removePhoto(form, 1)).toBeDisabled();
  await expect(line(form, oneMarked)).toBeVisible();
  await undoRemove(form, 2).click();
  await expect(removePhoto(form, 1)).toBeEnabled();
});

// "Cancel unmarks them" and "Discard your changes?" (Editing a log): a marked photo is a change.
test("back on a form whose only change is a marked photo asks to discard it", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 2);
  await page.goBack();
  const ask = discardDialog(page);
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(undoRemove(form, 2)).toBeVisible();

  await page.goBack();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(saveButton(form)).toHaveCount(0);
  expect(await saved(page)).toEqual(editTrip);
});

// "Removing photos": Save removes them "as deleting a log removes its photos", whose "save that
// fails shows the error and leaves the trip ... as they were"; trip-format.md, "Deleting photos":
// trip.json is saved first, then the files are removed.
test("a failed save after marking photos keeps the form, its marks and the photos' files", async ({ page }) => {
  await installSaveControl(page);
  await openEditTrip(page);
  const filesBefore = await photoFiles(page);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await mark(form, 3);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await saveButton(form).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(saveButton(form)).toBeVisible();
  await expect(undoRemove(form, 1)).toBeVisible();
  await expect(undoRemove(form, 3)).toBeVisible();
  await expect(line(form, "2 photos will be removed when you save.")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  expect(await saved(page)).toEqual(editTrip);
  await page.waitForTimeout(500);
  expect(await photoFiles(page)).toEqual(filesBefore);

  // Saved again, it goes through.
  await save(form);
  await expect(card(page, "morning")).toContainText("1 photo");
  await expect.poll(async () => filesOf(await photoFiles(page), editTrip, "m1", "m3")).toEqual([]);
});

// "A new photo has no ×, as it cannot be taken out on its own."
test("a photo being added has no ×", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTiles(form)).toHaveCount(1);
  await expect(removeButtons(form)).toHaveCount(1);
  await expect(removePhoto(form, 1)).toBeVisible();
  expect(await photoToggles(form).count()).toBe(1);
});

// "With every photo marked and photos being added, the note says '2 photos will be removed when
// you save.' as for some"; the time follows the earliest photo left, the one added included.
test("with every photo marked and a photo added, the note counts them, and the log keeps the new photo", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await mark(form, 1);
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTiles(form)).toHaveCount(1);
  await expect(line(form, oneMarked)).toBeVisible();
  await expect(form.getByText("The log stays, without photos.", { exact: false })).toHaveCount(0);
  await save(form);

  await expect(card(page, "lunch")).toContainText("1 photo");
  await expect(card(page, "lunch")).toContainText("10:10");
  await expect.poll(async () => (await saved(page)).photos.some((p) => p.id === "l1")).toBe(false);
  const lunch = await savedLog(page, "lunch");
  expect(lunch?.time.instant).toBe(utc("10:10"));
  expect(lunch?.timeSetByUser).toBeUndefined();
});

// "Adding a photo that is in this log and marked to be removed unmarks it."
test("adding a photo that is in the log and marked unmarks it", async ({ page }) => {
  const trip: EditTrip = { ...editTrip, photos: editTrip.photos.map((p) => (p.id === "m1" ? { ...p, contentHash: sha256("gps-and-zone.jpg") } : p)) };
  await openEditTrip(page, trip);
  const form = await openEdit(page, "morning", "Temple");
  await mark(form, 1);
  await addPhotos(page, form, ["gps-and-zone.jpg"]);

  await expect(undoButtons(form)).toHaveCount(0);
  await expect(removePhoto(form, 1)).toBeVisible();
  await expect(line(form, oneMarked)).toHaveCount(0);
  await save(form);
  await expect(card(page, "morning")).toContainText("3 photos");
  expect((await saved(page)).photos.some((p) => p.id === "m1")).toBe(true);
});

// ---- "Delete log" in the form: "a red text button at the foot of a log's edit form, above Cancel
// and Save, opens the same dialog for that log, counting the photos it has as saved".

test("'Delete log' asks with the photos as saved, Cancel goes back to the form as it was, and Delete drops the log with the form's changes", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await expect(deleteLogButton(form)).toBeEnabled();
  // "a red text button": red words, no red fill.
  expect(await redParts(deleteLogButton(form)), "a red text button").toMatchObject({ text: true, background: false });

  // "and not for the form's changes".
  await descriptionField(form).fill("Typed before");
  await mark(form, 1);
  await deleteLogButton(form).click();
  const dialog = deleteDialog(page, "Delete 1 log and 3 photos?");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(photosLine, { exact: true })).toBeVisible();

  await cancelDelete(dialog).click();
  await expect(dialog).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Typed before");
  await expect(undoRemove(form, 1)).toBeVisible();

  await deleteLogButton(form).click();
  await confirmDelete(dialog).click();
  await expect(dialog).toHaveCount(0);
  // "choosing or the form ends (on a phone with its sheet, so the row of cards is in view)".
  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(card(page, "morning")).toHaveCount(0);
  await expect(cards(page).first()).toBeInViewport();

  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "morning")).toBe(false);
  const trip = await saved(page);
  expect(trip.photos.some((p) => p.logId === "morning")).toBe(false);
  // The note at the Temple is still there, so the Temple stays.
  expect(trip.places.map((p) => p.id)).toContain("temple");
  expect(trip.logs.some((l) => l.description === "Typed before")).toBe(false);
});

test("'Delete log' on a log written by hand asks 'Delete 1 log?' without the photos line", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "note", "Temple");
  await deleteLogButton(form).click();
  const dialog = deleteDialog(page, "Delete 1 log?");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(photosLine, { exact: true })).toHaveCount(0);
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(card(page, "note")).toHaveCount(0);
});

// "counting the photos it has as saved": a photo being added is not counted, and goes with the log.
test("'Delete log' counts only the saved photos, not one being added, and the added one goes too", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTiles(form)).toHaveCount(1);
  await deleteLogButton(form).click();
  const dialog = deleteDialog(page, "Delete 1 log and 1 photo?");
  await expect(dialog).toBeVisible();
  await expect(deleteDialog(page, "Delete 1 log and 2 photos?")).toHaveCount(0);
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(card(page, "lunch")).toHaveCount(0);

  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "lunch")).toBe(false);
  const trip = await saved(page);
  expect(trip.photos.map((p) => p.id).sort()).toEqual(editTrip.photos.filter((p) => p.id !== "l1").map((p) => p.id).sort());
  expect(trip.photos.some((p) => p.contentHash === sha256("visit-a-second.jpg"))).toBe(false);
});

// "It waits ... while the form saves".
test("'Delete log' waits while the form saves", async ({ page }) => {
  await installSaveControl(page);
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await descriptionField(form).fill("Noodles");
  await expect(deleteLogButton(form)).toBeEnabled();
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await saveButton(form).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await expect(deleteLogButton(form)).toBeDisabled();
  await deleteLogButton(form).click({ force: true });
  await expect(deleteDialog(page, "Delete 1 log and 1 photo?")).toHaveCount(0);

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "lunch"))?.description).toBe("Noodles");
});

// "It waits ... while photos being added are read".
test("'Delete log' waits while photos being added are read", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await holdReads(page);
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(deleteLogButton(form)).toBeDisabled();
  await releaseReads(page);
  await expect(newTiles(form)).toHaveCount(1);
  await expect(deleteLogButton(form)).toBeEnabled();
});

// "Layout": a form opened from the to-do list returns to it on back, but "Closed any other way
// (... a merge or a delete confirmed) it shows the trip as before, and the list's step goes with it."
test("after deleting a log from a form opened from the to-do list, one back leaves the trip", async ({ page }) => {
  await openEditTrip(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: editTrip.trip.name }).getByText(editTrip.trip.name, { exact: true }).click();
  await expect(page.getByRole("heading", { name: editTrip.trip.name, exact: true })).toBeVisible();
  await openTodo(page);
  await timeMayBeWrong(page).getByRole("button", { name: "Edit time", exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);

  await deleteLogButton(page.locator("body")).click();
  const dialog = deleteDialog(page, "Delete 1 log and 1 photo?");
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(card(page, "filetime")).toHaveCount(0);
  await expect(todoHeading(page)).toHaveCount(0);
  await expectNoLayerSteps(page);

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
});
