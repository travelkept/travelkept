import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTrip, createTripAndImport, expectCardMeta, expectedLogs, fixtureBytes, fixturePaths, importFiles, logCard, logOf, spots } from "./import-helpers";

// One log per visit, as a user meets it: spec/features/photo-import.md, "Placing photos" ("Visits",
// "One log per visit", "No coordinates", "Photos that cannot be placed", "A photo whose time came
// from the file", "Later imports fill in") and "After import" ("Marks in the timeline");
// spec/features/timeline.md, "Layout"; spec/features/map.md, "Overview".
test.use({ timezoneId: "Asia/Taipei" });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
const pathsOf = (...files: string[]) => fixturePaths(files);
const cards = (page: Page) => page.locator("[data-log-id]");

async function importAll(page: Page) {
  await createTripAndImport(page);
  await closeSummary(page);
}

test("shows each visit as one card with all its photos, its time running from the first photo to the last", async ({ page }) => {
  await importAll(page);

  const logs = expectedLogs();
  await expect(cards(page)).toHaveCount(logs.length);
  for (const log of logs) await expectCardMeta(logCard(page, log), log);
  // Spot A: four photos with coordinates and the one estimated between them.
  await expect(logCard(page, logOf("gps-and-zone.jpg"))).toContainText("10:00 – 10:40");
  await expect(logCard(page, logOf("gps-and-zone.jpg")).locator(".photo-count")).toHaveText("5 photos");
  await page.screenshot({ path: test.info().outputPath("visit-cards.png"), animations: "disabled" });
});

// "Photos that cannot be placed": chained within five minutes, they share one log, one to-do item.
test("puts photos that cannot be placed, taken within five minutes, into one card on the to-do list", async ({ page }) => {
  await importAll(page);

  const burst = logCard(page, logOf("no-gps-burst.jpg"));
  await expect(burst).toHaveCount(1);
  await expect(burst).toContainText("15:00 – 15:04");
  await expect(burst.locator(".photo-count")).toHaveText("2 photos");
  await expect(burst).toContainText("To do");
});

// "A photo whose time came from the file": its own log, taking no part in chaining, even three
// minutes after a photo that cannot be placed.
test("keeps a photo whose time came from the file in a card of its own", async ({ page }) => {
  await importAll(page);

  await expectCardMeta(logCard(page, logOf("gps-zeroed.jpg")), logOf("gps-zeroed.jpg"));
  await expectCardMeta(logCard(page, logOf("no-metadata.jpg")), logOf("no-metadata.jpg"));
});

// "Marks in the timeline": opened, estimated photos are marked on their thumbnails, and the one
// shown carries an "Estimated" tag that explains, when tapped, why it was placed there.
// timeline.md, "Layout": the photo shown large has its own time beside its position.
test("opens a visit with every photo, marking the estimated one and explaining it on request", async ({ page }) => {
  await importAll(page);
  await logCard(page, logOf("no-gps.jpg")).click();
  const sheet = page.getByRole("dialog", { name: unnamed(spots.A) });
  await expect(sheet).toBeVisible();

  const thumbs = sheet.getByRole("button", { name: /^Show photo \d+, \d\d:\d\d/ });
  await expect(thumbs).toHaveCount(5);
  const estimated = sheet.getByRole("button", { name: /^Show photo \d+, \d\d:\d\d, estimated$/ });
  await expect(estimated).toHaveCount(1);
  await expect(estimated).toHaveAccessibleName(/^Show photo \d+, 10:20, estimated$/);
  for (const time of ["10:00", "10:10", "10:30", "10:40"]) {
    await expect(sheet.getByRole("button", { name: new RegExp(`^Show photo \\d+, ${time}$`) })).toHaveCount(1);
  }

  // It opens on the cover, placed from its own coordinates: no tag.
  await expect(sheet).toContainText(/10:00 · \d \/ 5/);
  await expect(sheet.getByRole("button", { name: "Estimated", exact: true })).toHaveCount(0);

  await estimated.click();
  await expect(sheet).toContainText(/10:20 · \d \/ 5/);
  const tag = sheet.getByRole("button", { name: "Estimated", exact: true });
  await expect(tag).toBeVisible();
  const why = sheet.getByText(/^This photo had no location\./);
  await expect(why).toHaveCount(0);
  await tag.click();
  await expect(why).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("visit-open-estimated.png"), animations: "disabled" });
  await tag.click();
  await expect(why).toHaveCount(0);

  // Another photo of the visit, placed from its own coordinates, carries no tag.
  await sheet.getByRole("button", { name: /^Show photo \d+, 10:30$/ }).click();
  await expect(sheet).toContainText(/10:30 · \d \/ 5/);
  await expect(sheet.getByRole("button", { name: "Estimated", exact: true })).toHaveCount(0);
});

