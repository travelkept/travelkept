import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { lookUpAgain, namePlaces, placeRows, poiAsks, type Candidate, type PointAnswer } from "./poi-helpers";

// Steps shared by both-look-up-again.spec.ts and one-look-up-again.spec.ts.

// ---- What the service finds

export const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

export const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };

export const shikumen: Candidate = { name: "Shikumen House", tag: "tourism=museum", distanceMeters: 9, providerId: "osm:W3003" };

export const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

// ---- The trip

const dec3 = "2026-12-03";

const at = (hhmm: string) => ({ instant: new Date(`${dec3}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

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
      return { id: `${s.place.id}-photo`, logId: `${s.place.id}-log`, contentHash: String(hashes).padStart(12, "5").padEnd(64, "e"), time: at(s.hhmm), timeSource: "metadata", coords: { kind: "present", lat: s.place.lat, lng: s.place.lng } };
    }),
  } satisfies StoredTripJson;
}

// A walk in Shanghai saved before the mark existed: a lane never asked about, a corner with
// candidates, a market answered with nothing by an older version (no candidates kept), a place whose
// name the user cleared, and one named. None carries `lookUp`.
export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

export const market: SavedPlace = { id: "market", lat: 31.2301, lng: 121.4702, source: "inferred" };

export const cleared: SavedPlace = { id: "cleared", lat: 31.2405, lng: 121.4905, source: "search" };

export const bund: SavedPlace = { id: "bund", lat: 31.245, lng: 121.495, name: "The Bund", source: "search" };

export const olderWalk = tripOf("older-walk", "Older walk", [
  { place: lane, hhmm: "09:00" },
  { place: corner, hhmm: "10:00" },
  { place: market, hhmm: "12:00" },
  { place: cleared, hhmm: "14:00" },
  { place: bund, hhmm: "15:00" },
]);

/** The places "Look up again" asks about: every unnamed place on the list without candidates. */
export const toAsk = [lane, market, cleared];

/**
 * What the service finds for them: the lane one place within 30 m and one farther, the market two
 * farther off, the cleared place one within 30 m.
 */
export const walkAnswers: PointAnswer[] = [
  { at: lane, found: [dapuqiao, tianzifang] },
  { at: market, found: [dapuqiao, xintiandi] },
  { at: cleared, found: [shikumen] },
];

export async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

// ---- What the screens offer

/** A row of "Name places", by its first visit's time. */
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "09:00");

export const cornerRow = (page: Page) => rowAt(page, "10:00");

export const marketRow = (page: Page) => rowAt(page, "12:00");

export const clearedRow = (page: Page) => rowAt(page, "14:00");

export const askedRows = (page: Page) => [laneRow(page), marketRow(page), clearedRow(page)];

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const button = (page: Page) => lookUpAgain(namePlaces(page));

const noneFound = "No nearby place found";

export const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];

export const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);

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
