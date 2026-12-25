import { expect, test, type Locator, type Page } from "@playwright/test";
import { shownImage, widthOf } from "./card-helpers";
import { createTrip, expectCardMeta, fixtureBytes, importFiles, logCard, logOf, spots } from "./import-helpers";
import { pin } from "./map-helpers";
import { summary, closeSummary, unnamed, pathsOf, cards, importAll } from "./visits-shared";

// One log per visit, as a user meets it: spec/features/photo-import.md, "Placing photos" ("Visits",
// "One log per visit", "No coordinates", "Photos that cannot be placed", "A photo whose time came
// from the file", "Later imports fill in") and "After import" ("Marks in the timeline");
// spec/features/timeline.md, "Layout"; spec/features/map.md, "Overview".
test.use({ timezoneId: "Asia/Taipei" });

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

// "Marks in the timeline": the cover, which is also what the place's pin shows, is the log's
// earliest photo placed from its own coordinates. Both photos at spot B were placed from their
// own coordinates, so this shows only that the earlier one is the cover: large.jpg (1600 wide
// once reduced), not rotated.jpg (200 wide once upright). Skipping an earlier estimated photo is
// checked below, on a trip written straight into storage.
test("covers a visit's card and its place's pin with its earliest photo", async ({ page }) => {
  await importAll(page);
  const visitB = logCard(page, logOf("large.jpg"));
  const pinB = pin(page, unnamed(spots.B));

  const cover = await shownImage(visitB);
  expect(await widthOf(page, cover)).toBe(1600);
  expect(await widthOf(page, await shownImage(pinB))).toBe(1600);
});

// "Later imports fill in": a later visit joins the log it would have joined, at the log's place
// within the visit's gap of a photo placed from its own coordinates, or on the log's day with
// nothing elsewhere between ("One log per visit").
test("adds a later import's photo to the card of the visit it belongs to, not a new card", async ({ page }) => {
  await createTrip(page);
  // Two visits to spot A, 40 minutes apart on one day with nothing elsewhere between: one card.
  await importFiles(page, pathsOf("gps-and-zone.jpg", "gps-no-zone.jpg"));
  await closeSummary(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("10:00 – 10:40");

  await importFiles(page, pathsOf("visit-a-second.jpg"));
  await expect(summary(page)).toHaveAccessibleName("1 photo imported");
  await closeSummary(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("10:00 – 10:40");
  await expect(cards(page).locator(".photo-count")).toHaveText("3 photos");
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
  // Two logs at the place, so its pin's name carries the count (map.md, "Overview").
  await expect.poll(() => coverWidth(page, pin(page, "Temple, 2 visits"))).toBe(3000);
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
  await expect.poll(() => coverWidth(page, pin(page, "Temple"))).toBe(200);
});

/** The pixel width of the picture `target` shows, 0 while none has loaded. */
async function coverWidth(page: Page, target: Locator): Promise<number> {
  return widthOf(page, await shownImage(target));
}
