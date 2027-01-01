import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, mainPhoto, viewer } from "./card-helpers";
import { kyotoAndTokyo } from "./add-place-helpers";
import { dropFiles } from "./drop-helpers";
import { descriptionField, editButton, openEdit, openEditTrip, pickBar, pickPoint, formPlace, placeButton, save, saveButton, savedLog } from "./edit-helpers";
import { holdDecodes, installDecodeGate, releaseDecodes } from "./import-helpers";
import { mapArea, openStoredTrip } from "./map-helpers";
import { tripHeading, listHeading, discardDialog, openFromList } from "./back-layers-shared";

// The back button closes what is open over the trip page, one layer at a time
// (spec/features/timeline.md, "Layout", the paragraph on the back button; "Editing a log" for
// back on a form; spec/platform.md, "The Android app"): the photo viewer first, then the cover
// picker ("A log's own cover"), then an open edit
// form, then a phone's sheet, and only then does back leave the trip. A layer closed some other
// way leaves no step behind; reloading and links open the trip with nothing open; the trip's own
// round back button leaves in one press.
//
// The trip is `editTrip` (edit-helpers.ts): "morning" at the Temple has three photos.

const onPhone = () => test.info().project.name === "phone";
const backToTrips = (page: Page) => page.getByRole("button", { name: "Back to trips" });
const sheet = (page: Page) => page.locator(".sheet");
const photoViewer = (page: Page) => viewer(page, "Temple").and(page.locator(".viewer"));
const anyViewer = (page: Page) => page.locator(".viewer");

async function openSheet(page: Page): Promise<Locator> {
  await logById(page, "morning").click();
  await expect(page.getByRole("dialog", { name: "Temple", exact: true })).toBeVisible();
  return sheet(page);
}

/** Opens the viewer on the morning's photo: from the sheet on a phone (opening it first), from the card on a desktop. */
async function openViewer(page: Page): Promise<Locator> {
  if (onPhone()) {
    const s = sheet(page);
    if ((await s.count()) === 0) await openSheet(page);
    await s.getByRole("img", { name: /^Photo \d+ of \d+/ }).click();
  } else {
    await mainPhoto(logById(page, "morning")).click();
  }
  await expect(photoViewer(page)).toBeVisible();
  return photoViewer(page);
}

/** On the trip, with nothing open over it. */
async function expectBareTrip(page: Page): Promise<void> {
  await expect(tripHeading(page)).toBeVisible();
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
}

async function expectList(page: Page): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
}

test("closes the viewer, then a phone's sheet, then leaves the trip, one back at a time", async ({ page }) => {
  await openFromList(page);
  await openViewer(page);

  await page.goBack();
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();
  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
  }
  await expectBareTrip(page);

  await page.goBack();
  await expectList(page);
});

for (const way of ["Close", "Escape"] as const) {
  test(`goes straight on to the next layer after the viewer is closed with ${way}`, async ({ page }) => {
    await openFromList(page);
    const shown = await openViewer(page);

    if (way === "Close") await shown.getByRole("button", { name: "Close", exact: true }).click();
    else await page.keyboard.press("Escape");
    await expect(anyViewer(page)).toHaveCount(0);

    if (onPhone()) {
      await expect(sheet(page)).toBeVisible();
      await page.goBack();
      await expectBareTrip(page);
    }
    await page.goBack();
    await expectList(page);
  });
}

// The cover picker is a layer between the photo viewer and a delete's confirmation ("A log's own
// cover", "The cover picker": back closes it without a change); a tile chosen takes its step away.
const coverPicker = (page: Page) => page.getByRole("dialog", { name: "Change cover", exact: true });

/** Opens the morning's cover picker from its "Change cover": in the sheet on a phone (opening it first), on the card on a desktop. */
async function openCoverPicker(page: Page): Promise<Locator> {
  const where = onPhone() ? await openSheet(page) : logById(page, "morning");
  await where.getByRole("button", { name: "Change cover", exact: true }).click();
  await expect(coverPicker(page)).toBeVisible();
  return coverPicker(page);
}

test("closes the cover picker with back, changing nothing, then a phone's sheet, then leaves the trip", async ({ page }) => {
  await openFromList(page);
  await openCoverPicker(page);

  await page.goBack();
  await expect(coverPicker(page)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();
  expect(await savedLog(page, "morning")).not.toHaveProperty("cover");
  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
  }
  await expectBareTrip(page);

  await page.goBack();
  await expectList(page);
});

