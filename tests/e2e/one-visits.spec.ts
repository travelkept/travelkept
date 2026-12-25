import { expect, test, type Locator, type Page } from "@playwright/test";
import { shownImage, widthOf } from "./card-helpers";
import { fixtureBytes, spots } from "./import-helpers";
import { pin } from "./map-helpers";

// One log per visit, as a user meets it: spec/features/photo-import.md, "Placing photos" ("Visits",
// "One log per visit", "No coordinates", "Photos that cannot be placed", "A photo whose time came
// from the file", "Later imports fill in") and "After import" ("Marks in the timeline");
// spec/features/timeline.md, "Layout"; spec/features/map.md, "Overview".
test.use({ timezoneId: "Asia/Taipei" });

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
