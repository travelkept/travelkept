import { expect, test, type Page } from "@playwright/test";
import { logById, mainPhoto, selectLog, shownImage, storeTrip, thumbnails } from "./card-helpers";
import { onPhone } from "./edit-helpers";
import { anyViewer, beijingTrip, largePhoto, palaceGroup } from "./group-helpers";
import { chooseImport, fixturePaths } from "./import-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { mapArea, pin } from "./map-helpers";
import { boxesNow } from "./layout-helpers";
import { palace } from "./group-open-shared";
import {
  fileEnd, gatePhotoReads, hangzhouPhoto, holdPhotos, longTripFile, longTripLog, openHangzhou, photoReads, picturesShown, readsAtLeast, releasePhotos, wordsLook,
} from "./photos-fill-in-shared";
import { ana, guardGoogle } from "./sign-in-shared";
import { attachDrive, closePanel, driveTrip, sharedDrive, signInAndUpload, SYNC_MS, syncNow } from "./sync-shared";
import { backToTrips, lisbon, listHeading, openFromList, seed, storedJson, tripHeading } from "./trip-list-shared";

// A trip opens without waiting for its photos (spec/features/trips.md, "Several trips",
// "Opening"; spec/features/timeline.md, "Layout", "Photos at both sizes"): the trip, its map,
// cards and pins show once trip.json is read; photos fill in afterwards, those in view first; a
// photo still loading holds its place with no words; only a copy that did not load says "Photo not
// loaded", and a copy that could not be read is an error, said once. A cover still loading counts
// as loaded, and one whose copy then fails gives way to the next (photo-import.md, "Marks in the
// timeline"). Photo reads are held by a stand-in for a slow disk (photos-fill-in-shared.ts).
test.use({ timezoneId: "Asia/Shanghai" });

guardGoogle();

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** The open log's large photo: a phone's sheet, a desktop's card. */
const openLog = (page: Page, id: string) => (onPhone() ? page.locator(".sheet") : logById(page, id));

test("shows the trip, its cards and pins before any photo is read, then fills the photos in", async ({ page }) => {
  await gatePhotoReads(page);
  await openHangzhou(page);
  const lake = logById(page, "lake");
  const temple = logById(page, "temple");

  await expect(lake).toContainText("West Lake");
  await expect(temple).toContainText("Lingyin Temple");
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await expect(pin(page, "West Lake")).toBeAttached();
  await expect(pin(page, "Lingyin Temple")).toBeAttached();
  // Nothing loaded yet, and nothing says a photo did not load: it is still loading.
  expect(await picturesShown(page)).toBe(0);
  await expect(page.getByText("Photo not loaded")).toHaveCount(0);
  const loadingLook = await wordsLook(lake, "West Lake");
  const loadingBoxes = await boxesNow(lake, temple);
  await shot(page, "photos-loading.png");

  await releasePhotos(page);
  await expect.poll(() => shownImage(lake)).toMatch(/^blob:/);
  await expect.poll(() => shownImage(temple)).toMatch(/^blob:/);
  await expect(page.getByText("Photo not loaded")).toHaveCount(0);
  // Nothing moved when the photos arrived, and a phone card's words kept their look over the photo.
  expect(await boxesNow(lake, temple)).toEqual(loadingBoxes);
  if (onPhone()) expect(await wordsLook(lake, "West Lake")).toBe(loadingLook);
  await shot(page, "photos-filled-in.png");
});

test("reads the photos in view first, and those brought into view next", async ({ page }) => {
  await gatePhotoReads(page);
  await openLongTrip(page);

  // On opening, the first log is current: its photos and its neighbours' are asked for first.
  await readsAtLeast(page, 1);
  await page.waitForTimeout(300);
  const started = await photoReads(page);
  expect(started.length).toBeGreaterThan(0);
  expect(started.some((f) => f.endsWith(longTripFile(1))), "the current log's cover is among the first reads").toBe(true);
  if (onPhone()) for (const f of started) expect(longTripLog(f), `${f} is near the current log`).toBeLessThanOrEqual(3);

  // Bring a far card into view: on a phone it becomes current; on a desktop it is scrolled to.
  const far = logById(page, "l30");
  if (onPhone()) await far.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  else await far.evaluate((el) => { el.scrollIntoView({ block: "center", behavior: "instant" }); });
  await page.waitForTimeout(900);
  const before = (await photoReads(page)).length;

  await releasePhotos(page);
  const after = (await readsAtLeast(page, 80)).slice(before);
  const farCover = after.findIndex((f) => f.endsWith(longTripFile(61)));
  expect(farCover, "the far card's cover is read").toBeGreaterThanOrEqual(0);
  // Everything read before the far card's cover is near it: the rest waits.
  for (const f of after.slice(0, farCover)) expect(Math.abs(longTripLog(f) - 30), `${f} read before the far card's photo`).toBeLessThanOrEqual(onPhone() ? 3 : 8);
  if (onPhone()) {
    const farSecond = after.findIndex((f) => f.endsWith(longTripFile(62)));
    expect(farSecond, "the far card's second photo is read").toBeGreaterThanOrEqual(0);
    for (const f of after.slice(0, farSecond)) expect(Math.abs(longTripLog(f) - 30), `${f} read before the current log's photos`).toBeLessThanOrEqual(3);
  }
});

