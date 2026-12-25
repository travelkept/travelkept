import { expect, test, type Locator, type Page } from "@playwright/test";
import { backToTrip, expectButtonsOnOwnLine, openTodo, shot, todoButton, todoHeading } from "./edit-helpers";
import exifr from "exifr";
import { fixturePaths, importFiles, savedTrip, sha256 } from "./import-helpers";
import { camera, phone, phoneFiles, sonyFiles, rowSentence, warning, type SavedPhoto, type SavedClockTrip, savedClocks, cameraPhotos, utc3, summary, closeSummary, cameraGroup, cameraRow, correctButton, rightButton, correction, amount, stepper, direction, moveButton, isOn, clocksList, cameraChoice, openCameraClocks, importClockFixtures, openCorrectionFromRow, cameraOnlyTrip, showCameraClocks, openCorrectionFromList } from "./camera-clock-shared";

// Correcting a camera's clock for all its photos at once: spec/features/photo-import.md,
// "Reading metadata" (the camera, from make and model), "After import" (the to-do list's
// "Camera clock may be wrong" item, and the list opening for a camera newly on it), "Later imports
// fill in, never undo", "Correcting a camera's clock" (with "The photos' files");
// spec/trip-format.md, "trip.json" (`trip.cameraClocks`, `photos[].camera`), "Names follow edits",
// "The reduced copy carries its own metadata".
//
// The fixtures are the clock-*.jpg of scripts/make-photo-fixtures.mjs: a Google Pixel 8 with
// coordinates at spot C 09:45 - 10:45 and spot D 11:00 - 11:35 on Saturday 3 October 2026, and a
// SONY ILCE-6000 without coordinates whose clock is one hour behind: its five photos, taken at
// spot D 11:11 - 11:23, say 10:11 - 10:23, so uncorrected they are estimated at spot C. The trip
// these tests start from names spot C "Longshan Temple" and spot D "Botanical Garden", so the
// phone's photos join those places and the sentences name them.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the to-do list has a group headed "Camera clock may be wrong" (with " · N" after it, if the
//   group counts), one row (a list item) per camera, holding the camera's name, "N photos", the
//   sentence, and the buttons "Correct clock…" and "Clock is right";
// - the trip menu ("Trip menu") has "Camera clocks…", which opens a dialog "Camera clocks": one
//   button per camera whose name starts with the camera's name and holds its photo count and what
//   it says of its clock; with no camera, "No photo in this trip says which camera took it.";
// - the correction is a dialog "Correct a camera's clock" naming the camera, with: the suggestion
//   box's sentence and a button "Use +1 h 00 min"; "Behind" and "Ahead" (radios, or buttons with
//   aria-pressed); the amount, "1 h 00 min", in an element labelled "Amount"; the buttons "Fewer
//   hours", "More hours", "Fewer minutes" and "More minutes"; with no suggestion, "Type the real time
//   of one of its photos" with fields "Date" and "Time"; the line "Sat 3 Oct 10:11 → 11:11"; what
//   moves ("5 photos move from Longshan Temple to Botanical Garden"); the warning; "Cancel" and
//   "Move N photos".
test.use({ timezoneId: "Asia/Taipei" });
const boxSentence = "Phone photos taken at the same places suggest this camera is 1 h 00 min behind.";
const placeOfPhoto = (t: SavedClockTrip, p: SavedPhoto) => t.logs.find((l) => l.id === p.logId)?.placeId;
const useButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Use [+−]\d+ h \d\d min$/ });

/** A log card in the timeline, by a time it shows. */
const cardAt = (page: Page, hhmm: string) => page.locator("[data-log-id]").filter({ hasText: hhmm });

// ---- The to-do list's row, and the list opening after an import ----