// "Marks in the timeline": the cover, which is also what the place's pin shows, is the log's
// earliest photo placed from its own coordinates. Both photos at spot B were placed from their
// own coordinates, so this shows only that the earlier one is the cover: large.jpg (2048 wide
// once reduced), not rotated.jpg (200 wide once upright). Skipping an earlier estimated photo is
// checked below, on a trip written straight into storage.
test("covers a visit's card and its place's pin with its earliest photo", async ({ page }) => {
  await importAll(page);
  const visitB = logCard(page, logOf("large.jpg"));
  const pinB = page.getByRole("button", { name: unnamed(spots.B), exact: true });

  const cover = await shownImage(visitB);
  expect(await widthOf(page, cover)).toBe(2048);
  expect(await widthOf(page, await shownImage(pinB))).toBe(2048);
});

// "Later imports fill in": a later visit joins the log it would have joined, at the log's place
// within the visit's gap of a photo placed from its own coordinates.
test("adds a later import's photo to the card of the visit it belongs to, not a new card", async ({ page }) => {
  await createTrip(page);
  // Two visits to spot A, 40 minutes apart.
  await importFiles(page, pathsOf("gps-and-zone.jpg", "gps-no-zone.jpg"));
  await closeSummary(page);
  await expect(cards(page)).toHaveCount(2);

  await importFiles(page, pathsOf("visit-a-second.jpg"));
  await expect(summary(page)).toHaveAccessibleName("1 photo imported");
  await closeSummary(page);
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).filter({ hasText: "10:00 – 10:10" }).locator(".photo-count")).toHaveText("2 photos");
  await expect(cards(page).filter({ hasText: "10:40" }).locator(".photo-count")).toHaveText("1 photo");
});

// "One log per visit": two bursts a minute apart at one place, a little more than one step of a
// visit apart, are one visit's log even in one import. visit-a-burst.jpg is 56 m from
// gps-and-zone.jpg and outside the whole set (scripts/make-photo-fixtures.mjs).
test("shows two bursts a minute apart at one place, imported together, as one card", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, pathsOf("gps-and-zone.jpg", "visit-a-burst.jpg"));
  await expect(summary(page)).toHaveAccessibleName("2 photos imported");
  await closeSummary(page);

  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("10:00 – 10:01");
  await expect(cards(page).locator(".photo-count")).toHaveText("2 photos");
  await expect(page.getByRole("button", { name: unnamed(spots.A), exact: true })).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("visit-two-bursts.png"), animations: "disabled" });
});

// "Later imports fill in": a new photo that cannot be placed can join an earlier to-do row.
// "After import": the trip page's count of things to do counts photos.
test("adds a later import's photo that cannot be placed to the to-do card it chains with", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, pathsOf("no-gps-moved.jpg"));
  await closeSummary(page);
  await expect(page.getByRole("button", { name: "To do · 1" })).toBeVisible();

  await importFiles(page, pathsOf("no-gps-burst.jpg"));
  await closeSummary(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("15:00 – 15:04");
  await expect(cards(page).locator(".photo-count")).toHaveText("2 photos");
  await expect(cards(page)).toContainText("To do");
  await expect(page.getByRole("button", { name: "To do · 2" })).toBeVisible();
});

