import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { shownImage, widthOf } from "./card-helpers";
import { editTrip, onPhone, openEdit, openEditTrip, photoToggles, save, saveButton, saved, shot, utc } from "./edit-helpers";
import { copyName, savedTrip, sha256, type Fixture } from "./import-helpers";
import { card, newTile, newTiles, newMarks, line, addPhotos, dupTrip } from "./add-photo-shared";

// Adding photos to a log by hand: spec/features/timeline.md, "Editing a log", "Adding photos" and
// its sub-bullets; spec/features/photo-import.md, "Overview" (a photo added by hand is read as an
// import reads it and goes into the log the user chose), "Duplicates" (one already in the trip
// moves), "Dealing with the to-do list", "Time may be wrong", "When something fails". The trip is
// edit-helpers.ts's editTrip, a day in Taipei: morning at the Temple (10:00, 10:10 estimated,
// 10:20), lunch at the Garden (12:00), burst and late with no place, filetime at the Garden (18:00,
// its time from the file) and note at the Temple, written by hand. Rules with many cases are in
// src/domain/edit.test.ts, "editLog adding photos" and "addedPhotoFate".
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - a button "Add photo" in the form's Photos field, in a log with photos or without. It opens the
//   device's picker for photos (a file input taking images, several at once);
// - each new photo is a tile in the form's photos, named "New photo, HH:MM" for assistive
//   technology and showing "new"; it is not a toggle and cannot be selected to move;
// - one line per photo chosen under the photos, in the exact words below; a file chosen twice
//   gets one line;
// - a file that cannot be read shows the app's error notice, "Couldn't read <file>".
test.use({ timezoneId: "Asia/Taipei" });
const cards = (page: Page) => page.locator("[data-log-id]");

const manifest = JSON.parse(readFileSync(new URL("../fixtures/photos/manifest.json", import.meta.url), "utf8")) as Fixture[];
const fixture = (file: string): Fixture => {
  const f = manifest.find((m) => m.file === file);
  if (!f) throw new Error(`no fixture ${file}`);
  return f;
};

test("adds a new photo to a log: it shows marked new with what Save will do, and Save puts it in the log with its own time", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);

  await expect(newTile(form, "10:10")).toBeVisible();
  await expect(newMarks(form)).toHaveCount(1);
  await expect(line(form, "visit-a-second.jpg will be added to Garden (place chosen by you). It keeps its own time 10:10.")).toBeVisible();
  // A new photo cannot be selected to move: the log's one photo stays the only toggle.
  await expect(photoToggles(form)).toHaveCount(1);
  await expect(form.getByRole("checkbox", { name: /New photo/ })).toHaveCount(0);
  await shot(page, "add-photo-new.png");
  // Nothing is saved until Save.
  expect((await saved(page)).photos.length).toBe(editTrip.photos.length);
  await save(form);

  // The log's time follows its earliest photo, now the one added.
  await expect(card(page, "lunch")).toContainText("10:10 – 12:00");
  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect(card(page, "lunch")).toContainText("Garden");
  await expect(cards(page)).toHaveCount(editTrip.logs.length);

  const hash = sha256("visit-a-second.jpg");
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
  const trip = await saved(page);
  const added = trip.photos.find((p) => p.contentHash === hash);
  expect(added).toMatchObject({ id: `photo-${hash}`, logId: "lunch", time: { instant: utc("10:10"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present" } });
  expect(added?.estimated).toBeUndefined();
  expect(trip.logs.find((l) => l.id === "lunch")).toMatchObject({ placeId: "garden", photosSetByUser: true, time: { instant: utc("10:10") } });
  expect(trip.logs.find((l) => l.id === "lunch")?.timeSetByUser).toBeUndefined();
  // Its reduced copy is written, as an import's is.
  expect(Object.keys((await savedTrip(page)).photos)).toContain(copyName(fixture("visit-a-second.jpg")));

  // It is kept, and its copy loads, after a reload.
  await page.reload();
  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect(card(page, "lunch")).toContainText("10:10 – 12:00");
  if (!onPhone()) await card(page, "lunch").getByRole("button", { name: /^Show photo \d+, 10:10/ }).click();
  await expect(card(page, "lunch").getByText("Photo not loaded")).toHaveCount(0);
  await expect.poll(async () => widthOf(page, await shownImage(card(page, "lunch")))).toBeGreaterThan(0);
});

test("Escape discards the photos added as Cancel does", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(saveButton(form)).toHaveCount(0);
  await expect(card(page, "lunch")).toContainText("1 photo");
  expect(await saved(page)).toEqual(editTrip);
});

// "Duplicates": "Adding such a photo to a log by hand moves it there instead."
test("a photo already in another log says where it is and moves on Save, not copied", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-fourth.jpg"]);
  await expect(line(form, "visit-a-fourth.jpg is already in this trip, at Temple on Day 1. It will move to Garden.")).toBeVisible();
  await expect(form).not.toContainText("will be added");
  await line(form, "visit-a-fourth.jpg is already in this trip, at Temple on Day 1. It will move to Garden.").scrollIntoViewIfNeeded();
  await shot(page, "add-photo-duplicate.png");
  await save(form);

  await expect(card(page, "lunch")).toContainText("10:20 – 12:00");
  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect(card(page, "morning")).toContainText("10:00 – 10:10");
  await expect(card(page, "morning")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "m3")?.logId).toBe("lunch");
  const trip = await saved(page);
  expect(trip.photos).toHaveLength(dupTrip.photos.length);
  expect(trip.photos.filter((p) => p.contentHash === sha256("visit-a-fourth.jpg"))).toHaveLength(1);
  expect(trip.logs.find((l) => l.id === "morning")).toMatchObject({ photosSetByUser: true });
  expect(trip.logs.find((l) => l.id === "lunch")).toMatchObject({ photosSetByUser: true, placeId: "garden" });
});

