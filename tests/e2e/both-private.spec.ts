import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { cancelButton, editTrip, onPhone, openEdit, openEditTrip, save, savedLog, savedPhoto, surface, type EditTrip } from "./edit-helpers";

// Marking a log or a photo private: spec/features/timeline.md, "Editing a log" ("Private") and
// "Logs in the timeline" (the lock mark); spec/concepts.md, "Log". What a private mark leaves out
// of a shared file is in both-share-export.spec.ts.
//
// What the screens are expected to offer, by role and name:
// - in a log's edit form, a switch "Private" (role switch, or a checkbox so named) for the log, and
//   on each photo's tile a toggle button "Mark photo N private" (N its place among the log's
//   photos, from 1), pressed (aria-pressed="true") while the photo is marked;
// - a private log's card, and its phone sheet, carry a small lock: an image named "Private";
//   a private photo's tile, on a desktop card and in a phone's sheet, a small lock: an image named
//   "Private photo".
// Like the form's other changes, the marks apply on Save, and Cancel undoes them.
test.use({ timezoneId: "Asia/Taipei" });

const privateSwitch = (form: Locator) => form.getByRole("switch", { name: "Private", exact: true }).or(form.getByRole("checkbox", { name: "Private", exact: true }));
const markPhoto = (form: Locator, n: number) => form.getByRole("button", { name: `Mark photo ${String(n)} private`, exact: true });
const logLock = (where: Locator) => where.getByRole("img", { name: "Private", exact: true });
const photoLocks = (where: Locator) => where.getByRole("img", { name: "Private photo", exact: true });

/** Where a log's photo tiles show: its desktop card, or its phone sheet once opened. */
async function tilesOf(page: Page, logId: string, title: string): Promise<Locator> {
  if (onPhone() && (await surface(page, logId, title).count()) === 0) await logById(page, logId).click();
  return surface(page, logId, title);
}

const reopen = async (page: Page) => {
  await page.reload();
  await expect(page.getByRole("heading", { name: editTrip.trip.name })).toBeVisible();
};

test("marks a log private from its edit form, with a lock on its card, kept after a reload", async ({ page }) => {
  await openEditTrip(page);
  await expect(logLock(logById(page, "lunch"))).toHaveCount(0);
  const form = await openEdit(page, "lunch", "Garden");
  await expect(privateSwitch(form)).not.toBeChecked();

  await privateSwitch(form).click();
  await expect(privateSwitch(form)).toBeChecked();
  await privateSwitch(form).evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await page.screenshot({ path: test.info().outputPath("private-form.png"), animations: "disabled" });
  await save(form);

  await expect.poll(async () => (await savedLog(page, "lunch")) as unknown as { private?: boolean }).toMatchObject({ private: true });
  await expect(logLock(logById(page, "lunch"))).toHaveCount(1);
  // On a phone Save goes back to the card, so the sheet is opened again to see its lock.
  if (onPhone()) {
    await logById(page, "lunch").click();
    await expect(logLock(surface(page, "lunch", "Garden"))).toBeVisible();
    await surface(page, "lunch", "Garden").getByRole("button", { name: "Close", exact: true }).click();
  }
  // Only that log.
  await expect(logLock(logById(page, "morning"))).toHaveCount(0);

  await reopen(page);
  await expect(logLock(logById(page, "lunch"))).toHaveCount(1);
});

test("marks one photo private with the lock on its tile, kept after a reload", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await expect(markPhoto(form, 2)).toHaveAttribute("aria-pressed", "false");

  await markPhoto(form, 2).click();
  await expect(markPhoto(form, 2)).toHaveAttribute("aria-pressed", "true");
  await expect(markPhoto(form, 1)).toHaveAttribute("aria-pressed", "false");
  await save(form);

  await expect.poll(async () => ((await savedPhoto(page, "m2")) as unknown as { private?: boolean }).private).toBe(true);
  expect(((await savedPhoto(page, "m1")) as unknown as { private?: boolean }).private).toBeUndefined();
  expect(((await savedLog(page, "morning")) as unknown as { private?: boolean }).private).toBeUndefined();
  // A photo's mark is not the log's.
  await expect(logLock(logById(page, "morning"))).toHaveCount(0);
  const tiles = await tilesOf(page, "morning", "Temple");
  await expect(photoLocks(tiles)).toHaveCount(1);
  // The shot is evidence of the lock, so the marked card, or the lock in the sheet, is brought whole into view.
  if (onPhone()) await photoLocks(tiles).evaluate((el) => { el.scrollIntoView({ block: "nearest" }); });
  else await tiles.evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await expect(onPhone() ? photoLocks(tiles) : tiles).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath("private-marks.png"), animations: "disabled" });

  await reopen(page);
  await expect(photoLocks(await tilesOf(page, "morning", "Temple"))).toHaveCount(1);
});

test("Cancel undoes the marks made in the form", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");

  await privateSwitch(form).click();
  await markPhoto(form, 1).click();
  await cancelButton(form).click();

  await expect(cancelButton(form)).toHaveCount(0);
  await expect(logLock(logById(page, "morning"))).toHaveCount(0);
  await expect(photoLocks(await tilesOf(page, "morning", "Temple"))).toHaveCount(0);
  const log = (await savedLog(page, "morning")) as unknown as { private?: boolean };
  expect(log.private).toBeUndefined();
});

test("takes a log's and a photo's private mark off", async ({ page }) => {
  const marked = JSON.parse(JSON.stringify(editTrip)) as EditTrip & { schemaVersion: number };
  marked.schemaVersion = 2;
  Object.assign(marked.logs.find((l) => l.id === "morning") ?? {}, { private: true });
  Object.assign(marked.photos.find((p) => p.id === "m3") ?? {}, { private: true });
  await openEditTrip(page, marked);
  await expect(logLock(logById(page, "morning"))).toHaveCount(1);
  const form = await openEdit(page, "morning", "Temple");
  await expect(privateSwitch(form)).toBeChecked();
  await expect(markPhoto(form, 3)).toHaveAttribute("aria-pressed", "true");

  await privateSwitch(form).click();
  await markPhoto(form, 3).click();
  await save(form);

  await expect(logLock(logById(page, "morning"))).toHaveCount(0);
  await expect.poll(async () => ((await savedLog(page, "morning")) as unknown as { private?: boolean }).private).toBeUndefined();
  expect(((await savedPhoto(page, "m3")) as unknown as { private?: boolean }).private).toBeUndefined();
});
