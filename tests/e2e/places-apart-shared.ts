import { expect, type Locator, type Page } from "@playwright/test";
import { createTrip, savedTrip } from "./import-helpers";
import { poiFromStart, type Candidate, type Point, type PointAnswer } from "./poi-helpers";

// Steps shared by both-places-apart.spec.ts and one-places-apart.spec.ts: places a short walk apart
// (spec/features/photo-import.md, "Placing photos", "Places a short walk apart"; "Dealing with the
// to-do list", "Places to check").
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the import summary says "1 place to check" ("2 places to check") beside "1 place to name · 2
//   photos", and nothing of checking when no place was kept apart;
// - the to-do list has a group headed "Places to check · N" (N its rows), one row (a list item)
//   per pair: "<earlier place> and <later place> · 67 m apart", each place's name or coordinates,
//   the earlier first, then side by side each place's first three photos (images), the time of its
//   first log and its name; the buttons "Keep apart" (primary) and "Same place";
// - "Same place" opens a dialog named "Same place?" holding a group of radios named "Keep which
//   name?" (a fieldset with that legend or a radiogroup with that name), one radio per place named
//   by its name or coordinates, the earlier place checked, and the buttons "Cancel" and "Same place";
// - a log at the place kept apart carries the "To do" mark on its card, and its photos count in the
//   to-do count.

// ---- Where the fixtures were taken (scripts/make-photo-fixtures.mjs), at +09:00.

/** Arashiyama: the café, and the station 67 m north of it. */
export const cafe: Point = { lat: 35 + 51 / 3600, lng: 135 + 40 / 60 + 39 / 3600 };
export const station: Point = { lat: 35 + 53.17 / 3600, lng: cafe.lng };
/** Kibune: the shrine, and a point in its grounds 56 m north of it. */
export const shrine: Point = { lat: 35 + 7 / 60 + 18 / 3600, lng: 135 + 45 / 60 + 47 / 3600 };
export const upper: Point = { lat: shrine.lat + 1.81 / 3600, lng: shrine.lng };

/** The café at 10:20 and 10:31, the station at 16:57, on 5 October 2026. */
export const cafeFiles = ["arashiyama-cafe-1020.jpg", "arashiyama-cafe-1031.jpg"];
export const arashiyamaFiles = [...cafeFiles, "arashiyama-station-1657.jpg"];
/** Two bursts at Kibune's shrine, 11:00 and 11:03, and 56 m north at 11:20, on 6 October 2026. */
export const kibuneFiles = ["kibune-shrine-1100.jpg", "kibune-shrine-1103.jpg", "kibune-upper-1120.jpg"];

// ---- What the points-of-interest service finds.

export const cafeName = "% Arabica Kyoto Arashiyama";
export const stationName = "嵐山駅";
const arabica = (distanceMeters: number): Candidate => ({ name: cafeName, tag: "amenity=cafe", distanceMeters, providerId: "osm:N5001" });
const ekimae = (distanceMeters: number): Candidate => ({ name: stationName, tag: "railway=station", distanceMeters, providerId: "osm:N5002" });
const kibune: Candidate = { name: "Kibune Shrine", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W5003" };

/** The café the one point of interest within 30 m of the café's photos, the station of the station's. */
export const cafeSide = [arabica(6), ekimae(61)];
export const arashiyamaAnswers: PointAnswer[] = [
  { at: cafe, found: cafeSide },
  { at: station, found: [ekimae(4), arabica(63)] },
];
/** Both bursts have the shrine's grounds at 0 m. */
export const kibuneAnswers: PointAnswer[] = [
  { at: shrine, found: [kibune] },
  { at: upper, found: [kibune] },
];
/** The café's candidate button on "Name places". */
export const cafeButton = `${cafeName} · Café · 6 m`;

// ---- Steps.

/** Creates a trip whose points of interest answer as at Arashiyama. Call before the page is loaded. */
export async function arashiyamaTrip(page: Page, answers: PointAnswer[] = arashiyamaAnswers): Promise<void> {
  await poiFromStart(page, { byPoint: answers });
  await createTrip(page, "Arashiyama");
}

// ---- What the screens offer.

/** The summary an import ends with. */
export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
export const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();
/** The "Places to check · N" group: the nearest block around its heading that holds its rows. */
export const checkHeading = (page: Page) => page.getByRole("heading", { name: /^Places to check · \d+$/ });
export const placesToCheck = (page: Page) => checkHeading(page).locator("xpath=ancestor::*[.//li][1]");
export const checkRows = (page: Page) => placesToCheck(page).getByRole("listitem");
export const keepApart = (row: Locator) => row.getByRole("button", { name: "Keep apart", exact: true });
export const samePlace = (row: Locator) => row.getByRole("button", { name: "Same place", exact: true });
/** The "Name places · N" group's rows. */
export const nameRows = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");

export const samePlaceDialog = (page: Page) => page.getByRole("dialog", { name: "Same place?", exact: true });
const nameGroup = (dialog: Locator) => dialog.getByRole("group", { name: "Keep which name?", exact: true }).or(dialog.getByRole("radiogroup", { name: "Keep which name?", exact: true }));
export const nameChoices = (dialog: Locator) => nameGroup(dialog).getByRole("radio");
/** The radio for a place, by its name or the start of its coordinates. */
export const nameChoice = (dialog: Locator, label: string) => nameGroup(dialog).getByRole("radio", { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });

/** A log's card, by the time it shows. */
export const cardAt = (page: Page, hhmm: string) => page.locator("[data-log-id]").filter({ hasText: hhmm });
export const cards = (page: Page) => page.locator("[data-log-id]");

// ---- What is saved.

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  providerId?: string;
  source: string;
  candidates?: Candidate[];
  lookUp?: boolean;
  apartFrom?: string;
}
export const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const near = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
export const savedPlaceAt = async (page: Page, at: Point) => (await savedPlaces(page)).find((p) => near(p, at));

