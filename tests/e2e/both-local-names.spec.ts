import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { backToTrip, openTodo } from "./edit-helpers";
import { fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";
import { mapArea, pin } from "./map-helpers";
import { carried, expectAsks, namePlaces, placeRows, poiAsks, poiFromStart, type Candidate, type PoiAsk, type Point } from "./poi-helpers";

// Place names in the local language (the user's decision, December 2026, after trips to Beijing
// and Kyoto):
// - spec/features/map.md, "By name" and "Points of interest need no key": names are each place's
//   own, as on the signs there (故宫博物院 in Beijing, 京都駅 and 清水寺 in Kyoto), whatever the
//   device's language, and the service is always asked for them;
// - spec/features/photo-import.md, "Placing photos": "A name already on a place is never changed
//   by this, and candidates kept on an unnamed place by a lookup made before names were the place's
//   own (in English, say) stay as they are until the place is named"; "A place the import reuses is
//   never renamed".
// The device is set to English throughout, so a lookup made in the device's language would be told
// apart. The fake points of interest are reached as tests/e2e/poi-helpers.ts says; it answers what
// it is told, so what is checked of the lookup is that it asked for the places' own names. Which
// names Photon and Overpass give for that is in src/providers/photon-poi.test.ts and
// points-of-interest.test.ts.
test.use({ timezoneId: "Asia/Shanghai", locale: "en-US" });

const stamp = new Date("2026-12-10T01:00:00Z").toISOString();
const at = (local: string, zone: string) => ({ instant: new Date(`${local}:00${zone}`).toISOString().replace(".000Z", "Z"), zone, zoneSource: "metadata" });

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}

let hashes = 0;
/** A trip with one log at each place, at the local time and zone given, each with one photo taken there. */
function tripOf(id: string, name: string, stops: { place: SavedPlace; local: string; zone: string }[]): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id, name, homeZone: "Asia/Shanghai" },
    places: stops.map((s) => s.place),
    logs: stops.map((s) => ({ id: `${s.place.id}-log`, time: at(s.local, s.zone), createdAt: stamp, placeId: s.place.id })),
    photos: stops.map((s) => {
      hashes += 1;
      return {
        id: `${s.place.id}-photo`, logId: `${s.place.id}-log`, contentHash: String(hashes).padStart(12, "5").padEnd(64, "e"), time: at(s.local, s.zone), timeSource: "metadata",
        coords: { kind: "present", lat: s.place.lat, lng: s.place.lng },
      };
    }),
  } satisfies StoredTripJson;
}

async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);
const shotOf = (where: Locator, name: string) => where.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

// ---- Looking up names in Beijing and Kyoto

// Unnamed places from an import, owed a lookup: at the Palace Museum, by Kyoto Station and at
// Kiyomizu-dera.
const gugong: SavedPlace = { id: "gugong", lat: 39.9163, lng: 116.3972, source: "inferred", lookUp: true };
const kyotoStation: SavedPlace = { id: "kyoto-station", lat: 34.9855, lng: 135.7585, source: "inferred", lookUp: true };
const kiyomizu: SavedPlace = { id: "kiyomizu", lat: 34.9949, lng: 135.785, source: "inferred", lookUp: true };
const beijingAndKyoto = tripOf("beijing-kyoto", "Beijing and Kyoto", [
  { place: gugong, local: "2026-12-03T10:00", zone: "+08:00" },
  { place: kyotoStation, local: "2026-12-06T09:00", zone: "+09:00" },
  { place: kiyomizu, local: "2026-12-06T13:00", zone: "+09:00" },
]);

// What the service finds asked for the places' own names, as on the signs there.
const palaceMuseum: Candidate = { name: "故宫博物院", tag: "tourism=museum", distanceMeters: 18, providerId: "osm:W9000000020" };
const meridianGate: Candidate = { name: "午门", tag: "tourism=attraction", distanceMeters: 60, providerId: "osm:W9000000022" };
const kyotoEki: Candidate = { name: "京都駅", tag: "railway=station", distanceMeters: 20, providerId: "osm:N9000000030" };
const kyotoTower: Candidate = { name: "京都タワー", tag: "tourism=attraction", distanceMeters: 70, providerId: "osm:N9000000031" };
const kiyomizudera: Candidate = { name: "清水寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W336641107" };