test("goes straight on to the next layer after a cover is chosen in the picker", async ({ page }) => {
  await openFromList(page);
  const picker = await openCoverPicker(page);

  await picker.getByRole("button", { name: /^Photo 3 of 3\b/ }).click();
  await expect(coverPicker(page)).toHaveCount(0);
  await expect.poll(async () => ((await savedLog(page, "morning")) as { cover?: string } | undefined)?.cover).toBe("m3");

  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expectBareTrip(page);
  }
  await page.goBack();
  await expectList(page);
});

test("leaves the trip with one back after a phone's sheet is closed with Close", async ({ page }) => {
  test.skip(!onPhone(), "the sheet is a phone's");
  await openFromList(page);
  const s = await openSheet(page);

  await s.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});

test("goes straight on to the next layer after a form is saved", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Quiet morning");

  await save(form);
  // Once the trip is saved, whatever Save closes has closed.
  await expect.poll(async () => (await savedLog(page, "morning"))?.description).toBe("Quiet morning");
  await expect(saveButton(form)).toHaveCount(0);

  // A phone's sheet closes on Save today; the spec leaves it open to either, and each needs one
  // back less or more, never a step where nothing closes.
  if (onPhone() && (await sheet(page).count()) > 0) {
    await page.goBack();
    await expectBareTrip(page);
  }
  await expectBareTrip(page);
  await page.goBack();
  await expectList(page);
});

test("leaves the trip in one press of its own back button, whatever is open", async ({ page }) => {
  await openFromList(page);
  // The viewer covers the button, so: the sheet on a phone, an edit form on a desktop.
  if (onPhone()) await openSheet(page);
  else await openEdit(page, "morning", "Temple");

  await backToTrips(page).click();

  await expectList(page);
});

test("opens the trip with nothing open after reloading with a layer open, and one back then leaves it", async ({ page }) => {
  await openFromList(page);
  if (onPhone()) await openSheet(page);
  else await openViewer(page);

  await page.reload();

  await expectBareTrip(page);
  await page.goBack();
  await expectList(page);
});

// "Editing a log": the back button does what Escape does; a form without changes just closes.
test("closes an unchanged form with back, keeping the sheet or card, then goes on", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");

  await page.goBack();

  await expect(saveButton(form)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveCount(0);
  await expect(editButton(form)).toBeVisible();
  await expect(tripHeading(page)).toBeVisible();
  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expectBareTrip(page);
  }
  await page.goBack();
  await expectList(page);
});

// "where Escape would cancel a form that has changes ... it asks "Discard your changes?" with
// Discard and Keep editing (back again, or Escape, keeps editing)."
test("asks before discarding a changed form on back, and keeps editing unless told to discard", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Changed my mind");

  await page.goBack();
  const ask = discardDialog(page);
  await expect(ask).toBeVisible();
  await expect(ask.getByRole("button", { name: "Discard", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("discard-changes.png"), animations: "disabled" });

  await ask.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Changed my mind");

  // Back again while it asks keeps editing.
  await page.goBack();
  await expect(ask).toBeVisible();
  await page.goBack();
  await expect(ask).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Changed my mind");

  // So does Escape.
  await page.goBack();
  await expect(ask).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Changed my mind");
  await expect(saveButton(form)).toBeVisible();

  // Discard cancels the form; the sheet or card stays, without the change.
  await page.goBack();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(saveButton(form)).toHaveCount(0);
  await expect(editButton(form)).toBeVisible();
  await expect(form).not.toContainText("Changed my mind");

  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expectBareTrip(page);
  }
  await page.goBack();
  await expectList(page);
});

// "The address does not change, so a link to the trip still opens it with nothing open."
test("leaves a trip opened from a link for the list with its back button, and back does not reopen it", async ({ page }) => {
  await openEditTrip(page);
  const before = page.url();
  if (onPhone()) await openSheet(page);
  else await openEdit(page, "morning", "Temple");
  expect(page.url()).toBe(before);

  await backToTrips(page).click();
  await expectList(page);
  await expect(page).not.toHaveURL(/[?&]trip=/);

  await page.goBack();
  await page.waitForTimeout(500);
  await expect(tripHeading(page)).toHaveCount(0);
  await expect(sheet(page)).toHaveCount(0);
});