// photo-import.md, "Marks in the timeline": a cover whose copy then fails to load gives way to the next.
test("shows a log's next photo as its cover once its first one's copy turns out missing, and the missing one says so", async ({ page }) => {
  await gatePhotoReads(page);
  await openHangzhou(page, ["lake-1"]);
  const lake = logById(page, "lake");
  await expect(lake.getByText("Photo not loaded")).toHaveCount(0);

  await releasePhotos(page);
  await expect.poll(() => shownImage(lake)).toMatch(/^blob:/);
  if (!onPhone()) await expect(mainPhoto(lake)).toHaveAccessibleName(/^Photo 2 of 2, 09:20/);
  await expect(lake.getByText("Photo not loaded")).toHaveCount(0);

  // The missing photo still counts, and its own tile says it did not load.
  await selectLog(lake);
  const open = openLog(page, "lake");
  await thumbnails(open).first().click();
  await expect(largePhoto(open)).toHaveAccessibleName(/^Photo 1 of 2, 09:00/);
  await expect(open.getByText("Photo not loaded")).toBeVisible();
  await shot(page, "cover-missing.png");
});

test("shows a group's next photo once its first stop's cover copy turns out missing", async ({ page }) => {
  await gatePhotoReads(page);
  const trip = beijingTrip([palaceGroup]);
  await storeTrip(page, trip, Object.fromEntries(trip.photos.filter((p) => p.id !== "a1").map((p) => [p.id, "gps-and-zone.jpg"])));
  const card = palace(page);
  await expect(card).toContainText("9 photos");

  await releasePhotos(page);
  await expect.poll(() => shownImage(card)).toMatch(/^blob:/);
  await expect(card.getByText("Photo not loaded")).toHaveCount(0);
  if (!onPhone()) await expect(largePhoto(card)).toHaveAccessibleName(/^Photo 2 of 9, 11:25/);
  await shot(page, "group-cover-missing.png");
});

test("says once that some photos couldn't be loaded, with the details, and loads the others", async ({ page }) => {
  await gatePhotoReads(page, { held: false, failing: [fileEnd(hangzhouPhoto("temple-1")), fileEnd(hangzhouPhoto("temple-2"))] });
  await openHangzhou(page);

  const notice = page.getByRole("alert").filter({ hasText: "Couldn't load some of this trip's photos" });
  await expect(notice).toHaveCount(1);
  await expect.poll(() => shownImage(logById(page, "lake"))).toMatch(/^blob:/);
  await expect.poll(async () => (await photoReads(page)).filter((f) => f.endsWith(fileEnd(hangzhouPhoto("temple-2")))).length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk could not be read (test)");
  await shot(page, "photos-could-not-load.png");
  // The notice's details cover the phone's row, so it is dismissed before the cards are used.
  await notice.getByRole("button", { name: "Dismiss" }).click();

  // The photos that could not be read show as not loaded, and still count.
  await selectLog(logById(page, "temple"));
  const open = openLog(page, "temple");
  await expect(largePhoto(open)).toHaveAccessibleName(/^Photo 1 of 2, 13:00/);
  await expect(open.getByText("Photo not loaded")).toBeVisible();

  // Once per opening: the trip opened again says so again.
  await backToTrips(page).first().click();
  await expect(listHeading(page)).toBeVisible();
  await expect(notice).toHaveCount(0);
  await openFromList(page, "Hangzhou day");
  await expect(notice).toHaveCount(1);
});

test("opens the viewer on a photo still loading as an empty stage, and shows the photo when it arrives", async ({ page }) => {
  await gatePhotoReads(page);
  await openHangzhou(page);
  const lake = logById(page, "lake");
  await selectLog(lake);
  await largePhoto(openLog(page, "lake")).click();
  const viewer = anyViewer(page);
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText("Photo not loaded")).toHaveCount(0);
  await shot(page, "viewer-loading.png");

  await releasePhotos(page);
  await expect.poll(() => shownImage(viewer)).toMatch(/^blob:/);
});

test("leaving a trip while its photos load is no error, and it opens again with its photos", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await gatePhotoReads(page);
  await openHangzhou(page);

  await backToTrips(page).first().click();
  await expect(listHeading(page)).toBeVisible();
  await releasePhotos(page);
  await openFromList(page, "Hangzhou day");
  await expect.poll(() => shownImage(logById(page, "lake"))).toMatch(/^blob:/);
  await expect.poll(() => shownImage(logById(page, "temple"))).toMatch(/^blob:/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});

// timeline.md, "Photos at both sizes", with sync.md: a sync that re-reads the open trip keeps the
// photos it already shows, those imported in this visit too, without reading them again.
test("keeps showing a photo imported in this visit after a sync re-reads the trip", async ({ page }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await gatePhotoReads(page, { held: false });
  await seed(page, { lisbon });
  await signInAndUpload(page, ana);
  await closePanel(page);
  await openFromList(page, "Lisbon");

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect.poll(async () => ((await storedJson(page, "lisbon")).logs as { id: string }[]).length).toBe(1);
  const logId = ((await storedJson(page, "lisbon")).logs as { id: string }[])[0]?.id ?? "";
  const card = logById(page, logId);
  await expect.poll(() => shownImage(card)).toMatch(/^blob:/);
  await expect.poll(async () => (await driveTrip(shared, "lisbon"))?.photos.length, { timeout: SYNC_MS }).toBe(1);

  // Another device renames the trip; this one's next sync re-reads it while copies cannot be read.
  await holdPhotos(page);
  const text = await shared.drive.read("lisbon/trip.json")?.text();
  const record = JSON.parse(text ?? "{}") as { trip: Record<string, unknown> };
  record.trip = { ...record.trip, name: "Lisbon in spring", changedAt: new Date().toISOString() };
  shared.drive.put("lisbon/trip.json", JSON.stringify(record, null, 2));
  await syncNow(page);

  await expect(tripHeading(page, "Lisbon in spring")).toBeVisible({ timeout: SYNC_MS });
  await expect.poll(() => shownImage(card)).toMatch(/^blob:/);
  await expect(page.getByText("Photo not loaded")).toHaveCount(0);
});