/** The row's words, one pair's: "<earlier> and <later> · 67 m apart". */
export const pairWords = (earlier: string, later: string) => `${earlier} and ${later} · 67 m apart`;

/** Checks the trip has the two places and the row as the Arashiyama import leaves them. */
export async function expectKeptApart(page: Page): Promise<void> {
  await expect.poll(async () => (await savedPlaces(page)).length).toBe(2);
  const cafePlace = await savedPlaceAt(page, cafe);
  expect(await savedPlaceAt(page, station)).toMatchObject({ name: stationName, providerId: "osm:N5002", source: "inferred", apartFrom: cafePlace?.id });
}

// ---- A trip holding the pair as the import leaves it, the café named, for tests that start there.

const at = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
const hash = (n: number) => String(n).padStart(12, "5").padEnd(64, "a");
/** The photo file a copy is stored under: its local time at +09:00, then the start of its hash. */
const fileName = (instant: string, n: number) => `${new Date(Date.parse(instant) + 9 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-")}_${hash(n).slice(0, 12)}.jpg`;
const shots = [
  { id: "c1", log: "cafe-log", instant: "2026-10-05T01:20:00Z", at: cafe, fixture: "arashiyama-cafe-1020.jpg" },
  { id: "c2", log: "cafe-log", instant: "2026-10-05T01:31:00Z", at: cafe, fixture: "arashiyama-cafe-1031.jpg" },
  { id: "s1", log: "station-log", instant: "2026-10-05T07:57:00Z", at: station, fixture: "arashiyama-station-1657.jpg" },
];
export const pairJson = {
  schemaVersion: 1,
  trip: { id: "arashiyama", name: "Arashiyama", homeZone: "Asia/Tokyo" },
  places: [
    { id: "cafe", ...cafe, name: cafeName, providerId: "osm:N5001", source: "inferred" },
    { id: "station", ...station, name: stationName, providerId: "osm:N5002", source: "inferred", apartFrom: "cafe" },
  ],
  logs: [
    { id: "cafe-log", time: at("2026-10-05T01:20:00Z"), createdAt: "2026-10-06T00:00:00.000Z", placeId: "cafe" },
    { id: "station-log", time: at("2026-10-05T07:57:00Z"), createdAt: "2026-10-06T00:00:00.000Z", placeId: "station" },
  ],
  photos: shots.map((s, i) => ({ id: s.id, logId: s.log, contentHash: hash(i + 1), time: at(s.instant), timeSource: "metadata", coords: { kind: "present", ...s.at } })),
};
/** The pair's photo copies: file name in photos/ to fixture file. */
export const pairPhotos = Object.fromEntries(shots.map((s, i) => [fileName(s.instant, i + 1), s.fixture]));

/** The station as an earlier import left it, named from its point of interest, with its one photo. */
export const stationOnlyJson = {
  ...pairJson,
  places: [{ id: "station", ...station, name: stationName, providerId: "osm:N5002", source: "inferred" }],
  logs: pairJson.logs.filter((l) => l.id === "station-log"),
  photos: pairJson.photos.filter((p) => p.logId === "station-log"),
};
export const stationOnlyPhotos = Object.fromEntries(Object.entries(pairPhotos).filter(([, fixture]) => fixture.includes("station")));
