import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { backToTrip, gapControl, openEditTrip, openTodo, saved, todoButton } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, spots } from "./import-helpers";
import { camera, phone, phoneFiles, sonyFiles, clockTrip, rowSentence, warning, savedClocks, cameraPhotos, utc3, summary, closeSummary, cameraGroup, cameraRow, correctButton, rightButton, correction, amount, stepper, direction, moveButton, isOn, clocksList, cameraChoice, tripMenuItem, openCameraClocks, importClockFixtures, openCorrectionFromRow, cameraOnlyTrip, openCorrectionFromList } from "./camera-clock-shared";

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
const noCamera = "No photo in this trip says which camera took it.";
const openListButton = (page: Page) => summary(page).getByRole("button", { name: /^Open to-do list/ });

// "Reading metadata": the camera is the make, then the model, as one text; trip.json keeps it.
test("keeps the camera each photo's metadata names", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles, "gps-and-zone.jpg"]);
  const t = await savedClocks(page);
  expect(cameraPhotos(t, phone)).toHaveLength(8);
  expect(cameraPhotos(t, camera)).toHaveLength(5);
  // A photo whose metadata names no camera has none.
  expect(t.photos.filter((p) => p.camera === undefined)).toHaveLength(1);
  expect(t.trip.cameraClocks ?? []).toEqual([]);
});

// "After import": the list opens for "a camera whose clock may be wrong that was not on the list before it".
test("the summary opens the list for a camera newly on it, and not again for one already there", async ({ page }) => {
  // Every spot the imports use already has a named place, spot A too, so only the camera is left to do.
  const station = { id: "station", lat: spots.A.lat, lng: spots.A.lng, name: "Ximen Station", source: "search" };
  await openEditTrip(page, { ...clockTrip, places: [...clockTrip.places, station] });
  await importFiles(page, fixturePaths(phoneFiles));
  await expect(openListButton(page)).toHaveCount(0);
  await closeSummary(page);

  await importFiles(page, fixturePaths(sonyFiles));
  await expect(summary(page).getByRole("button", { name: "Open to-do list (5)", exact: true })).toBeVisible();
  await closeSummary(page);

  // A photo placed from its own coordinates, on another day: nothing new on the list.
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect(summary(page)).toContainText("1 on the map");
  await expect(openListButton(page)).toHaveCount(0);
});

test("the amount steps minutes by 5 with a carry, stops at 0 h 00 min, and Ahead takes time away", async ({ page }) => {
  const dialog = await openCorrectionFromRow(page);

  // Minutes carry into the hours.
  await stepper(dialog, "Fewer minutes").click();
  await expect(amount(dialog)).toHaveText("0 h 55 min");
  await stepper(dialog, "More minutes").click();
  await expect(amount(dialog)).toHaveText("1 h 00 min");

  // Ahead takes the time away from the photos; the day is said again when it changes.
  await direction(dialog, "Ahead").click();
  expect(await isOn(direction(dialog, "Ahead"))).toBe(true);
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → 09:11");
  for (let i = 0; i < 10; i++) await stepper(dialog, "More hours").click();
  await expect(amount(dialog)).toHaveText("11 h 00 min");
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → Fri 2 Oct 23:11");
  // Moving them all before the phone's first photo, they have no place.
  await expect(dialog).toContainText("5 photos leave Longshan Temple and have no place");
  await expect(dialog).toContainText(warning);

  // Down to 0 h 00 min, where − is disabled and nothing would change.
  for (let i = 0; i < 11; i++) await stepper(dialog, "Fewer hours").click();
  await expect(amount(dialog)).toHaveText("0 h 00 min");
  await expect(stepper(dialog, "Fewer hours")).toBeDisabled();
  await expect(stepper(dialog, "Fewer minutes")).toBeDisabled();
  await expect(moveButton(dialog)).toBeDisabled();
  await expect(dialog).toContainText(warning);
});

test("'Clock is right' takes the camera off the list without moving its photos", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  const before = await savedClocks(page);
  await openTodo(page);
  await rightButton(cameraRow(page)).click();

  await expect(cameraRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 0 }]);
  expect((await savedClocks(page)).photos).toEqual(before.photos);
  await backToTrip(page);
  // Its photos are still estimated, so still on the list for that; each counts once.
  await expect(todoButton(page)).toHaveText("To do · 5");

  await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("clock is right");
});

test("'Camera clocks…' says when no photo names a camera", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await closeSummary(page);
  await openCameraClocks(page);
  await expect(clocksList(page)).toContainText(noCamera);
  await expect(clocksList(page).getByRole("button", { name: /photos?/ })).toHaveCount(0);
});

// "None of it is offered in the read-only view or the demo, where the list and the to-do group are for reading."
test("in the demo, 'Camera clocks…' is for reading only", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openCameraClocks(page);
  // The demo's photos name no camera; any camera it lists opens nothing.
  const listed = clocksList(page).getByRole("button", { name: /\d+ photos?/ });
  if ((await listed.count()) === 0) await expect(clocksList(page)).toContainText(noCamera);
  else await expect(listed.first()).toBeDisabled();
  await expect(correction(page)).toHaveCount(0);
});

