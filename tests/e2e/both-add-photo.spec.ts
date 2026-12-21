import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, shownImage, widthOf } from "./card-helpers";
import {
  cancelButton, choice, editButton, editTrip, moveButton, moveDialog, onPhone, openEdit, openEditTrip, photoToggle, photoToggles, placeButton, save, saveButton, saved, savedLog, shot, surface, todoButton, utc, withLogs, type EditPhoto, type EditTrip,
} from "./edit-helpers";
import { copyName, fixturePaths, holdReads, installReadGate, releaseReads, savedTrip, sha256, type Fixture } from "./import-helpers";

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

const card = logById;
const cards = (page: Page) => page.locator("[data-log-id]");

const manifest = JSON.parse(readFileSync(new URL("../fixtures/photos/manifest.json", import.meta.url), "utf8")) as Fixture[];
const fixture = (file: string): Fixture => {
  const f = manifest.find((m) => m.file === file);
  if (!f) throw new Error(`no fixture ${file}`);
  return f;
};

const addPhotoButton = (form: Locator) => form.getByRole("button", { name: "Add photo", exact: true });
/** A new photo's tile, by its own time: "New photo, 10:10". */
const newTile = (form: Locator, hhmm: string) => {
  const name = `New photo, ${hhmm}`;
  return form.getByRole("img", { name, exact: true }).or(form.getByLabel(name, { exact: true }));
};
const newTiles = (form: Locator) => form.getByRole("img", { name: /^New photo, / }).or(form.getByLabel(/^New photo, /));
/** The "new" marks shown on the form's new photos. */
const newMarks = (form: Locator) => form.getByText("new", { exact: true });
const line = (form: Locator, text: string) => form.getByText(text, { exact: true });

/** Opens the picker from the form's "Add photo" and chooses `files` (fixture names) in it. */
async function addPhotos(page: Page, form: Locator, files: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await addPhotoButton(form).click();
  const picker = await chooser;
  // The same picker "Import photos" opens: photos, several at once.
  expect(picker.isMultiple()).toBe(true);
  expect(await picker.element().getAttribute("accept")).toContain("image/");
  await picker.setFiles(fixturePaths(files));
}

/**
 * `editTrip` with some photos' content made that of a fixture, so choosing the fixture chooses a
 * photo already in the trip ("Duplicates"):
 * - m1, morning's 10:00 at the Temple, is gps-and-zone.jpg;
 * - m3, morning's 10:20 at the Temple, is visit-a-fourth.jpg;
 * - l1, lunch's only photo at the Garden, is large.jpg;
 * - b2, burst's 15:04 with no place, is no-gps-burst.jpg.
 */
const sameAs: Record<string, string> = { m1: "gps-and-zone.jpg", m3: "visit-a-fourth.jpg", l1: "large.jpg", b2: "no-gps-burst.jpg" };
const dupTrip: EditTrip = { ...editTrip, photos: editTrip.photos.map((p): EditPhoto => (sameAs[p.id] ? { ...p, contentHash: sha256(sameAs[p.id] ?? "") } : p)) };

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

test("Cancel discards the photos added, and the form opens again without them", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();

  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect(card(page, "lunch")).toContainText("1 photo");
  expect(await saved(page)).toEqual(editTrip);

  // On a phone the sheet stays open on the log after Cancel.
  const where = surface(page, "lunch", "Garden");
  await editButton(where).click();
  await expect(saveButton(where)).toBeVisible();
  const again = where;
  await expect(newTiles(again)).toHaveCount(0);
  await expect(again).not.toContainText("visit-a-second.jpg");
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

// "its own coordinates, even far from the log's place: the user chose the log, so it goes there
// and is not marked estimated. The log keeps its place".
test("a photo taken far from the log's place goes into that log, which keeps its place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  // rotated.jpg was taken at the Garden, about 3.7 km from the Temple.
  await addPhotos(page, form, ["rotated.jpg"]);
  await expect(line(form, "rotated.jpg will be added to Temple (place chosen by you). It keeps its own time 16:10.")).toBeVisible();
  await save(form);

  await expect(card(page, "morning")).toContainText("Temple");
  await expect(card(page, "morning")).toContainText("10:00 – 16:10");
  await expect(card(page, "morning")).toContainText("4 photos");
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
  const trip = await saved(page);
  const added = trip.photos.find((p) => p.contentHash === sha256("rotated.jpg"));
  expect(added).toMatchObject({ logId: "morning", coords: { kind: "present" } });
  expect(added?.coords.lat).toBeCloseTo(25 + 4 / 60, 3);
  expect(added?.estimated).toBeUndefined();
  expect(trip.logs.find((l) => l.id === "morning")?.placeId).toBe("temple");
  expect(trip.places).toEqual(editTrip.places);
});