test("an import whose camera lines up with the phone only after a shift lists the camera, and its summary opens the list", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles], { close: false });

  // The camera's photos alone were only estimated, which does not open the list; the camera does.
  await expect(summary(page)).toContainText("5 estimated");
  await expect(summary(page).getByRole("button", { name: "Open to-do list (5)", exact: true })).toBeVisible();
  await summary(page).getByRole("button", { name: "Open to-do list (5)", exact: true }).click();
  await expect(todoHeading(page)).toBeVisible();

  const row = cameraRow(page);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(camera);
  await expect(row).toContainText("5 photos");
  await expect(row).toContainText(rowSentence);
  await expect(correctButton(row)).toBeVisible();
  await expect(rightButton(row)).toBeVisible();
  // photo-import.md, "Dealing with the to-do list": the row's buttons on a line of their own.
  await expectButtonsOnOwnLine(row, [await correctButton(row).innerText(), "Clock is right"], rowSentence);
  // The phone is the reference: it is never on the list.
  await expect(cameraRow(page, phone)).toHaveCount(0);
  await shot(page, "camera-clock-row.png");

  await backToTrip(page);
  // Each of the camera's photos counts once, though they are also estimated.
  await expect(todoButton(page)).toHaveText("To do · 5");
  // Uncorrected, the camera's photos sit among the phone's at the temple; the log carries no "to do" mark for the camera.
  await expect(cardAt(page, "09:45 – 10:45")).toContainText("Longshan Temple");
  await expect(cardAt(page, "09:45 – 10:45")).toContainText("9 photos");
  await expect(cardAt(page, "09:45 – 10:45")).toContainText("5 of 9 estimated");
  await expect(cardAt(page, "09:45 – 10:45")).not.toContainText("To do");
});

// ---- The correction ----

test("'Correct clock…' opens the correction at the suggestion, says what it moves, and warns when stepped away", async ({ page }) => {
  const dialog = await openCorrectionFromRow(page);

  await expect(dialog).toContainText(camera);
  await expect(dialog).toContainText(boxSentence);
  await expect(useButton(dialog)).toHaveText("Use +1 h 00 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  expect(await isOn(direction(dialog, "Ahead"))).toBe(false);
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → 11:11");
  await expect(dialog).toContainText("5 photos move from Longshan Temple to Botanical Garden");
  await expect(dialog).not.toContainText(warning);
  await expect(moveButton(dialog)).toHaveText("Move 5 photos");
  await expect(moveButton(dialog)).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  // With a suggestion there is nothing to type.
  await expect(dialog).not.toContainText("Type the real time of one of its photos");
  await shot(page, "camera-clock-dialog.png");
  // The suggested amount reads as one, never split across two lines.
  const suggested = dialog.getByText("1 h 00 min", { exact: true }).first();
  expect(await suggested.evaluate((el) => el.getClientRects().length)).toBe(1);

  // Less than 10 minutes from the suggestion: no warning yet.
  await stepper(dialog, "More minutes").click();
  await expect(amount(dialog)).toHaveText("1 h 05 min");
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → 11:16");
  await expect(dialog).not.toContainText(warning);
  await stepper(dialog, "More minutes").click();
  await expect(amount(dialog)).toHaveText("1 h 10 min");
  await expect(dialog).toContainText(warning);
  await shot(page, "camera-clock-warning.png");

  // "Use +1 h 00 min" sets the amount back to the suggestion.
  await useButton(dialog).click();
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  await expect(dialog).not.toContainText(warning);

  // Cancel changes nothing.
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cameraRow(page)).toHaveCount(1);
  expect((await savedClocks(page)).trip.cameraClocks ?? []).toEqual([]);
});