test("the hours stop at 48, where every + is disabled", async ({ page }) => {
  await cameraOnlyTrip(page);
  await openCameraClocks(page);
  await cameraChoice(page, camera).click();
  const dialog = correction(page);
  for (let i = 0; i < 48; i++) await stepper(dialog, "More hours").click();
  await expect(amount(dialog)).toHaveText("48 h 00 min");
  await expect(stepper(dialog, "More hours")).toBeDisabled();
  await expect(stepper(dialog, "More minutes")).toBeDisabled();
  await expect(stepper(dialog, "Fewer minutes")).toBeEnabled();
  await stepper(dialog, "Fewer minutes").click();
  await expect(amount(dialog)).toHaveText("47 h 55 min");
  await expect(stepper(dialog, "More minutes")).toBeEnabled();
});

// "all of it waits while the trip has work running".
test("the camera's row and corrections are not offered while an import runs on the trip", async ({ page }) => {
  await installReadGate(page);
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect(page.getByRole("heading", { name: "Importing photos" })).toBeVisible();

  await expect(page.getByRole("button", { name: /^Correct clock/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clock is right", exact: true })).toHaveCount(0);
  // The trip menu's list, if it can be opened, offers no camera to choose.
  const menu = page.getByRole("button", { name: "Trip menu" });
  if ((await menu.isVisible()) && (await menu.isEnabled())) {
    await menu.click();
    if ((await tripMenuItem(page).isVisible()) && (await tripMenuItem(page).isEnabled())) {
      await tripMenuItem(page).click();
      await expect(cameraChoice(page, camera)).toBeDisabled();
    }
  }
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});

// Kept for the reader of saved trips: the trip.json the app wrote is the app's own format.
test("a saved correction opens with the trip and keeps the camera off the list", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await openTodo(page);
  await rightButton(cameraRow(page)).click();
  await expect.poll(async () => (await saved(page)).trip).toMatchObject({ cameraClocks: [{ camera, offsetMinutes: 0 }] });
  await page.reload();
  await openTodo(page);
  await expect(cameraGroup(page)).toHaveCount(0);
});

/** A Move button that can be pressed, whatever count it names. */
const enabledMove = (dialog: Locator) => dialog.locator("button:enabled").filter({ hasText: /^Move\b/ });

// "Times are compared and corrected to the minute"; "Type the real time of one of its photos: ...
// its time as shown to the minute ... The amount becomes the difference, in whole minutes".
// clock-sony-seconds.jpg says 10:11:45.
test("a real time typed for a photo taken at 10:11:45 gives a whole-minute amount, and the photo keeps its seconds", async ({ page }) => {
  await importClockFixtures(page, ["clock-sony-seconds.jpg"]);
  const dialog = await openCorrectionFromList(page, camera);
  const time = dialog.getByLabel("Time", { exact: true });
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue("2026-10-03");
  await expect(time).toHaveValue("10:11");
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → 10:11");

  await time.fill("11:12");
  await expect(amount(dialog)).toHaveText("1 h 01 min");
  await time.fill("11:11");
  await expect(amount(dialog)).toHaveText("1 h 00 min");
  expect(await isOn(direction(dialog, "Behind"))).toBe(true);
  await expect(dialog).toContainText("Sat 3 Oct 10:11 → 11:11");
  await expect(moveButton(dialog)).toHaveText("Move 1 photo");
  await moveButton(dialog).click();

  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  expect(cameraPhotos(await savedClocks(page), camera).map((p) => p.time.instant)).toEqual(["2026-10-03T03:11:45Z"]);
});

// "Which photos count": "the counts on a row and in the dialog ... use only its photos with a time
// from the photo; 'Camera clocks…' counts all the photos naming the camera"; "Photos ... whose time
// came from the file, are never corrected". clock-sony-file-time.jpg names the SONY but has no
// capture time: its time is the file's, 18:00.
test("a camera photo whose time came from the file is left out of the row's and the dialog's counts, but counted in the list of camera clocks", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles, "clock-sony-file-time.jpg"]);
  const fileTime = cameraPhotos(await savedClocks(page), camera).find((p) => p.timeSource === "file");
  expect(fileTime?.time.instant).toBe(utc3("18:00"));

  await openTodo(page);
  const row = cameraRow(page);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("5 photos");
  await expect(row).not.toContainText("6 photos");
  await expect(row).toContainText(rowSentence);
  await correctButton(row).click();
  const dialog = correction(page);
  await expect(moveButton(dialog)).toHaveText("Move 5 photos");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await backToTrip(page);

  await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("6 photos");
  await cameraChoice(page, camera).click();
  await expect(moveButton(correction(page))).toHaveText("Move 5 photos");
  await moveButton(correction(page)).click();
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
  // The photo with the file's time stays where it was.
  const after = cameraPhotos(await savedClocks(page), camera).find((p) => p.id === fileTime?.id);
  expect(after?.time).toEqual(fileTime?.time);
  expect(after?.logId).toBe(fileTime?.logId);
});

