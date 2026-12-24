import { expect, test, type Page } from "@playwright/test";
import { shot, utc } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";
import { pin } from "./map-helpers";

// Location history placing photos where the user walked and where they stayed:
// spec/features/location-history.md, "What the app does":
// - "A photo placed from a point while moving (between recorded positions, not inside a stay)
//   keeps its own point: it never goes to an existing place within a short walk, so a walk shows
//   as a line of points along the way";
// - "A stay that encloses both photos ... is never elsewhere between them": Android's Timeline
//   export nests short visits inside a large site's visit, and they stay one log.
// The rules with many cases are in src/domain/location-history.test.ts; the rest of the history
// import's screens are in tests/e2e/both-location-history.spec.ts.
//
// The trip is the fixture set (tests/fixtures/photos/manifest.json) imported on Thursday
// 1 October 2026 in Taipei: spot A in the morning, spot B from 16:00, and between them the burst
// without coordinates at 15:00 and 15:04 (no-gps-moved.jpg, no-gps-burst.jpg), left with no place.
// The history files are synthetic and written here, with made-up points.
test.use({ timezoneId: "Asia/Taipei" });

const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
/** `north` and `east` metres from `spot`. */
const offset = (spot: { lat: number; lng: number }, north: number, east: number) => ({
  lat: spot.lat + north / 111_195,
  lng: spot.lng + east / (111_195 * Math.cos((spot.lat * Math.PI) / 180)),
});
/** Metres between two points close together, as the crow flies. */
const metersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111_195;
/** "2026-10-01T15:00:00+08:00", as Google Maps Timeline writes times. */
const local = (hhmm: string) => `2026-10-01T${hhmm}:00.000+08:00`;
const latLng = (spot: { lat: number; lng: number }) => `${String(spot.lat)}°, ${String(spot.lng)}°`;

const result = (page: Page) => page.getByRole("dialog", { name: "Location history", exact: true });
const importSummary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const card = (page: Page, time: string) => page.locator("[data-log-id]").filter({ hasText: time });

/** Creates the trip and imports the whole fixture set into it, closing the summary. */
async function fixtureTrip(page: Page): Promise<void> {
  await createTrip(page);
  await importFiles(page, fixturePaths());
  await importSummary(page).getByRole("button", { name: "Close" }).click();
  await expect(importSummary(page)).toHaveCount(0);
}