test("'Move 5 photos' moves the camera's photos an hour later, to where the phone was, and saves it", async ({ page }) => {
  const dialog = await openCorrectionFromRow(page);
  const before = await savedClocks(page);
  await moveButton(dialog).click();
  await expect(dialog).toHaveCount(0);

  // The row goes: the clock is dealt with.
  await expect(cameraRow(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Camera clock may be wrong/ })).toHaveCount(0);

  // Saved at once: the correction, and the camera's photos an hour later in their own zone.
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  const after = await savedClocks(page);
  expect(cameraPhotos(after, camera).map((p) => p.time)).toEqual(["11:11", "11:14", "11:17", "11:20", "11:23"].map((t) => ({ instant: utc3(t), zone: "Asia/Taipei", zoneSource: "trip" })));
  // Placed again from their new neighbours: estimated at the garden, in the phone's log there.
  for (const p of cameraPhotos(after, camera)) {
    expect(placeOfPhoto(after, p)).toBe("garden");
    expect(p.estimated).toBe("neighbours");
  }
  // The phone's photos stay as they were.
  expect(cameraPhotos(after, phone)).toEqual(cameraPhotos(before, phone));

  // "The photos' files": named by the corrected time, and the reduced copy says it too, with no
  // offset since the camera recorded none.
  const correctedNames = sonyFiles.map((f, i) => `2026-10-03_${["11-11", "11-14", "11-17", "11-20", "11-23"][i] ?? ""}-00_${sha256(f).slice(0, 12)}.jpg`);
  await expect
    .poll(
      async () => {
        const names = (await savedTrip(page)).photos;
        return correctedNames.filter((n) => n in names).length;
      },
      { message: "copies renamed to the corrected time" },
    )
    .toBe(5);
  const files = (await savedTrip(page)).photos;
  for (const f of sonyFiles) {
    const hash = sha256(f).slice(0, 12);
    expect(Object.keys(files).filter((n) => n.includes(hash)), `${f}: one file`).toHaveLength(1);
  }
  for (const [i, name] of correctedNames.entries()) {
    const exif = (await exifr.parse(Buffer.from(files[name] ?? "", "base64"), { translateValues: false, reviveValues: false })) as Record<string, unknown> | undefined;
    expect(exif?.DateTimeOriginal, name).toBe(`2026:10:03 ${["11:11", "11:14", "11:17", "11:20", "11:23"][i] ?? ""}:00`);
    expect(exif?.OffsetTimeOriginal, name).toBeUndefined();
  }
  // The phone's copies keep their names.
  for (const f of phoneFiles) expect(Object.keys(files).filter((n) => n.includes(sha256(f).slice(0, 12)))).toHaveLength(1);

  await backToTrip(page);
  await expect(cardAt(page, "09:45 – 10:45")).toContainText("4 photos");
  await expect(cardAt(page, "09:45 – 10:45")).not.toContainText("estimated");
  await expect(cardAt(page, "11:00 – 11:35")).toContainText("Botanical Garden");
  await expect(cardAt(page, "11:00 – 11:35")).toContainText("9 photos");
  await expect(cardAt(page, "11:00 – 11:35")).toContainText("5 of 9 estimated");
  await shot(page, "camera-clock-moved.png");

  // Kept.
  await page.reload();
  await expect(cardAt(page, "11:00 – 11:35")).toContainText("9 photos");
});

// ---- "Camera clocks…" ----

test("'Camera clocks…' lists the phone first as the reference, then the camera, and choosing one opens its correction", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await openCameraClocks(page);

  const choices = clocksList(page).getByRole("button", { name: /^(Google Pixel 8|SONY ILCE-6000)\b/ });
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toContainText(phone);
  await expect(choices.nth(1)).toContainText(camera);
  await expect(cameraChoice(page, phone)).toContainText("8 photos");
  await expect(cameraChoice(page, phone)).toContainText("the clock the others are compared to");
  await expect(cameraChoice(page, camera)).toContainText("5 photos");
  await expect(cameraChoice(page, camera)).toContainText("clock not corrected");
  await shot(page, "camera-clock-list.png");

  // Choosing the camera opens its correction at the suggestion, as the row does.
  await cameraChoice(page, camera).click();
  await expect(correction(page)).toBeVisible();
  await expect(amount(correction(page))).toHaveText("1 h 00 min");
  await moveButton(correction(page)).click();
  await expect(correction(page)).toHaveCount(0);

  // The correction shows in the list; chosen again, the correction opens at it, with nothing to move until changed.
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  if (!(await clocksList(page).isVisible())) await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("+1 h 00 min");
  await shot(page, "camera-clock-list-corrected.png");
  await cameraChoice(page, camera).click();
  const dialog = correction(page);
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  // The suggestion now is the correction it has: no box, no warning.
  await expect(dialog).not.toContainText(boxSentence);
  await expect(dialog).not.toContainText(warning);
  await expect(moveButton(dialog)).toBeDisabled();
  await stepper(dialog, "More minutes").click();
  await expect(moveButton(dialog)).toBeEnabled();
  await moveButton(dialog).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 65 }]);
  // Moved by the difference only.
  expect(cameraPhotos(await savedClocks(page), camera)[0]?.time.instant).toBe(utc3("11:16"));
});