// "all of it waits while the trip has work running". A save held on its way to the disk is work
// running: first the to-do list's gap, then the correction's own save.
test("the camera's row, the list's cameras and 'Move N photos' wait while a save of the trip is being written", async ({ page }) => {
  await installWriteGate(page);
  // gps-zeroed.jpg has no place, so the list has its "Group photos taken within" to change.
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles, "gps-zeroed.jpg"]);
  await openTodo(page);
  const row = cameraRow(page);
  await expect(correctButton(row)).toBeEnabled();
  await expect(rightButton(row)).toBeEnabled();

  await holdWrites(page);
  await gapControl(page).getByRole("radio", { name: "30 min", exact: true }).click();
  await expect(correctButton(row)).toBeDisabled();
  await expect(rightButton(row)).toBeDisabled();
  await backToTrip(page);
  await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toBeDisabled();
  await expect(cameraChoice(page, phone)).toBeDisabled();
  await releaseWrites(page);
  await expect(cameraChoice(page, camera)).toBeEnabled();

  await cameraChoice(page, camera).click();
  const dialog = correction(page);
  await expect(moveButton(dialog)).toBeEnabled();
  await holdWrites(page);
  await moveButton(dialog).click();
  await expect(dialog).toBeVisible();
  await expect(moveButton(dialog)).toBeDisabled();
  await releaseWrites(page);
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
});

// "A camera all of whose photos have a time from the file is still listed, but has no first photo
// and nothing to move."
test("a camera whose only photo has a time from the file is listed, and its correction has nothing to move", async ({ page }) => {
  await importClockFixtures(page, ["clock-sony-file-time.jpg"]);
  await openCameraClocks(page);
  await expect(cameraChoice(page, camera)).toContainText("1 photo");
  await expect(cameraChoice(page, camera)).toContainText("clock not corrected");
  await cameraChoice(page, camera).click();
  const dialog = correction(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(camera);
  // No first photo to show before and after.
  await expect(dialog).not.toContainText("→");
  await expect(enabledMove(dialog)).toHaveCount(0);
  // Whatever the amount, nothing moves.
  const more = stepper(dialog, "More hours");
  if (await more.isVisible()) await more.click();
  await expect(enabledMove(dialog)).toHaveCount(0);
  expect((await savedClocks(page)).trip.cameraClocks ?? []).toEqual([]);
});

// "a − that would go below 0 h 00 min is disabled": at 0 h 30 min, one hour fewer would.
test("at 0 h 30 min the hours' − is disabled and the minutes' − is not", async ({ page }) => {
  await cameraOnlyTrip(page);
  const dialog = await openCorrectionFromList(page, camera);
  await expect(amount(dialog)).toHaveText("0 h 00 min");
  for (let i = 0; i < 6; i++) await stepper(dialog, "More minutes").click();
  await expect(amount(dialog)).toHaveText("0 h 30 min");
  await expect(stepper(dialog, "Fewer hours")).toBeDisabled();
  await expect(stepper(dialog, "Fewer minutes")).toBeEnabled();
  await expect(stepper(dialog, "More hours")).toBeEnabled();
  await stepper(dialog, "More hours").click();
  await expect(amount(dialog)).toHaveText("1 h 30 min");
  await expect(stepper(dialog, "Fewer hours")).toBeEnabled();
});

// "read on the clock of the photo's zone": the device here is in New York, the photos' zone is the
// trip's, Asia/Taipei, so a time read on the device's clock would be twelve hours off.
test.describe("on a device in another zone than the photos'", () => {
  test.use({ timezoneId: "America/New_York" });

  test("the typed real time is read on the photo's zone, not the device's", async ({ page }) => {
    await importClockFixtures(page, sonyFiles.slice(0, 3));
    const dialog = await openCorrectionFromList(page, camera);
    const date = dialog.getByLabel("Date", { exact: true });
    const time = dialog.getByLabel("Time", { exact: true });
    await expect(date).toHaveValue("2026-10-03");
    await expect(time).toHaveValue("10:11");
    await time.fill("11:11");
    await expect(amount(dialog)).toHaveText("1 h 00 min");
    expect(await isOn(direction(dialog, "Behind"))).toBe(true);
    await expect(dialog).toContainText("Sat 3 Oct 10:11 → 11:11");
    await moveButton(dialog).click();
    await expect.poll(async () => (await savedClocks(page)).trip.cameraClocks).toEqual([{ camera, offsetMinutes: 60 }]);
    expect(cameraPhotos(await savedClocks(page), camera).map((p) => p.time.instant)).toEqual(["11:11", "11:14", "11:17"].map(utc3));
  });
});