test("looks up names in Beijing and Kyoto asking for the places' own, and offers them on Name places as on the signs", async ({ page }) => {
  await poiFromStart(page, {
    byPoint: [
      { at: gugong, found: [palaceMuseum, meridianGate] },
      { at: kyotoStation, found: [kyotoEki, kyotoTower] },
      { at: kiyomizu, found: [kiyomizudera] },
    ],
  });
  await openTrip(page, beijingAndKyoto);
  expect(await page.evaluate(() => navigator.language)).toBe("en-US");

  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [gugong, kyotoStation, kiyomizu])).toBe(true);
  // map.md, "Points of interest need no key": "Both give each thing's own name": the device's
  // English is not what is asked for.
  expect.soft(ask?.options.names, "asked for the places' own names").toBe("local");

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 3", exact: true })).toBeVisible();
  const beijingRow = rowAt(page, "10:00");
  const stationRow = rowAt(page, "09:00");
  const templeRow = rowAt(page, "13:00");
  await expect(candidateButtons(beijingRow)).toHaveText(["故宫博物院 · Museum · 18 m", "午门 · Attraction · 60 m"]);
  await expect(candidateButtons(stationRow)).toHaveText(["京都駅 · Station · 20 m", "京都タワー · Attraction · 70 m"]);
  await expect(candidateButtons(templeRow)).toHaveText(["清水寺 · Place of worship · 0 m"]);
  await shotOf(beijingRow, "local-names-beijing-row.png");
  await shotOf(stationRow, "local-names-kyoto-row.png");
  await shotOf(namePlaces(page), "local-names-name-places.png");

  // Chosen, the place takes the name as it was offered.
  await candidateButtons(beijingRow).first().click();
  await expect.poll(async () => (await savedPlace(page, "gugong"))?.name).toBe("故宫博物院");
  await backToTrip(page);
  await expect(logById(page, "gugong-log")).toContainText("故宫博物院");
  await expect(pin(page, "故宫博物院")).toBeVisible();
});

// ---- Names kept from before

// A trip from before names were the places' own: two places named in English, one chosen from a
// search and one from a lookup, and an unnamed place holding candidates looked up in English.
const kyotoStationNamed: SavedPlace = { id: "station", lat: 34.9858, lng: 135.7588, name: "Kyoto Station", source: "search", providerId: "osm:N9000000030" };
const ximen: SavedPlace = { id: "ximen", lat: spots.A.lat, lng: spots.A.lng, name: "Ximen Station", source: "inferred", providerId: "osm:N1001" };
const englishCandidates: Candidate[] = [
  { name: "Kiyomizu-dera", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W336641107" },
  { name: "Sannenzaka", tag: "tourism=attraction", distanceMeters: 40, providerId: "osm:W9000000040" },
];
const kiyomizuEnglish: SavedPlace = { id: "kiyomizu-en", lat: 34.9949, lng: 135.785, source: "inferred", candidates: englishCandidates };
const before = tripOf("names-before", "Names from before", [
  { place: ximen, local: "2026-10-01T08:30", zone: "+08:00" },
  { place: kyotoStationNamed, local: "2026-10-03T09:00", zone: "+09:00" },
  { place: kiyomizuEnglish, local: "2026-10-03T13:00", zone: "+09:00" },
]);

/** Whether any ask carried one of these points. */
const askedAbout = (asks: PoiAsk[], points: Point[]) =>
  asks.some((ask) => ask.points.some((p) => points.some((q) => Math.abs(p.lat - q.lat) < 1e-6 && Math.abs(p.lng - q.lng) < 1e-6)));

test("a trip whose places were named in English, and candidates kept in English, opens showing them as they were", async ({ page }) => {
  // Were anything asked again, it would be answered in the places' own names.
  await poiFromStart(page, { otherwise: [kiyomizudera, kyotoEki] });
  await openTrip(page, before);

  // The timeline and the map show the names as saved.
  await expect(logById(page, "station-log")).toContainText("Kyoto Station");
  await expect(logById(page, "ximen-log")).toContainText("Ximen Station");
  await expect(pin(page, "Kyoto Station")).toBeVisible();
  await expect(pin(page, "Ximen Station")).toBeVisible();

  // The candidates kept stay as they are until the place is named.
  await openTodo(page);
  const row = rowAt(page, "13:00");
  await expect(candidateButtons(row)).toHaveText(["Kiyomizu-dera · Place of worship · 0 m", "Sannenzaka · Attraction · 40 m"]);
  await shotOf(row, "local-names-kept-english-row.png");

  await page.waitForTimeout(500);
  expect(askedAbout(await poiAsks(page), [kyotoStationNamed, ximen, kiyomizuEnglish])).toBe(false);
  expect(await savedPlace(page, "station")).toEqual(kyotoStationNamed);
  expect(await savedPlace(page, "ximen")).toEqual(ximen);
  expect(await savedPlace(page, "kiyomizu-en")).toEqual(kiyomizuEnglish);
});

test("an import that reuses a place named in English leaves its name as it was", async ({ page }) => {
  await poiFromStart(page, { otherwise: [{ name: "西門站", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }] });
  await openTrip(page, before);

  // A photo taken at Ximen Station: its visit points at the place already there.
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();

  await expect.poll(async () => (await savedTrip(page)).tripJson.photos.length).toBe(4);
  const trip = (await savedTrip(page)).tripJson;
  const imported = trip.photos.find((p) => !before.photos.some((b) => b.id === p.id));
  const log = trip.logs.find((l) => l.id === imported?.logId);
  expect(log?.placeId).toBe("ximen");
  expect(await savedPlace(page, "ximen")).toEqual(ximen);
  expect(await savedPlace(page, "station")).toEqual(kyotoStationNamed);
  expect(trip.places).toHaveLength(3);
  await expect(pin(page, "Ximen Station")).toBeVisible();
  await expect(pin(page, "西門站")).toHaveCount(0);
  // A reused place is not asked about at all, in any language.
  expect(askedAbout(await poiAsks(page), [ximen])).toBe(false);
});
