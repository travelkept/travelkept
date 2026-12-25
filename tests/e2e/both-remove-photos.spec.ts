import { expect, test } from "@playwright/test";
import { selectLog } from "./card-helpers";
import { cancelDelete, confirmDelete, deleteDialog, deleteLogButton, deletedNote, markedPicture, removeButtons, removePhoto } from "./delete-helpers";
import { cancelButton, dateField, descriptionField, editTrip, onPhone, openEdit, openEditTrip, photoToggle, placeButton, save, saveButton, saved, savedLog, timeField, shot, utc, withLogs } from "./edit-helpers";
import { mapArea } from "./map-helpers";
import { installSaveControl, isDimmed, photoFiles, startHeldExport } from "./merge-helpers";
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
const allThreeMarked = "All 3 photos will be removed. The log stays, without photos.";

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
  await line(form, oneMarked).scrollIntoViewIfNeeded();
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

// ---- Every photo removed: "The log stays, with its title, place or place to find, and
// description", and "is then a log written by hand".

test("with every photo marked the note says the log stays, and Save leaves it without photos", async ({ page }) => {
  const trip = withLogs({ morning: { description: "Breakfast" } });
  await openEditTrip(page, trip);
  const form = await openEdit(page, "morning", "Temple");
  for (const n of [1, 2, 3]) await mark(form, n);
  await expect(line(form, allThreeMarked)).toBeVisible();
  await line(form, allThreeMarked).scrollIntoViewIfNeeded();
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

// "'Delete log', a red text button at the foot of a log's edit form, above Cancel and Save". On a
// phone, Cancel and Save are in the sheet's head, so only the form's fields are compared there.
test("'Delete log' sits below the form's fields, and on a desktop above Cancel and Save", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await deleteLogButton(form).scrollIntoViewIfNeeded();
  const del = await deleteLogButton(form).boundingBox();
  if (!del) throw new Error("'Delete log' is not on screen");
  const fields = [dateField(form), timeField(form), placeButton(form), descriptionField(form), removePhoto(form, 3), photoToggle(form, "10:20")];
  for (const field of fields) {
    const box = await field.boundingBox();
    if (!box) throw new Error("a field is not on screen");
    expect(del.y, "below the form's fields").toBeGreaterThanOrEqual(box.y + box.height);
  }
  if (!onPhone()) {
    for (const button of [cancelButton(form), saveButton(form)]) {
      const box = await button.boundingBox();
      if (!box) throw new Error("Cancel or Save is not on screen");
      expect(del.y + del.height, "above Cancel and Save").toBeLessThanOrEqual(box.y);
    }
  }
});

// "Cancel, Escape and back ... do nothing while the save runs", for the dialog opened from the form.
test("while a delete from the form saves, the dialog's Cancel, Escape and back do nothing", async ({ page }) => {
  await installSaveControl(page);
  await openEditTrip(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: editTrip.trip.name }).getByText(editTrip.trip.name, { exact: true }).click();
  const tripHeading = page.getByRole("heading", { name: editTrip.trip.name, exact: true });
  await expect(tripHeading).toBeVisible();

  const form = await openEdit(page, "lunch", "Garden");
  await deleteLogButton(form).click();
  const dialog = deleteDialog(page, "Delete 1 log and 1 photo?");
  await expect(dialog).toBeVisible();
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await confirmDelete(dialog).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await expect(cancelDelete(dialog)).toBeDisabled();
  await cancelDelete(dialog).click({ force: true });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await expect(dialog).toBeVisible();
  await page.goBack();
  await page.waitForTimeout(300);
  await expect(tripHeading).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(saveButton(form)).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(dialog).toHaveCount(0);
  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(card(page, "lunch")).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "lunch")).toBe(false);
});

// "After": "the first log after it that is left becomes current ... and it is in view, on a phone
// in the middle of the row", for a delete from the form.
test("after 'Delete log', the first log after it becomes current and is in view", async ({ page }) => {
  await openEditTrip(page);
  if (!onPhone()) await selectLog(card(page, "late"));
  const form = await openEdit(page, "late", "Note");
  await deleteLogButton(form).click();
  await confirmDelete(deleteDialog(page, "Delete 1 log and 1 photo?")).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(card(page, "late")).toHaveCount(0);

  const next = card(page, "filetime");
  await expect(mapArea(page).getByRole("button", { name: /^Garden, \d+ visits?$/ })).toHaveAttribute("aria-current", "location");
  if (!onPhone()) await expect(next).toHaveAttribute("aria-current", "true");
  await expect(next).toBeInViewport();
  if (onPhone()) {
    await expect.poll(async () => {
      const shown = await next.boundingBox();
      const width = page.viewportSize()?.width ?? 0;
      return shown ? Math.abs(shown.x + shown.width / 2 - width / 2) < shown.width / 2 : false;
    }, { message: "in the middle of the row" }).toBe(true);
  }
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

// "It waits while the trip has work running". The trip menu is in reach beside a desktop's form.
test("'Delete log' waits while an export runs", async ({ page }) => {
  test.skip(onPhone(), "a phone's sheet covers the trip menu");
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await expect(deleteLogButton(form)).toBeEnabled();
  await startHeldExport(page);
  await expect(deleteLogButton(form)).toBeDisabled();
});

// "Read-only view": no editing a log, so nothing to remove; the demo's cards have no ×.
test("the demo offers no photo to remove and no 'Delete log'", async ({ page }) => {
  await page.goto("/?demo");
  await expect(cards(page).first()).toBeVisible();
  if (onPhone()) await cards(page).first().click();
  await expect(page.getByRole("button", { name: /^Remove photo \d+$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete log", exact: true })).toHaveCount(0);
});