// timeline.md, "Layout": an end on the next date is marked "+1", and the log stays in its first
// photo's day. A trip written straight into storage, as an import past midnight would leave it.
test("keeps a visit past midnight in its first photo's day, marking its end +1", async ({ page }) => {
  const photo = (id: string, hashChar: string, instant: string) => ({
    id,
    logId: "late",
    contentHash: hashChar.repeat(64),
    time: { instant, zone: "+08:00", zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng },
  });
  const tripJson = {
    schemaVersion: 1,
    trip: { id: "night", name: "Night market", homeZone: "Asia/Taipei" },
    places: [{ id: "market", lat: spots.A.lat, lng: spots.A.lng, name: "Night market", source: "inferred" }],
    logs: [{ id: "late", time: { instant: "2026-10-01T15:40:00Z", zone: "+08:00", zoneSource: "metadata" }, createdAt: "2026-10-01T15:40:00Z", placeId: "market" }],
    // 23:40 on 1 Oct and 00:20 on 2 Oct, at +08:00.
    photos: [photo("p1", "a", "2026-10-01T15:40:00Z"), photo("p2", "b", "2026-10-01T16:20:00Z")],
  };
  const jpeg = fixtureBytes("gps-and-zone.jpg").toString("base64");
  await page.goto("/");
  await page.evaluate(
    async ({ text, jpeg }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle("night", { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const photos = await trip.getDirectoryHandle("photos", { create: true });
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await write(photos, "2026-10-01_23-40-00_aaaaaaaaaaaa.jpg", new Blob([bytes]));
      await write(photos, "2026-10-02_00-20-00_bbbbbbbbbbbb.jpg", new Blob([bytes]));
    },
    { text: JSON.stringify(tripJson), jpeg },
  );
  await page.goto("/?trip=night");

  const late = page.locator('[data-log-id="late"]');
  await expect(late).toContainText("23:40 – 00:20 +1");
  await expect(late.locator(".photo-count")).toHaveText("2 photos");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1"]);
  // One log reads as one, not "1 logs".
  await expect(page.locator(".trip-bar span")).toHaveText(/ · 1 log$/);
  await page.screenshot({ path: test.info().outputPath("visit-past-midnight.png"), animations: "disabled" });
});

/** The blob URL of the picture `target` shows, as its background or as an image inside it. */
function shownImage(target: Locator): Promise<string> {
  return target.evaluate((el) => {
    for (const e of [el, ...el.querySelectorAll("*")]) {
      if (e instanceof HTMLImageElement && e.src.startsWith("blob:")) return e.src;
      const match = /url\("(blob:[^"]+)"\)/.exec(getComputedStyle(e).backgroundImage);
      if (match?.[1]) return match[1];
    }
    return "";
  });
}

/** The pixel width of the picture at `url`. */
function widthOf(page: Page, url: string): Promise<number> {
  return page.evaluate(async (u) => {
    if (u === "") return 0;
    const bitmap = await createImageBitmap(await (await fetch(u)).blob());
    const { width } = bitmap;
    bitmap.close();
    return width;
  }, url);
}

/** A photo row of trip.json at spot A, at `instant` read at +08:00. */
const storedPhoto = (id: string, logId: string, hashChar: string, instant: string, extra: Record<string, unknown> = {}) => ({
  id,
  logId,
  contentHash: hashChar.repeat(64),
  time: { instant, zone: "+08:00", zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng },
  ...extra,
});

/**
 * Writes `tripJson` straight into the browser's file storage with a copy for each photo (the
 * fixture named in `copies`, by photo id), in the layout of spec/trip-format.md, then reloads.
 */
async function storeTrip(page: Page, tripJson: { schemaVersion: number; trip: { id: string; name: string; homeZone: string }; places: unknown[]; logs: unknown[]; photos: { id: string; contentHash: string; time: { instant: string } }[] }, copies: Record<string, string>) {
  const files = tripJson.photos.map((p) => {
    // The copy's name is the photo's local time at +08:00 and the start of its hash.
    const local = new Date(Date.parse(p.time.instant) + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
    const fixtureFile = copies[p.id];
    if (fixtureFile === undefined) throw new Error(`no copy for ${p.id}`);
    return { name: `${local}_${p.contentHash.slice(0, 12)}.jpg`, jpeg: fixtureBytes(fixtureFile).toString("base64") };
  });
  await page.goto("/");
  await page.evaluate(
    async ({ id, text, files }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle(id, { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const photos = await trip.getDirectoryHandle("photos", { create: true });
      for (const f of files) await write(photos, f.name, new Blob([Uint8Array.from(atob(f.jpeg), (c) => c.charCodeAt(0))]));
    },
    { id: tripJson.trip.id, text: JSON.stringify(tripJson), files },
  );
  await page.goto(`/?trip=${tripJson.trip.id}`);
}

const storedLog = (id: string, instant: string) => ({ id, time: { instant, zone: "+08:00", zoneSource: "metadata" }, createdAt: instant, placeId: "temple" });
const temple = { id: "temple", lat: spots.A.lat, lng: spots.A.lng, name: "Temple", source: "search" };

// map.md, "Overview": a marker shows the cover photo of the first log at its place. The later log
// is listed first in the file, so the file's order cannot stand in for the time order.
test("shows on a place's pin the cover of its first log when the place has several", async ({ page }) => {
  await storeTrip(
    page,
    {
      schemaVersion: 1,
      trip: { id: "temples", name: "Temple day", homeZone: "Asia/Taipei" },
      places: [temple],
      logs: [storedLog("afternoon", "2026-10-01T06:00:00Z"), storedLog("morning", "2026-10-01T02:00:00Z")],
      photos: [storedPhoto("p2", "afternoon", "b", "2026-10-01T06:00:00Z"), storedPhoto("p1", "morning", "a", "2026-10-01T02:00:00Z")],
    },
    // large.jpg is 3000 wide as stored here, rotated.jpg 200 wide once upright.
    { p1: "large.jpg", p2: "rotated.jpg" },
  );

  await expect.poll(() => coverWidth(page, page.locator('[data-log-id="morning"]'))).toBe(3000);
  await expect.poll(() => coverWidth(page, page.locator('[data-log-id="afternoon"]'))).toBe(200);
  await expect.poll(() => coverWidth(page, page.getByRole("button", { name: "Temple", exact: true }))).toBe(3000);
});

// "Marks in the timeline": the cover is the log's earliest photo placed from its own coordinates,
// passing over an earlier estimated photo; the place's pin shows the same.
test("covers a log and its pin with its earliest photo placed from its own coordinates, not an earlier estimated one", async ({ page }) => {
  await storeTrip(
    page,
    {
      schemaVersion: 1,
      trip: { id: "temples", name: "Temple day", homeZone: "Asia/Taipei" },
      places: [temple],
      logs: [storedLog("visit", "2026-10-01T02:00:00Z")],
      photos: [
        storedPhoto("guessed", "visit", "a", "2026-10-01T02:00:00Z", { coords: { kind: "absent" }, estimated: "neighbours" }),
        storedPhoto("placed", "visit", "b", "2026-10-01T02:10:00Z"),
      ],
    },
    { guessed: "large.jpg", placed: "rotated.jpg" },
  );

  const visit = page.locator('[data-log-id="visit"]');
  await expect(visit).toContainText("1 of 2 estimated");
  await expect.poll(() => coverWidth(page, visit)).toBe(200);
  await expect.poll(() => coverWidth(page, page.getByRole("button", { name: "Temple", exact: true }))).toBe(200);
});

/** The pixel width of the picture `target` shows, 0 while none has loaded. */
async function coverWidth(page: Page, target: Locator): Promise<number> {
  return widthOf(page, await shownImage(target));
}
