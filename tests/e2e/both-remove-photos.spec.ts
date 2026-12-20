import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import {
  cancelDelete, confirmDelete, deleteDialog, deleteLogButton, deletedNote, isRed, markedPicture, photosLine, removeButtons, removePhoto, undoButtons, undoRemove,
} from "./delete-helpers";
import {
  cancelButton, descriptionField, editButton, editTrip, firstPhotoTime, moveButton, onPhone, openEdit, openEditTrip, openTodo, photoToggle, photoToggles, save, saveButton, saved, savedLog,
  shot, surface, timeMayBeWrong, todoButton, todoHeading, utc, withLogs, type EditPhoto, type EditTrip,
} from "./edit-helpers";
import { fixturePaths, holdReads, installReadGate, releaseReads, sha256 } from "./import-helpers";
import { isDimmed, mergeButton, openMergeTrip, photoFiles, reason, startHeldExport, startMerging, tick } from "./merge-helpers";

// Removing photos in a log's edit form, and deleting a log from it: spec/features/timeline.md,
// "Editing a log" ("Photos": Move never leaves a log with no photos; "Removing photos"; "Adding
// photos": the rule counts only the photos not being removed), "Deleting logs" ("From the edit
// form", "After"), "Layout" (a delete's confirmation is a layer above the form; a form opened from
// the to-do list); spec/trip-format.md, "Deleting photos". The trip is edit-helpers.ts's editTrip,
// a day in Taipei: morning at the Temple holds 10:00 (photo 1), 10:10 (photo 2, estimated) and
// 10:20 (photo 3). What the screens offer is in delete-helpers.ts; the rule's many cases are in
// src/domain/edit.test.ts, "editLog removing photos", the words in src/ui/delete-words.test.ts.
test.use({ timezoneId: "Asia/Taipei" });

const card = logById;
const cards = (page: Page) => page.locator("[data-log-id]");
const line = (where: Locator, text: string) => where.getByText(text, { exact: true });
const oneMarked = "1 photo will be removed when you save.";
const allThreeMarked = "All 3 photos will be removed. The log stays, without photos.";
const keepsOne = "A log keeps at least one photo.";

/** The names of the photo files of these photos of `trip`, found by their hash. */
const filesOf = (files: string[], trip: { photos: EditPhoto[] }, ...photoIds: string[]) =>
  files.filter((name) => photoIds.some((id) => name.includes((trip.photos.find((p) => p.id === id)?.contentHash ?? "-").slice(0, 12))));

const addPhotoButton = (form: Locator) => form.getByRole("button", { name: "Add photo", exact: true });
const newTiles = (form: Locator) => form.getByRole("img", { name: /^New photo, / }).or(form.getByLabel(/^New photo, /));

/** Opens the picker from the form's "Add photo" and chooses `files` (fixture names) in it. */
async function addPhotos(page: Page, form: Locator, files: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await addPhotoButton(form).click();
  await (await chooser).setFiles(fixturePaths(files));
}

/** Marks photo `n` to be removed, and checks it is marked. */
async function mark(form: Locator, n: number): Promise<void> {
  await removePhoto(form, n).click();
  await expect(undoRemove(form, n)).toBeVisible();
}

/** Whether photo `n`'s toggle can no longer be selected: gone, or disabled and not selected. */
const cannotSelect = async (toggle: Locator) =>
  (await toggle.count()) === 0 || ((await toggle.isDisabled()) && (await toggle.getAttribute("aria-pressed")) !== "true" && !(await toggle.isChecked().catch(() => false)));

// ---- Removing photos, with the screenshots.

test("marks a photo to be removed, dimmed with Undo on it, and Save takes it out of the trip", async ({ page }) => {
  await openEditTrip(page);
  const filesBefore = await photoFiles(page);
  const form = await openEdit(page, "morning", "Temple");
  await expect(removeButtons(form)).toHaveCount(3);

  await mark(form, 2);
  await expect.poll(() => isDimmed(markedPicture(form, 2)), { message: "the marked photo is dimmed" }).toBe(true);
  await expect(removePhoto(form, 2)).toHaveCount(0);
  await expect(line(form, oneMarked)).toBeVisible();
  // Nothing goes until Save.
  expect((await saved(page)).photos.filter((p) => p.logId === "morning")).toHaveLength(3);
  await shot(page, "remove-photo-marked.png");
  await save(form);

  await expect(card(page, "morning")).toContainText("2 photos");
  await expect(card(page, "morning")).toContainText("10:00 – 10:20");
  await expect(cards(page)).toHaveCount(editTrip.logs.length);
  await expect.poll(async () => (await saved(page)).photos.some((p) => p.id === "m2")).toBe(false);
  const trip = await saved(page);
  expect(trip.photos).toHaveLength(editTrip.photos.length - 1);
  expect(trip.logs.find((l) => l.id === "morning")).toMatchObject({ placeId: "temple", photosSetByUser: true });
  // "Save removes them from the trip as deleting a log removes its photos": the file goes too.
  await expect.poll(async () => filesOf(await photoFiles(page), editTrip, "m2")).toEqual([]);
  expect(await photoFiles(page)).toEqual(filesBefore.filter((f) => !filesOf(filesBefore, editTrip, "m2").includes(f)));

  // Kept after a reload, the file still gone.
  await page.reload();
  await expect(card(page, "morning")).toContainText("2 photos");
  expect(filesOf(await photoFiles(page), editTrip, "m2")).toEqual([]);
});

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