/** Imports the history file `name` holding `text` from the trip menu and closes its result. */
async function importHistory(page: Page, name: string, text: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText(/^Import location history(…|\.\.\.)$/).click();
  await (await chooser).setFiles({ name, mimeType: name.endsWith(".gpx") ? "application/gpx+xml" : "application/json", buffer: Buffer.from(text) });
  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** The saved trip's burst photos in time order, each with the place of its log. */
async function savedBurst(page: Page) {
  const { tripJson } = await savedTrip(page);
  const burst = tripJson.photos
    .filter((p) => p.time.instant === utc("15:00") || p.time.instant === utc("15:04"))
    .sort((a, b) => a.time.instant.localeCompare(b.time.instant));
  const placeOf = (logId: string) => tripJson.places.find((pl) => pl.id === tripJson.logs.find((l) => l.id === logId)?.placeId);
  return { tripJson, burst: burst.map((p) => ({ ...p, place: placeOf(p.logId) })), placeOf };
}

// "it never goes to an existing place within a short walk, so a walk shows as a line of points
// along the way instead of jumping between places"
test("places the photos of a walk past a place of the trip at their own points along the way, not at that place", async ({ page }) => {
  await fixtureTrip(page);
  // Walking west past spot B, 50 m north of it, at 30 m a minute: at 15:00 the walk is 60 m east of
  // spot B's longitude, at 15:04 60 m west, each within a short walk of spot B (78 m) and 120 m apart.
  const at1500 = offset(spots.B, 50, 60);
  const at1504 = offset(spots.B, 50, -60);
  const track = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Walk past B</name><trkseg>
${[{ at: "14:50", spot: offset(spots.B, 50, 360) }, { at: "15:10", spot: offset(spots.B, 50, -240) }]
  .map((p) => `    <trkpt lat="${String(p.spot.lat)}" lon="${String(p.spot.lng)}"><time>${utc(p.at)}</time></trkpt>`)
  .join("\n")}
  </trkseg></trk>
</gpx>
`;
  await importHistory(page, "walk.gpx", track);

  // Two cards, each at its own unnamed point, neither at spot B's place.
  for (const [time, spot] of [["15:00", at1500], ["15:04", at1504]] as const) {
    await expect(card(page, time)).toHaveCount(1);
    await expect(card(page, time)).toContainText("1 of 1 estimated");
    await expect(card(page, time)).toContainText(unnamed(spot));
    await expect(pin(page, unnamed(spot))).toBeVisible();
  }
  await card(page, "15:00").scrollIntoViewIfNeeded();
  await shot(page, "moving-walk.png");

  // Saved: two inferred places at the photos' own points, neither spot B's place, which is within a short walk of both.
  const { tripJson, burst, placeOf } = await savedBurst(page);
  const bLog = tripJson.photos.find((p) => p.time.instant === utc("16:00"));
  const bPlace = bLog && placeOf(bLog.logId);
  expect(bPlace, "spot B has a place").toBeDefined();
  expect(burst.map((p) => p.estimated)).toEqual(["history", "history"]);
  expect(new Set(burst.map((p) => p.place?.id)).size).toBe(2);
  for (const [i, spot] of [at1500, at1504].entries()) {
    const place = burst[i]?.place;
    expect(place?.id).not.toBe(bPlace?.id);
    expect(place?.source).toBe("inferred");
    expect(place?.name).toBeUndefined();
    expect(place?.lat).toBeCloseTo(spot.lat, 5);
    expect(place?.lng).toBeCloseTo(spot.lng, 5);
    expect(metersBetween(spot, bPlace ?? spot)).toBeLessThan(100);
  }
});

// "A stay that encloses both photos ... is never elsewhere between them: the user was inside it all
// along. So visits inside a larger stay, such as ... the Forbidden City whose point is more than a
// short walk from the visits, stay one log at their place when nothing else came between them."
test("keeps photos in short visits to one spot, nested in a large site's visit far from it, in one log", async ({ page }) => {
  await fixtureTrip(page);
  // A lawn inside a large site whose point is 600 m north of it. The export nests two short visits
  // to the lawn, around the burst's photos, in the site's visit; between them only the site holds.
  const lawn = { lat: 25.0916, lng: 121.5584 };
  const site = offset(lawn, 600, 0);
  const visit = (spot: { lat: number; lng: number }, hierarchyLevel: number) => ({
    hierarchyLevel,
    probability: 0.9,
    topCandidate: { placeId: "made-up", semanticType: "UNKNOWN", probability: 0.8, placeLocation: { latLng: latLng(spot) } },
  });
  const timeline = JSON.stringify(
    {
      semanticSegments: [
        { startTime: local("14:30"), endTime: local("15:30"), visit: visit(site, 0) },
        { startTime: local("14:58"), endTime: local("15:01"), visit: visit(lawn, 1) },
        { startTime: local("15:03"), endTime: local("15:06"), visit: visit(lawn, 1) },
      ],
      rawSignals: [],
    },
    null,
    2,
  );
  await importHistory(page, "Timeline.json", timeline);

  // One card for both photos, at the lawn; nothing at the site's point.
  const burstCard = card(page, "15:00 – 15:04");
  await expect(burstCard).toHaveCount(1);
  await expect(burstCard).toContainText("2 of 2 estimated");
  await expect(burstCard).toContainText(unnamed(lawn));
  await expect(card(page, "15:04")).toHaveCount(1);
  await expect(pin(page, unnamed(lawn))).toBeVisible();
  await expect(pin(page, unnamed(site))).toHaveCount(0);
  await burstCard.scrollIntoViewIfNeeded();
  await shot(page, "enclosing-stay.png");

  // Saved: one log at one place at the lawn, and nothing of the site.
  const { tripJson, burst } = await savedBurst(page);
  expect(burst.map((p) => p.estimated)).toEqual(["history", "history"]);
  expect(new Set(burst.map((p) => p.logId)).size).toBe(1);
  expect(burst[0]?.place?.lat).toBeCloseTo(lawn.lat, 5);
  expect(burst[0]?.place?.lng).toBeCloseTo(lawn.lng, 5);
  // Nothing of the site: no place at its point.
  expect(tripJson.places.filter((pl) => Math.abs(pl.lat - site.lat) < 1e-5 && Math.abs(pl.lng - site.lng) < 1e-5)).toEqual([]);
});