test("in a log with no place, a new photo's line says it will be added to this log", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "late", "Note");
  await addPhotos(page, form, ["visit-a-second.jpg", "visit-a-fourth.jpg"]);

  await expect(line(form, "visit-a-second.jpg will be added to this log. It keeps its own time 10:10.")).toBeVisible();
  await expect(line(form, "visit-a-fourth.jpg is already in this trip, at Temple on Day 1. It will move to this log.")).toBeVisible();
  await save(form);

  await expect(card(page, "late")).toContainText("3 photos");
  await expect(card(page, "late")).toContainText("To do");
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.contentHash === sha256("visit-a-second.jpg"))?.logId).toBe("late");
});

// "A log without photos" (timeline.md, "Time"): its time is always the user's; "A log written by
// hand keeps its time as the user's and keeps vouching for its place".
test("a log written by hand offers Add photo, and keeps its time, then marked 'set by you'", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "note")).not.toContainText("set by you");
  const form = await openEdit(page, "note", "Temple");
  await expect(photoToggles(form)).toHaveCount(0);
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();
  await expect(line(form, "visit-a-second.jpg will be added to Temple (place chosen by you). It keeps its own time 10:10.")).toBeVisible();
  await save(form);

  await expect(card(page, "note")).toContainText("19:00");
  await expect(card(page, "note")).toContainText("1 photo");
  await expect(card(page, "note")).toContainText("set by you");
  await expect.poll(async () => (await savedLog(page, "note"))?.timeSetByUser).toBe(true);
  expect((await savedLog(page, "note"))?.description).toBe("Tea");
  expect(await savedLog(page, "note")).toMatchObject({ time: { instant: utc("19:00") }, placeId: "temple", placeSetByUser: true, photosSetByUser: true });
});

test("a time the user set stays when a photo is added before it", async ({ page }) => {
  const set = withLogs({ lunch: { time: { instant: utc("12:30"), zone: "+08:00", zoneSource: "metadata" }, timeSetByUser: true } });
  await openEditTrip(page, set);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await save(form);

  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect(card(page, "lunch")).toContainText("12:30");
  await expect(card(page, "lunch")).toContainText("set by you");
  await expect.poll(async () => (await savedLog(page, "lunch"))?.photosSetByUser).toBe(true);
  expect((await savedLog(page, "lunch"))?.time.instant).toBe(utc("12:30"));
});

test("several photos chosen at once each show marked new with their own line, and Save adds them all", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg", "visit-a-fourth.jpg", "rotated.jpg"]);

  await expect(newTiles(form)).toHaveCount(3);
  await expect(newMarks(form)).toHaveCount(3);
  for (const [file, hhmm] of [["visit-a-second.jpg", "10:10"], ["visit-a-fourth.jpg", "10:30"], ["rotated.jpg", "16:10"]] as const) {
    await expect(newTile(form, hhmm)).toBeVisible();
    await expect(line(form, `${file} will be added to Garden (place chosen by you). It keeps its own time ${hhmm}.`)).toBeVisible();
  }
  await save(form);

  await expect(card(page, "lunch")).toContainText("4 photos");
  await expect(card(page, "lunch")).toContainText("10:10 – 16:10");
  await expect.poll(async () => (await saved(page)).photos.filter((p) => p.logId === "lunch").length).toBe(4);
});