// "when the width crosses it ... the photo viewer stays open"; its one step of history stays with it.
test("keeps the viewer and its one back step when the width crosses", async ({ page }) => {
  await openFromList(page);
  await openViewer(page);

  if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
  else await page.setViewportSize({ width: 412, height: 839 });

  await expect(photoViewer(page)).toBeVisible();
  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectList(page);
});

// "Editing a log": back does what Escape does while a point is picked: it stops picking.
test("stops picking a point on back, keeping the form and its values", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Kept through back while picking");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();

  await page.goBack();

  await expect(pickBar(page)).toHaveCount(0);
  await expect(discardDialog(page)).toHaveCount(0);
  if (onPhone()) await expect(sheet(page)).toBeVisible();
  await expect(saveButton(form)).toBeVisible();
  await expect(formPlace(form)).toContainText("Temple");
  await expect(descriptionField(form)).toHaveValue("Kept through back while picking");
  await expect(tripHeading(page)).toBeVisible();
});

// "An open edit form is the ..." layer that survives the width crossing; its step stays with it,
// and the phone's sheet comes and goes with the arrangement.
test("keeps an open form and its one back step when the width crosses", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");

  if (onPhone()) {
    await page.setViewportSize({ width: 1280, height: 800 });
    const card = logById(page, "morning");
    await expect(saveButton(card)).toBeVisible();
    await page.goBack();
    await expect(saveButton(card)).toHaveCount(0);
    await expect(editButton(card)).toBeVisible();
    await expectBareTrip(page);
  } else {
    await expect(saveButton(form)).toBeVisible();
    await page.setViewportSize({ width: 412, height: 839 });
    const phoneSheet = page.getByRole("dialog", { name: "Temple", exact: true });
    await expect(saveButton(phoneSheet)).toBeVisible();
    await page.goBack();
    await expect(saveButton(phoneSheet)).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await expect(editButton(phoneSheet)).toBeVisible();
    await page.goBack();
    await expectBareTrip(page);
  }
  await page.goBack();
  await expectList(page);
});

// timeline.md, "Adding to a trip": an import's progress takes the open sheet's place, and the
// sheet is back after an import that placed nothing. Its back step goes and comes with it. The
// trip and the photo are those of both-import-progress.spec.ts, where this photo places nothing.
test.describe("an import over an open phone sheet", () => {
  test.use({ timezoneId: "Asia/Taipei" });
  const importing = (page: Page) => page.getByRole("heading", { name: "Importing photos", exact: true });
  const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
  const tower = (page: Page) => page.getByRole("dialog", { name: "Tokyo Tower", exact: true });

  async function dropOnOpenSheet(page: Page): Promise<void> {
    test.skip(!onPhone(), "the sheet is the phone's way of opening a log");
    await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
    await installDecodeGate(page);
    await openStoredTrip(page, kyotoAndTokyo);
    await page.goto("/");
    await expect(listHeading(page)).toBeVisible();
    await page.getByRole("listitem").filter({ hasText: kyotoAndTokyo.trip.name }).getByText(kyotoAndTokyo.trip.name, { exact: true }).click();
    await expect(page.getByRole("heading", { name: kyotoAndTokyo.trip.name, exact: true })).toBeVisible();
    await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
    await logById(page, "tower").click();
    await expect(tower(page)).toBeVisible();

    await holdDecodes(page);
    expect(await dropFiles(page, tower(page), ["no-gps-moved.jpg"]), "the app takes the drop").toEqual({ over: true, drop: true });
    await expect(importing(page)).toBeVisible();
    await expect(tower(page)).toHaveCount(0);
  }

  test("brings the sheet back after an import that placed nothing, and one back closes it", async ({ page }) => {
    await dropOnOpenSheet(page);

    await releaseDecodes(page);
    await expect(summary(page)).toBeVisible({ timeout: 30_000 });
    await summary(page).getByRole("button", { name: "Close" }).click();
    await expect(tower(page)).toBeVisible();

    await page.goBack();
    await expect(tower(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: kyotoAndTokyo.trip.name, exact: true })).toBeVisible();
    await page.goBack();
    await expectList(page);
  });

  test("leaves no step for the hidden sheet while the import's progress shows", async ({ page }) => {
    await dropOnOpenSheet(page);

    // Nothing is open over the trip while the progress covers the sheet, so back leaves the trip.
    await page.goBack();

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: kyotoAndTokyo.trip.name, exact: true })).toHaveCount(0);
    await releaseDecodes(page);
  });
});
