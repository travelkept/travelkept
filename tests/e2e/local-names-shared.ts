import { expect, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip, spots } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { poiAsks, type Candidate, type PoiAsk, type Point } from "./poi-helpers";

// Steps shared by both-local-names.spec.ts and one-local-names.spec.ts.

const stamp = new Date("2026-12-10T01:00:00Z").toISOString();

const at = (local: string, zone: string) => ({ instant: new Date(`${local}:00${zone}`).toISOString().replace(".000Z", "Z"), zone, zoneSource: "metadata" });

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

/** A trip with one log at each place, at the local time and zone given, each with one photo taken there. */
export function tripOf(id: string, name: string, stops: { place: SavedPlace; local: string; zone: string }[]): StoredTripJson {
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

export async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];

export const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);

// ---- Names kept from before

// A trip from before names were the places' own: two places named in English, one chosen from a
// search and one from a lookup, and an unnamed place holding candidates looked up in English.
export const kyotoStationNamed: SavedPlace = { id: "station", lat: 34.9858, lng: 135.7588, name: "Kyoto Station", source: "search", providerId: "osm:N9000000030" };

export const ximen: SavedPlace = { id: "ximen", lat: spots.A.lat, lng: spots.A.lng, name: "Ximen Station", source: "inferred", providerId: "osm:N1001" };

const englishCandidates: Candidate[] = [
  { name: "Kiyomizu-dera", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W336641107" },
  { name: "Sannenzaka", tag: "tourism=attraction", distanceMeters: 40, providerId: "osm:W9000000040" },
];

export const kiyomizuEnglish: SavedPlace = { id: "kiyomizu-en", lat: 34.9949, lng: 135.785, source: "inferred", candidates: englishCandidates };

export const before = tripOf("names-before", "Names from before", [
  { place: ximen, local: "2026-10-01T08:30", zone: "+08:00" },
  { place: kyotoStationNamed, local: "2026-10-03T09:00", zone: "+09:00" },
  { place: kiyomizuEnglish, local: "2026-10-03T13:00", zone: "+09:00" },
]);

/** Whether any ask carried one of these points. */
export const askedAbout = (asks: PoiAsk[], points: Point[]) =>
  asks.some((ask) => ask.points.some((p) => points.some((q) => Math.abs(p.lat - q.lat) < 1e-6 && Math.abs(p.lng - q.lng) < 1e-6)));