test("a photo chosen twice gets one line and is added once", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();
  await addPhotos(page, form, ["visit-a-second.jpg"]);

  const text = "visit-a-second.jpg will be added to Garden (place chosen by you). It keeps its own time 10:10.";
  await expect(line(form, text)).toHaveCount(1);
  await expect(newTiles(form)).toHaveCount(1);
  await save(form);

  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
});

// "A photo with no capture time shows its file's time ... the log is on the to-do list for 'time
// may be wrong' exactly when its time follows a photo whose time came from the file".
test("a photo with no time of its own shows its file's time, and the log it leads goes on the to-do list", async ({ page }) => {
  const night: EditTrip = {
    ...editTrip,
    logs: [...editTrip.logs, { id: "night", time: { instant: utc("21:00"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("09:00"), placeId: "temple" }],
    photos: [...editTrip.photos, { id: "n1", logId: "night", contentHash: "0000000000ff".padEnd(64, "c"), time: { instant: utc("21:00"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: 25.0333, lng: 121.5 } }],
  };
  await openEditTrip(page, night);
  await expect(todoButton(page)).toHaveText("To do · 5");
  const form = await openEdit(page, "night", "Temple");
  // no-metadata.jpg has no capture time; its file was saved at 20:03 in Taipei.
  await addPhotos(page, form, ["no-metadata.jpg"]);
  await expect(newTile(form, "20:03")).toBeVisible();
  await expect(line(form, "no-metadata.jpg will be added to Temple (place chosen by you). No time in the photo, so it shows the file's time 20:03.")).toBeVisible();
  await save(form);

  await expect(card(page, "night")).toContainText("20:03 – 21:00");
  await expect(card(page, "night")).toContainText("To do");
  // The night's two photos now count, as the to-do count counts photos.
  await expect(todoButton(page)).toHaveText("To do · 7");
  await expect.poll(async () => (await savedLog(page, "night"))?.todo).toEqual(["time-from-file"]);
  const trip = await saved(page);
  expect(trip.photos.find((p) => p.contentHash === sha256("no-metadata.jpg"))).toMatchObject({ logId: "night", timeSource: "file", time: { instant: "2026-10-01T12:03:00Z" } });
});

// photo-import.md, "Time may be wrong": "The reason also clears when a photo added by hand gives
// the log a time of its own."
test("a photo with its own time added before a file time clears the log's 'time may be wrong'", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "filetime")).toContainText("To do");
  const form = await openEdit(page, "filetime", "Garden");
  await addPhotos(page, form, ["rotated.jpg"]);
  await expect(line(form, "rotated.jpg will be added to Garden (place chosen by you). It keeps its own time 16:10.")).toBeVisible();
  await save(form);

  // "Logs in the timeline": the file's time, 18:00, never stretches the card's range.
  await expect(card(page, "filetime").locator(".card-meta")).toContainText("16:10");
  await expect(card(page, "filetime").locator(".card-meta")).not.toContainText("18:00");
  await expect(card(page, "filetime")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 4");
  await expect.poll(async () => (await savedLog(page, "filetime"))?.todo ?? []).toEqual([]);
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

test("a photo already in a log with no place says so, and moves on Save", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["no-gps-burst.jpg"]);
  await expect(line(form, "no-gps-burst.jpg is already in this trip, in a log without a place on Day 1. It will move to Garden.")).toBeVisible();
  await save(form);

  await expect(card(page, "burst")).toContainText("1 photo");
  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "b2")?.logId).toBe("lunch");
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
  expect(await saved(page)).toEqual(dupTrip);
});

/** `dupTrip` with every photo of the morning, and the burst's and the late log's, a fixture's content. */
const allDup: EditTrip = {
  ...dupTrip,
  photos: dupTrip.photos.map((p): EditPhoto => ({ ...p, ...(({ m2: "gps-no-zone.jpg", b1: "no-gps.jpg", z1: "no-gps-moved.jpg" } as Record<string, string>)[p.id] && { contentHash: sha256(({ m2: "gps-no-zone.jpg", b1: "no-gps.jpg", z1: "no-gps-moved.jpg" } as Record<string, string>)[p.id] ?? "") }) })),
};