// ---- Every photo removed: "The log stays, with its title, place or place to find, and
// description", and "is then a log written by hand".

test("with every photo marked the note says the log stays, and Save leaves it without photos", async ({ page }) => {
  const trip = withLogs({ morning: { description: "Breakfast" } });
  await openEditTrip(page, trip);
  const form = await openEdit(page, "morning", "Temple");
  for (const n of [1, 2, 3]) await mark(form, n);
  await expect(line(form, allThreeMarked)).toBeVisible();
  await shot(page, "remove-photo-all.png");
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length);
  await expect(card(page, "morning")).toContainText("Temple");
  await expect(card(page, "morning")).toContainText("10:00");
  // A phone's card shows no description (its sheet does); a desktop card shows it.
  if (!onPhone()) await expect(card(page, "morning")).toContainText("Breakfast");
  await expect(card(page, "morning")).not.toContainText(/\d photos?/);
  // "its time is the user's, with no 'set by you' mark".
  await expect(card(page, "morning")).not.toContainText("set by you");

  await expect.poll(async () => (await saved(page)).photos.some((p) => p.logId === "morning")).toBe(false);
  const morning = await savedLog(page, "morning");
  expect(morning).toMatchObject({ placeId: "temple", description: "Breakfast", timeSetByUser: true, placeSetByUser: true, photosSetByUser: true, time: { instant: utc("10:00") } });
  expect(morning?.todo ?? []).toEqual([]);
  await expect.poll(async () => filesOf(await photoFiles(page), editTrip, "m1", "m2", "m3")).toEqual([]);

  await page.reload();
  // A phone's card shows no description (its sheet does); a desktop card shows it.
  if (!onPhone()) await expect(card(page, "morning")).toContainText("Breakfast");
  expect(filesOf(await photoFiles(page), editTrip, "m1", "m2", "m3")).toEqual([]);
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

// "and it cannot be merged": a log emptied in the form is named as one with no photos.
test("a log left without photos cannot be merged: Merge names it as having no photos", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y12", "Yu Garden");
  await mark(form, 1);
  // Its only photo marked: the note says the log stays without photos (the exact words for one
  // photo are not given by the spec; "All 2 photos ..." is its example).
  await expect(form.getByText(/The log stays, without photos\.$/)).toBeVisible();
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
  expect(await isRed(deleteLogButton(form)), "a red text button").toBe(true);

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

// "Layout": a delete's confirmation is a layer above the edit form.
for (const way of ["Escape", "back"] as const) {
  test(`${way} in the confirmation from the form goes back to the form`, async ({ page }) => {
    await openEditTrip(page);
    const form = await openEdit(page, "lunch", "Garden");
    await deleteLogButton(form).click();
    const dialog = deleteDialog(page, "Delete 1 log and 1 photo?");
    await expect(dialog).toBeVisible();
    if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(saveButton(form)).toBeVisible();
    await expect(card(page, "lunch")).toHaveCount(1);
    expect(await saved(page)).toEqual(editTrip);
  });
}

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

// "It waits while the trip has work running". The trip menu is in reach beside a desktop's form.
test("'Delete log' waits while an export runs", async ({ page }) => {
  test.skip(onPhone(), "a phone's sheet covers the trip menu");
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await expect(deleteLogButton(form)).toBeEnabled();
  await startHeldExport(page);
  await expect(deleteLogButton(form)).toBeDisabled();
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

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
});

// "Read-only view": no editing a log, so nothing to remove; the demo's cards have no ×.
test("the demo offers no photo to remove and no 'Delete log'", async ({ page }) => {
  await page.goto("/?demo");
  await expect(cards(page).first()).toBeVisible();
  if (onPhone()) await cards(page).first().click();
  await expect(page.getByRole("button", { name: /^Remove photo \d+$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete log", exact: true })).toHaveCount(0);
});