// ---- No suggestion: typing a photo's real time ----

test("a camera with no suggestion is corrected by typing the real time of one of its photos", async ({ page }) => {
  await cameraOnlyTrip(page);
  // No reference clock: nothing is suggested, so the camera is not on the list.
  await openTodo(page);
  await expect(cameraGroup(page)).toHaveCount(0);
  await backToTrip(page);

  await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("3 photos");
  await expect(cameraChoice(page, camera)).toContainText("clock not corrected");
  await expect(clocksList(page)).not.toContainText("the clock the others are compared to");
  await cameraChoice(page, camera).click();

  const dialog = correction(page);
  await expect(dialog).not.toContainText("suggest this camera");
  await expect(dialog).toContainText("Type the real time of one of its photos");
  await expect(amount(dialog)).toHaveText("0 h 00 min");
  await expect(moveButton(dialog)).toHaveText("Move 3 photos");
  await expect(moveButton(dialog)).toBeDisabled();
  // Prefilled with the camera's first photo, to the minute.
  const date = dialog.getByLabel("Date", { exact: true });
  const time = dialog.getByLabel("Time", { exact: true });
  await expect(date).toHaveValue("2026-10-03");
  await expect(time).toHaveValue("10:11");
  await shot(page, "camera-clock-type-time.png");

  // The amount becomes the difference.
  await time.fill("11:14");
  await expect(amount(dialog)).toHaveText("1 h 03 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  // Stepping goes to the next multiple of 5 that way.
  await stepper(dialog, "Fewer minutes").click();
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  await time.fill("11:13");
  await expect(amount(dialog)).toHaveText("1 h 02 min");
  await stepper(dialog, "More minutes").click();
  await expect(amount(dialog)).toHaveText("1 h 05 min");

  // A real time before what the camera recorded: the camera is ahead.
  await time.fill("09:41");
  await expect(amount(dialog)).toHaveText("0 h 30 min");
  expect(await isOn(direction(dialog, "Ahead"))).toBe(true);

  // More than 48 hours away: said, and the amount stays as it was.
  await date.fill("2026-10-06");
  await expect(dialog).toContainText("A clock can be corrected by 48 hours at most");
  await expect(amount(dialog)).toHaveText("0 h 30 min");

  await date.fill("2026-10-03");
  await time.fill("11:11");
  await expect(dialog).not.toContainText("A clock can be corrected by 48 hours at most");
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  await moveButton(dialog).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  expect(cameraPhotos(await savedClocks(page), camera).map((p) => p.time.instant)).toEqual(["11:11", "11:14", "11:17"].map(utc3));
});

// "later imports shift the camera's new photos by it before placing them"; "Later imports fill in".
test("a later import shifts a corrected camera's new photos by its correction, and places the earlier ones", async ({ page }) => {
  await cameraOnlyTrip(page);
  await openCameraClocks(page);
  await cameraChoice(page, camera).click();
  await correction(page).getByLabel("Time", { exact: true }).fill("11:11");
  await moveButton(correction(page)).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  if (await clocksList(page).isVisible()) await page.keyboard.press("Escape");

  await importFiles(page, fixturePaths([...phoneFiles, ...sonyFiles.slice(3)]));
  await closeSummary(page);

  const t = await savedClocks(page);
  const sony = cameraPhotos(t, camera);
  expect(sony.map((p) => p.time.instant)).toEqual(["11:11", "11:14", "11:17", "11:20", "11:23"].map(utc3));
  // All five, the earlier three left with no place and the new two, are estimated in the phone's log at spot D.
  const dLog = t.photos.find((p) => p.camera === phone && p.time.instant === utc3("11:00"))?.logId;
  expect(dLog).toBeDefined();
  for (const p of sony) {
    expect(p.logId).toBe(dLog);
    expect(p.estimated).toBe("neighbours");
  }
  // Corrected, the camera is not on the list.
  await openTodo(page);
  await expect(cameraGroup(page)).toHaveCount(0);
});

// "It opens at the suggestion when there is one and the camera has no correction yet, otherwise at
// the camera's correction"; the box shows "when there is a suggested correction that differs from
// the camera's correction by 10 minutes or more"; the warning, "when there is a suggested
// correction and the amount is 10 minutes or more from it".
test("a camera corrected by +30 when +60 is right opens at +30, with the suggestion's box and the warning", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  let dialog = await openCorrectionFromList(page, camera);
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  for (let i = 0; i < 6; i++) await stepper(dialog, "Fewer minutes").click();
  await expect(amount(dialog)).toHaveText("0 h 30 min");
  await moveButton(dialog).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 30 }]);

  await showCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("+0 h 30 min");
  dialog = await openCorrectionFromList(page, camera);
  await expect(amount(dialog)).toHaveText("0 h 30 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  await expect(dialog).toContainText(boxSentence);
  await expect(useButton(dialog)).toHaveText("Use +1 h 00 min");
  await expect(dialog).toContainText(warning);
  // At the camera's correction, there is nothing to move yet.
  await expect(moveButton(dialog)).toBeDisabled();
  await shot(page, "camera-clock-still-off.png");

  await useButton(dialog).click();
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  await expect(dialog).not.toContainText(warning);
  await expect(moveButton(dialog)).toBeEnabled();
  await moveButton(dialog).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  expect(cameraPhotos(await savedClocks(page), camera).map((p) => p.time.instant)).toEqual(["11:11", "11:14", "11:17", "11:20", "11:23"].map(utc3));
});