test("every photo of a log chosen together is refused, each line saying so", async ({ page }) => {
  await openEditTrip(page, allDup);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["gps-and-zone.jpg", "gps-no-zone.jpg", "visit-a-fourth.jpg"]);
  for (const file of ["gps-and-zone.jpg", "gps-no-zone.jpg", "visit-a-fourth.jpg"]) {
    await expect(line(form, `${file} would leave its log at Temple on Day 1 with no photos. A log keeps at least one photo, so move it from there.`)).toBeVisible();
  }
  await expect(newTiles(form)).toHaveCount(0);
  await save(form);
  expect(await saved(page)).toEqual(allDup);
});

test("a photo that would empty a log with no place says so without a place", async ({ page }) => {
  await openEditTrip(page, allDup);
  const form = await openEdit(page, "morning", "Temple");
  await addPhotos(page, form, ["no-gps-moved.jpg", "no-gps.jpg", "no-gps-burst.jpg"]);
  await expect(line(form, "no-gps-moved.jpg would leave its log without a place on Day 1 with no photos. A log keeps at least one photo, so move it from there.")).toBeVisible();
  // The burst's two photos were chosen together, so both are refused.
  await expect(line(form, "no-gps.jpg would leave its log without a place on Day 1 with no photos. A log keeps at least one photo, so move it from there.")).toBeVisible();
  await expect(line(form, "no-gps-burst.jpg would leave its log without a place on Day 1 with no photos. A log keeps at least one photo, so move it from there.")).toBeVisible();
  await expect(newTiles(form)).toHaveCount(0);
});

test("with new photos in the form, selecting every photo the log had still disables Move", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();
  for (const hhmm of ["10:00", "10:10", "10:20"]) await photoToggle(form, hhmm).click();
  await expect(moveButton(form)).toBeDisabled();
  await expect(form.getByText("A log keeps at least one photo.", { exact: true })).toBeVisible();
});

test("a photo of this log selected to move, then chosen again, is already in this log, and Save sends it where Move did", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button").filter({ hasText: "12:00" }).click();
  await addPhotos(page, form, ["visit-a-fourth.jpg"]);
  await expect(line(form, "visit-a-fourth.jpg is already in this log.")).toBeVisible();
  await expect(newTiles(form)).toHaveCount(0);
  await save(form);

  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "m3")?.logId).toBe("lunch");
  await expect(card(page, "morning")).toContainText("2 photos");
  await expect(card(page, "lunch")).toContainText("2 photos");
});

test("a photo moving in from another log shows a tile marked new, and no tile holds a button", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-fourth.jpg", "visit-a-second.jpg"]);
  await expect(newTile(form, "10:20")).toBeVisible();
  await expect(newTile(form, "10:10")).toBeVisible();
  await expect(newMarks(form)).toHaveCount(2);
  await expect(newTile(form, "10:20").getByRole("button")).toHaveCount(0);
  await expect(newTile(form, "10:10").getByRole("button")).toHaveCount(0);
});

test("a line names the place the form will save the log at, so changing the place first changes it", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await placeButton(form).click();
  await choice(page, "Temple").click();
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(line(form, "visit-a-second.jpg will be added to Temple (place chosen by you). It keeps its own time 10:10.")).toBeVisible();
});

