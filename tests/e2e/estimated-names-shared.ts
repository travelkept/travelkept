import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredPhoto, type StoredTripJson } from "./card-helpers";
import { estimatedPlace } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { placeRows, type Candidate } from "./poi-helpers";

// Steps shared by both-estimated-names.spec.ts and one-estimated-names.spec.ts.

// ---- What the service finds

export const hall: Candidate = { name: "Hall of Supreme Harmony", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W4001" };

export const meridian: Candidate = { name: "Meridian Gate", tag: "tourism=attraction", distanceMeters: 41, providerId: "osm:W4002" };

// ---- The trip: a day in Beijing, Thursday 10 December 2026

const dec10 = "2026-12-10";

const at = (hhmm: string) => ({ instant: new Date(`${dec10}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

const stamp = new Date("2026-12-11T01:00:00Z").toISOString();

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
  lookUp?: boolean;
  noNameNeeded?: boolean;
}

interface SavedLog {
  id: string;
  time: ReturnType<typeof at>;
  createdAt: string;
  placeId?: string;
  title?: string;
}

interface SavedPhoto extends StoredPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: ReturnType<typeof at>;
  timeSource: string;
  coords: { kind: string; lat?: number; lng?: number };
  estimated?: string;
}

/** The Forbidden City, where photos were placed from location history: unnamed, two candidates. */
export const palace: SavedPlace = { id: "palace", lat: 39.91512, lng: 116.39301, source: "inferred", candidates: [hall, meridian] };

export const palaceWords = "39.915, 116.393";

/** Jingshan Park, named, where the photos had their own coordinates. */
const jingshan: SavedPlace = { id: "jingshan", lat: 39.9253, lng: 116.3966, name: "Jingshan Park", source: "search" };

let hashes = 0;

export const photo = (id: string, logId: string, hhmm: string, fields: Partial<SavedPhoto> = {}): SavedPhoto => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "4").padEnd(64, "b"), time: at(hhmm), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
};

export const log = (id: string, hhmm: string, placeId: string, fields: Partial<SavedLog> = {}): SavedLog => ({ id, time: at(hhmm), createdAt: stamp, placeId, ...fields });

/**
 * Beijing, home zone Asia/Shanghai:
 * - "palace-am", at the palace, 10:00 – 10:05: two photos placed from location history;
 * - "park", Jingshan Park, 12:00: one photo with its own coordinates;
 * then the places, logs and photos given; `palace` stands in for the palace as saved.
 */
export function beijing(options: { palace?: SavedPlace; places?: SavedPlace[]; logs?: SavedLog[]; photos?: SavedPhoto[] } = {}): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id: "beijing-estimated", name: "Beijing", homeZone: "Asia/Shanghai" },
    places: [options.palace ?? palace, jingshan, ...(options.places ?? [])],
    logs: [log("palace-am", "10:00", "palace"), log("park", "12:00", "jingshan"), ...(options.logs ?? [])],
    photos: [
      photo("p1", "palace-am", "10:00", { estimated: "history" }),
      photo("p2", "palace-am", "10:05", { estimated: "history" }),
      photo("j1", "park", "12:00", { coords: { kind: "present", lat: jingshan.lat, lng: jingshan.lng } }),
      ...(options.photos ?? []),
    ],
  } satisfies StoredTripJson;
}

export async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

export const savedPlace = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.places as SavedPlace[]).find((p) => p.id === id);

export const savedPhoto = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.photos as SavedPhoto[]).find((p) => p.id === id);

// ---- What the screens offer

/** An "Estimated place" row, by its log's time. */
export const estimatedRow = (page: Page, hhmm: string) => estimatedPlace(page).getByRole("listitem").filter({ hasText: hhmm });

/** A "Name places" row, by its first visit's time. */
export const nameRow = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const candidateButton = (where: Locator, c: Candidate) => where.getByRole("button", { name: new RegExp(`^${c.name} · .+ · ${String(c.distanceMeters)} m$`) });

export const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });

export const confirm = (where: Locator, place: string) => where.getByRole("button", { name: `Confirm ${place}`, exact: true });

export const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });

export const noNameNeeded = (where: Locator) => where.getByRole("button", { name: "No name needed", exact: true });

/** Amap's marker page for a point in mainland China, as "Name places" opens it in a browser. */
export const amapHref = (p: { lat: number; lng: number }) =>
  `https://uri.amap.com/marker?position=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&coordinate=wgs84&callnative=1&src=TravelKept`;

export const several = "Several places nearby";

/** Every state a place to name can be in, in its row's words. */
export const stateWords = /Several places nearby|A place nearby|No nearby place found|Looking up|Waiting/;

/** The row offers nothing but "Confirm <place>": no state words, no candidates, no map link. */
export async function expectConfirmAlone(row: Locator, place: string): Promise<void> {
  await expect(confirm(row, place)).toBeVisible();
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(openInMaps(row)).toHaveCount(0);
  await expect(row).not.toContainText(stateWords);
}
