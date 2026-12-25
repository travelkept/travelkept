import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { busyFailure, placeRows, poiAsks, type Candidate, type PointAnswer } from "./poi-helpers";

// Steps shared by both-lookup-names.spec.ts and one-lookup-names.spec.ts.

// ---- What the service finds

export const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

export const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };

export const shikumen: Candidate = { name: "Shikumen House", tag: "tourism=museum", distanceMeters: 9, providerId: "osm:W3003" };

export const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

// ---- The trips

export const dec3 = "2026-12-03";

export const at = (hhmm: string, date = dec3) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

export const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

export interface SavedPlace {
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

/** A trip with one log at each place, at the times given, each with one photo taken there. */
export function tripOf(id: string, name: string, stops: { place: SavedPlace; hhmm: string }[]): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id, name, homeZone: "Asia/Shanghai" },
    places: stops.map((s) => s.place),
    logs: stops.map((s) => ({ id: `${s.place.id}-log`, time: at(s.hhmm), createdAt: stamp, placeId: s.place.id })),
    photos: stops.map((s) => {
      hashes += 1;
      return { id: `${s.place.id}-photo`, logId: `${s.place.id}-log`, contentHash: String(hashes).padStart(12, "7").padEnd(64, "d"), time: at(s.hhmm), timeSource: "metadata", coords: { kind: "present", lat: s.place.lat, lng: s.place.lng } };
    }),
  } satisfies StoredTripJson;
}

// A walk in Shanghai: four places owed a lookup, an import's offline or busy leftovers and a point
// picked by hand; one with candidates already, owed none; one whose name the user cleared, owed
// none; one named.
export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred", lookUp: true };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

export const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual", lookUp: true };

export const market: SavedPlace = { id: "market", lat: 31.2301, lng: 121.4702, source: "inferred", lookUp: true };

export const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred", lookUp: true };

export const cleared: SavedPlace = { id: "cleared", lat: 31.2405, lng: 121.4905, source: "search" };

export const bund: SavedPlace = { id: "bund", lat: 31.245, lng: 121.495, name: "The Bund", source: "search" };

export const walk = tripOf("shanghai-lookups", "Shanghai lookups", [
  { place: lane, hhmm: "09:00" },
  { place: corner, hhmm: "10:00" },
  { place: alley, hhmm: "11:00" },
  { place: market, hhmm: "12:00" },
  { place: quiet, hhmm: "13:00" },
  { place: cleared, hhmm: "14:00" },
  { place: bund, hhmm: "15:00" },
]);

export const owed = [lane, alley, market, quiet];

/**
 * What the service finds for the walk: the lane one place within 30 m and one farther, the alley
 * one within 30 m alone, the market two farther off, nothing at the quiet place.
 */
export const walkAnswers: PointAnswer[] = [
  { at: lane, found: [dapuqiao, tianzifang] },
  { at: alley, found: [shikumen] },
  { at: market, found: [dapuqiao, xintiandi] },
  { at: quiet, found: [] },
];

/** Twelve stops in a morning, every one owed a lookup, in time order; places held in that order too. */
export const stops: SavedPlace[] = Array.from({ length: 12 }, (_, i) => ({ id: `stop-${String(i + 1)}`, lat: 31.2 + i * 0.004, lng: 121.44 + i * 0.004, source: "inferred", lookUp: true }));

const stopTime = (i: number) => `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 === 0 ? "00" : "30"}`;

export const twelve = tripOf("twelve-stops", "Twelve stops", stops.map((place, i) => ({ place, hhmm: stopTime(i) })));

export const teahouse = (i: number): Candidate => ({ name: `Stop ${String(i + 1)} Teahouse`, tag: "amenity=cafe", distanceMeters: 8, providerId: `osm:N${String(8000 + i)}` });

/**
 * Asked 5 to an ask: the first ask, the first five stops, four with one place close by and the fifth
 * with two farther off; the second, the next five, nothing; the third, the last two stops, busy.
 */
export const twelveAnswers = (last: "busy" | "found"): PointAnswer[] => stops.map((at, i): PointAnswer => {
  if (i < 4) return { at, found: [teahouse(i)] };
  if (i === 4) return { at, found: [dapuqiao, xintiandi] };
  if (i < 10) return { at, found: [] };
  return last === "busy" ? { at, fails: busyFailure } : { at, found: [teahouse(i)] };
});

export async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

// ---- What the screens offer

export const card = logById;

/** A row of "Name places", by its first visit's time. */
export const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "09:00");

export const cornerRow = (page: Page) => rowAt(page, "10:00");

export const alleyRow = (page: Page) => rowAt(page, "11:00");

export const quietRow = (page: Page) => rowAt(page, "13:00");

export const clearedRow = (page: Page) => rowAt(page, "14:00");

export const stopRow = (page: Page, i: number) => rowAt(page, stopTime(i));

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

const noneFound = "No nearby place found";

const tianzifangButton = "Tianzifang · Attraction · 12 m";

export const dapuqiaoButton = "Dapuqiao Station · Station · 64 m";

const shikumenButton = "Shikumen House · Museum · 9 m";

export const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];

export const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);

/** Says a row is waiting for the service, not for a network. */
export async function expectWaiting(row: Locator): Promise<void> {
  await expect(row).toContainText("Waiting");
  await expect(row).not.toContainText("Waiting for network");
}

/** The lane and the alley offer what was found for them, named neither. */
export async function expectOffered(page: Page): Promise<void> {
  await expect(candidateButtons(laneRow(page))).toHaveText([tianzifangButton, dapuqiaoButton]);
  await expect(candidateButtons(alleyRow(page))).toHaveText([shikumenButton]);
}

/** A row owed no lookup says nothing found and nothing of looking up. */
export async function expectNotLooking(row: Locator): Promise<void> {
  await expect(row).toContainText(noneFound);
  await expect(row).not.toContainText(/Waiting|Looking up/);
}

/** Checks the fake is not asked again within a moment, at the count it has now. */
export async function expectNoMoreAsks(page: Page, n: number): Promise<void> {
  await page.waitForTimeout(500);
  expect((await poiAsks(page)).length, "no further ask").toBe(n);
}