test("a photo already in this log says so, and Save changes nothing", async ({ page }) => {
  await openEditTrip(page, dupTrip);
  const form = await openEdit(page, "morning", "Temple");
  await addPhotos(page, form, ["gps-and-zone.jpg"]);
  await expect(line(form, "gps-and-zone.jpg is already in this log.")).toBeVisible();
  await expect(newTiles(form)).toHaveCount(0);
  await save(form);

  await expect(card(page, "morning")).toContainText("3 photos");
  expect(await saved(page)).toEqual(dupTrip);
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

// "Duplicates": a HEIC already in the trip is the same photo by its hash, so adding it moves it.
test("a HEIC already in another log says where it is and moves on Save", async ({ page }) => {
  const heicTrip: EditTrip = { ...editTrip, photos: editTrip.photos.map((p): EditPhoto => (p.id === "m3" ? { ...p, contentHash: sha256("iphone.heic") } : p)) };
  await openEditTrip(page, heicTrip);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["iphone.heic"]);
  await expect(line(form, "iphone.heic is already in this trip, at Temple on Day 1. It will move to Garden.")).toBeVisible({ timeout: 15_000 });
  await expect(form).not.toContainText("will be added");
  await save(form);

  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "m3")?.logId).toBe("lunch");
  const trip = await saved(page);
  expect(trip.photos).toHaveLength(heicTrip.photos.length);
  expect(trip.photos.filter((p) => p.contentHash === sha256("iphone.heic"))).toHaveLength(1);
});

// "A file that is not a photo, or a photo the app cannot open yet, is not added and its line says
// why, in the words of an import's summary". TIFF is still not supported (photo-import.md,
// "Reading metadata").
test("a file that is not a photo and a format not supported yet are not added, each line saying why", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["notes.txt", "unsupported.tiff"]);

  await expect(line(form, "notes.txt can't be added: not a photo.")).toBeVisible();
  await expect(line(form, "unsupported.tiff can't be added: TIFF, a format not supported yet.")).toBeVisible();
  await expect(newTiles(form)).toHaveCount(0);
  await save(form);

  await expect(card(page, "lunch")).toContainText("1 photo");
  expect(await saved(page)).toEqual(editTrip);
});

// photo-import.md, "When something fails": a HEIC that neither the browser nor the app's decoder
// can read could not be read, and shows its error as any photo that cannot be read does.
test("a damaged HEIC shows its error and is not added, not called a format not supported yet", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["damaged.heic", "visit-a-second.jpg"]);

  await expect(page.getByRole("alert")).toContainText("Couldn't read damaged.heic", { timeout: 15_000 });
  await expect(form).not.toContainText("not supported");
  await expect(newTiles(form)).toHaveCount(1);
  await expect(newTile(form, "10:10")).toBeVisible();
});

// "one that cannot be read shows its error as itself" (implementation-guidelines.md, "Errors").
test("a photo that cannot be read shows its error, is not added, and the form stays", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["damaged.jpg", "visit-a-second.jpg"]);

  await expect(page.getByRole("alert")).toContainText("Couldn't read damaged.jpg");
  await expect(saveButton(form)).toBeVisible();
  await expect(newTiles(form)).toHaveCount(1);
  await expect(newTile(form, "10:10")).toBeVisible();
  await save(form);

  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
});

test("Save waits while the photos chosen are being read", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await holdReads(page);
  await addPhotos(page, form, ["visit-a-second.jpg"]);

  await expect(saveButton(form)).toBeDisabled();
  await releaseReads(page);
  await expect(newTile(form, "10:10")).toBeVisible();
  await expect(saveButton(form)).toBeEnabled();
  await save(form);
  await expect.poll(async () => (await saved(page)).photos.length).toBe(editTrip.photos.length + 1);
});

test("a save that fails keeps the form with its new photos, and saving again adds them", async ({ page }) => {
  // Writing trip.json fails once the test says so, as a full disk would.
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && (window as unknown as { failSaving?: boolean }).failSaving === true) {
        return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      }
      return create.call(this, options);
    };
  });
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await addPhotos(page, form, ["visit-a-second.jpg"]);
  await expect(newTile(form, "10:10")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await saveButton(form).click();

  await expect(page.getByRole("alert")).toBeVisible();
  await expect(saveButton(form)).toBeVisible();
  await expect(newTile(form, "10:10")).toBeVisible();
  await expect(line(form, "visit-a-second.jpg will be added to Garden (place chosen by you). It keeps its own time 10:10.")).toBeVisible();
  expect(await saved(page)).toEqual(editTrip);

  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await save(form);
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.contentHash === sha256("visit-a-second.jpg"))?.logId).toBe("lunch");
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
