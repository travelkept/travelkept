import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { estimatedPlace, onPhone, timeMayBeWrong, todoHeading } from "./edit-helpers";
import { mapArea } from "./map-helpers";
import { placeRows, type Candidate } from "./poi-helpers";
import { swipe } from "./touch-helpers";

// Steps shared by both-todo-viewer.spec.ts and one-todo-viewer.spec.ts.

// ---- The trip: two days in Shanghai, December 2026

export const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

export const dec3 = "2026-12-03";

const dec4 = "2026-12-04";

export const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

const yu: SavedPlace = { id: "yu", lat: 31.2272, lng: 121.4921, name: "Yu Garden", source: "search" };

let hashes = 0;

export const photo = (id: string, logId: string, date: string, hhmm: string, fields: Record<string, unknown> = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "8").padEnd(64, "f"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
};

export const present = (p: SavedPlace) => ({ coords: { kind: "present", lat: p.lat, lng: p.lng } });

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - the lane, unnamed, no candidates, owed no lookup: Thu 3 Dec 14:20 (photos 14:20, 14:25), Fri 4
 *   Dec 15:00 (one photo), and "Noodles on the lane", titled, Fri 12:00 (one photo), which does
 *   not count for its row. Its row: 2 visits, 3 photos;
 * - the corner, unnamed, with candidates: Thu 16:43 (one photo), Thu 18:10 (one photo), Fri 10:02
 *   (two photos). Its row: 3 visits, 4 photos;
 * - the alley, a point picked by hand and never named: Fri 11:10, one photo. One visit;
 * - The Bund: Thu 18:30, two photos whose times came from the file ("Time may be wrong");
 * - Yu Garden: Fri 13:00, three photos, the 13:05 and 13:10 ones estimated ("Estimated place");
 * - "Dumpling shop", a place to find, Fri 17:00, one photo; "Tea house", a place to find written
 *   by hand, Fri 19:00, no photos.
 */
export function shanghaiTrip(overrides: { lane?: SavedPlace } = {}): StoredTripJson {
  const theLane = overrides.lane ?? lane;
  return {
    schemaVersion: 1,
    trip: { id: "shanghai-viewer", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
    places: [theLane, corner, alley, bund, yu],
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "corner-1", time: at(dec3, "16:43"), createdAt: stamp, placeId: "corner" },
      { id: "corner-2", time: at(dec3, "18:10"), createdAt: stamp, placeId: "corner" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund", todo: ["time-from-file"] },
      { id: "corner-3", time: at(dec4, "10:02"), createdAt: stamp, placeId: "corner" },
      { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
      { id: "lane-titled", time: at(dec4, "12:00"), createdAt: stamp, placeId: "lane", title: "Noodles on the lane" },
      { id: "yu-1", time: at(dec4, "13:00"), createdAt: stamp, placeId: "yu" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
      { id: "dumplings", time: at(dec4, "17:00"), createdAt: stamp, toFind: { name: "Dumpling shop", area: "Huangpu" } },
      { id: "tea", time: at(dec4, "19:00"), createdAt: stamp, toFind: { name: "Tea house" } },
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", present(lane)),
      photo("l2", "lane-1", dec3, "14:25", present(lane)),
      photo("c1", "corner-1", dec3, "16:43", present(corner)),
      photo("c2", "corner-2", dec3, "18:10", present(corner)),
      photo("b1", "bund-1", dec3, "18:30", { ...present(bund), timeSource: "file" }),
      photo("b2", "bund-1", dec3, "18:34", { ...present(bund), timeSource: "file" }),
      photo("c3", "corner-3", dec4, "10:02", present(corner)),
      photo("c4", "corner-3", dec4, "10:06", present(corner)),
      photo("a1", "alley-1", dec4, "11:10", present(alley)),
      photo("t1", "lane-titled", dec4, "12:00", present(lane)),
      photo("y1", "yu-1", dec4, "13:00", present(yu)),
      photo("y2", "yu-1", dec4, "13:05", { estimated: "neighbours" }),
      photo("y3", "yu-1", dec4, "13:10", { estimated: "neighbours" }),
      photo("l3", "lane-2", dec4, "15:00", present(lane)),
      photo("d1", "dumplings", dec4, "17:00"),
    ],
  };
}

export async function openShanghai(page: Page, trip: StoredTripJson = shanghaiTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

// ---- What the screens offer

export const photosButton = (row: Locator) => row.getByRole("button", { name: /^Show the (\d+ photos|photo)$/ });

export const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "14:20");

export const alleyRow = (page: Page) => rowAt(page, "11:10");

export const timeRow = (page: Page) => timeMayBeWrong(page).getByRole("listitem").filter({ hasText: "18:30" });

export const estimatedRow = (page: Page) => estimatedPlace(page).getByRole("listitem").filter({ hasText: "13:00" });

const findGroup = (page: Page) => page.getByRole("heading", { name: /^Places to find · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");

export const findRow = (page: Page, name: string) => findGroup(page).getByRole("listitem").filter({ hasText: name });

export const anyViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));

export const count = (page: Page) => anyViewer(page).locator(".viewer-count");

export const closeButton = (page: Page) => anyViewer(page).getByRole("button", { name: "Close", exact: true });

export const nextButton = (page: Page) => anyViewer(page).getByRole("button", { name: /^Next( photo)?$/ });

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** A swipe across the middle of the viewer's stage by `dx`, `dy`. */
export async function swipeStage(page: Page, dx: number, dy: number): Promise<void> {
  const b = await box(anyViewer(page).locator(".viewer-stage"));
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await swipe(page, { x: c.x - dx / 2, y: c.y - dy / 2 }, { x: c.x + dx / 2, y: c.y + dy / 2 }, { steps: 12, ms: 200 });
}

/** Moves to the next photo as each size does: a swipe left on a phone, Next on a desktop. */
export async function nextPhoto(page: Page): Promise<void> {
  if (onPhone()) await swipeStage(page, -240, 0);
  else await nextButton(page).click();
}

/** Opens the viewer from a row's photos, and waits for its photo. */
export async function openFrom(row: Locator): Promise<void> {
  const page = row.page();
  await expect(row).toBeVisible();
  await photosButton(row).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyViewer(page).locator(".viewer-stage .large-photo")).toBeVisible();
}

/** The list is showing, with no viewer over it. */
export async function expectListAlone(page: Page): Promise<void> {
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
}