// "When it would leave its log with no photos ... it is not added, and its line says so".
test("the only photo of another log is not added, and its line says to move it from there", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "morning", "Temple");
  await addPhotos(page, form, ["large.jpg"]);
  await expect(line(form, "large.jpg would leave its log at Garden on Day 1 with no photos. A log keeps at least one photo, so move it from there.")).toBeVisible();
  await expect(newTiles(form)).toHaveCount(0);
  await shot(page, "add-photo-refused.png");
  await save(form);

  await expect(card(page, "lunch")).toContainText("1 photo");
  await expect(card(page, "morning")).toContainText("3 photos");
  expect(await saved(page)).toEqual({ ...dupTrip, schemaVersion: 2 });
});

// photo-import.md, "Reading metadata": a HEIC is imported like any other photo, and adding a photo
// to a log is one of the times the app's own decoder is loaded for it. iphone.heic was taken at
// spot A, by the Temple, at 12:00.
test("adds a HEIC to a log like any other photo, with its own time, and writes its copy", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["iphone.heic"]);

  await expect(line(form, "iphone.heic will be added to Garden (place chosen by you). It keeps its own time 12:00.")).toBeVisible({ timeout: 15_000 });
  await expect(newTile(form, "12:00")).toBeVisible();
  await expect(form).not.toContainText("can't be added");
  await shot(page, "add-photo-heic.png");
  await save(form);

  await expect(card(page, "lunch")).toContainText("2 photos");
  const hash = sha256("iphone.heic");
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
  const added = (await saved(page)).photos.find((p) => p.contentHash === hash);
  expect(added).toMatchObject({ logId: "lunch", time: { instant: utc("12:00"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present" } });
  // Its copy is a JPEG named by the HEIC's time and the hash of the HEIC file (trip-format.md, "Layout").
  const copy = (await savedTrip(page)).photos[copyName(fixture("iphone.heic"))];
  expect(copy, "the HEIC's copy").toBeDefined();
  expect([...Buffer.from(copy ?? "", "base64").subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
});

// "Layout": a form open when the window crosses between the arrangements moves with its log, its
// values kept; new photos are among its values.
test("new photos stay in the form when the window crosses between phone and desktop", async ({ page }) => {
  await openEditTrip(page);
  const startedOnPhone = onPhone();
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();

  await page.setViewportSize(startedOnPhone ? { width: 1280, height: 800 } : { width: 412, height: 860 });
  const moved = startedOnPhone ? card(page, "lunch") : page.getByRole("dialog", { name: "Garden", exact: true });
  await expect(saveButton(moved)).toBeVisible();
  await expect(newTile(moved, "10:10")).toBeVisible();
  await expect(line(moved, "visit-a-second.jpg will be added to Garden (place chosen by you). It keeps its own time 10:10.")).toBeVisible();

  await save(moved);
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.contentHash === sha256("visit-a-second.jpg"))?.logId).toBe("lunch");
});
