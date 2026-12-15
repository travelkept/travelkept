import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { backToTrip, expectButtonsOnOwnLine, gapControl, openEditTrip, openTodo, saved, shot, todoButton, todoHeading, type EditTrip } from "./edit-helpers";
import exifr from "exifr";
import { chooseImport, createTrip, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, savedTrip, sha256, spots } from "./import-helpers";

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

const camera = "SONY ILCE-6000";
const phone = "Google Pixel 8";
const phoneFiles = ["c-0945", "c-1005", "c-1029", "c-1045", "d-1100", "d-1114", "d-1120", "d-1135"].map((f) => `clock-phone-${f}.jpg`);
const sonyFiles = ["1011", "1014", "1017", "1020", "1023"].map((f) => `clock-sony-${f}.jpg`);

const temple = { id: "temple", lat: spots.C.lat, lng: spots.C.lng, name: "Longshan Temple", source: "search" };
const garden = { id: "garden", lat: spots.D.lat, lng: spots.D.lng, name: "Botanical Garden", source: "search" };
/** A trip with spot C and spot D named and nothing in it yet. */
const clockTrip: EditTrip = { schemaVersion: 1, trip: { id: "taipei-clocks", name: "Taipei clocks", homeZone: "Asia/Taipei" }, places: [temple, garden], logs: [], photos: [] };

const rowSentence = "Its photos sit about 1 hour before the phone's photos at the same places, so 5 of them are in Longshan Temple instead of Botanical Garden.";
const boxSentence = "Phone photos taken at the same places suggest this camera is 1 h 00 min behind.";
const warning = "At this amount its photos still don't line up with the phone's photos at the same places.";
const noCamera = "No photo in this trip says which camera took it.";

interface SavedPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: { instant: string; zone: string; zoneSource: string };
  timeSource: string;
  camera?: string;
  estimated?: string;
}
interface SavedClockTrip {
  trip: { cameraClocks?: { camera: string; offsetMinutes: number }[] };
  places: { id: string; name?: string }[];
  logs: { id: string; placeId?: string; time: { instant: string } }[];
  photos: SavedPhoto[];
}
const savedClocks = async (page: Page): Promise<SavedClockTrip> => (await savedTrip(page)).tripJson as unknown as SavedClockTrip;
const cameraPhotos = (t: SavedClockTrip, name: string) => t.photos.filter((p) => p.camera === name).sort((a, b) => a.time.instant.localeCompare(b.time.instant));
/** "2026-10-03T03:11:00Z" for 11:11 on 3 October 2026 at +08:00. */
const utc3 = (hhmm: string) => new Date(Date.parse(`2026-10-03T${hhmm}:00+08:00`)).toISOString().replace(".000Z", "Z");
const placeOfPhoto = (t: SavedClockTrip, p: SavedPhoto) => t.logs.find((l) => l.id === p.logId)?.placeId;

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();
const openListButton = (page: Page) => summary(page).getByRole("button", { name: /^Open to-do list/ });

const cameraGroup = (page: Page) => page.getByRole("heading", { name: /^Camera clock may be wrong( · \d+)?$/ }).locator("xpath=ancestor::*[.//li][1]");
const cameraRow = (page: Page, name = camera) => cameraGroup(page).getByRole("listitem").filter({ hasText: name });
const correctButton = (where: Locator) => where.getByRole("button", { name: /^Correct clock(…|\.\.\.)$/ });
const rightButton = (where: Locator) => where.getByRole("button", { name: "Clock is right", exact: true });

const correction = (page: Page) => page.getByRole("dialog", { name: "Correct a camera's clock", exact: true });
const amount = (dialog: Locator) => dialog.getByLabel("Amount", { exact: true });
const stepper = (dialog: Locator, name: "Fewer hours" | "More hours" | "Fewer minutes" | "More minutes") => dialog.getByRole("button", { name, exact: true });
const direction = (dialog: Locator, name: "Behind" | "Ahead") => dialog.getByRole("radio", { name, exact: true }).or(dialog.getByRole("button", { name, exact: true }));
const moveButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Move \d+ photos?$/ });
const useButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Use [+−]\d+ h \d\d min$/ });
/** Whether a radio or toggle button is the chosen one. */
const isOn = (el: Locator) =>
  el.evaluate((e) => (e instanceof HTMLInputElement && e.checked) || e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-pressed") === "true");

const clocksList = (page: Page) => page.getByRole("dialog", { name: "Camera clocks", exact: true });
const cameraChoice = (page: Page, name: string) => clocksList(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });
const tripMenuItem = (page: Page) => page.getByText(/^Camera clocks(…|\.\.\.)$/);
async function openCameraClocks(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await tripMenuItem(page).click();
  await expect(clocksList(page)).toBeVisible();
}

/** A log card in the timeline, by a time it shows. */
const cardAt = (page: Page, hhmm: string) => page.locator("[data-log-id]").filter({ hasText: hhmm });

/** Opens the trip with spots C and D named, imports `files` into it, and closes the summary unless told not to. */
async function importClockFixtures(page: Page, files: string[], { close = true } = {}): Promise<void> {
  await openEditTrip(page, clockTrip);
  await importFiles(page, fixturePaths(files));
  if (close) await closeSummary(page);
}

/** Imports the phone's and the camera's photos, opens the to-do list and the camera's correction. */
async function openCorrectionFromRow(page: Page): Promise<Locator> {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await openTodo(page);
  await correctButton(cameraRow(page)).click();
  const dialog = correction(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A trip of the camera's first three photos alone: no phone, so no reference clock and no suggestion. */
async function cameraOnlyTrip(page: Page): Promise<void> {
  await createTrip(page);
  await importFiles(page, fixturePaths(sonyFiles.slice(0, 3)));
  await closeSummary(page);
}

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
  await openEditTrip(page, clockTrip);
  // Every place the imports make is named, so only the camera is left to do.
  await page.evaluate(() => {
    const fake = (window as unknown as { pointsOfInterest?: { answer(c: unknown[]): void } }).pointsOfInterest;
    if (!fake) throw new Error("No fake points of interest on window.pointsOfInterest");
    fake.answer([{ name: "Taipei corner", tag: "amenity=cafe", distanceMeters: 8, providerId: "osm:N1" }]);
  });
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

// ---- Cases the coverage audit found untested.

/** Opens "Camera clocks…" unless choosing a camera left it open. */
async function showCameraClocks(page: Page): Promise<void> {
  await expect(correction(page)).toHaveCount(0);
  if (!(await clocksList(page).isVisible())) await openCameraClocks(page);
}

/** Opens a camera's correction from "Camera clocks…". */
async function openCorrectionFromList(page: Page, name: string): Promise<Locator> {
  await showCameraClocks(page);
  await cameraChoice(page, name).click();
  const dialog = correction(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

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