// "The reference is offered no suggestion, but its clock can still be corrected from 'Camera
// clocks…'"; "The reference says 'the clock the others are compared to' ...; the reference shows
// its correction too, when it has one."
test("the phone, the reference, is corrected by typing a real time, and the list then shows its correction", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  const dialog = await openCorrectionFromList(page, phone);
  await expect(dialog).toContainText(phone);
  await expect(dialog).not.toContainText("suggest this camera");
  await expect(useButton(dialog)).toHaveCount(0);
  await expect(dialog).toContainText("Type the real time of one of its photos");
  await expect(amount(dialog)).toHaveText("0 h 00 min");
  await expect(moveButton(dialog)).toHaveText("Move 8 photos");
  await expect(moveButton(dialog)).toBeDisabled();
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue("2026-10-03");
  const time = dialog.getByLabel("Time", { exact: true });
  await expect(time).toHaveValue("09:45");

  await time.fill("09:50");
  await expect(amount(dialog)).toHaveText("0 h 05 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  await expect(dialog).toContainText("Sat 3 Oct 09:45 → 09:50");
  await moveButton(dialog).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera: phone, offsetMinutes: 5 }]);

  await showCameraClocks(page);
  const choices = clocksList(page).getByRole("button", { name: /^(Google Pixel 8|SONY ILCE-6000)\b/ });
  await expect(choices.nth(0)).toContainText(phone);
  await expect(cameraChoice(page, phone)).toContainText("the clock the others are compared to");
  await expect(cameraChoice(page, phone)).toContainText("+0 h 05 min");
  await shot(page, "camera-clock-reference-corrected.png");
});
