import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { onPhone, saveButton, todoButton, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { placeRows, poiAsks, type Candidate } from "./poi-helpers";

// Steps shared by both-todo-in-edit.spec.ts and one-todo-in-edit.spec.ts.

// ---- The trip: two days in Shanghai, December 2026

export const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

const dec3 = "2026-12-03";

export const dec4 = "2026-12-04";

export const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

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

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

const nightMarket: Candidate = { name: "Night Market", tag: "amenity=marketplace", distanceMeters: 60, providerId: "osm:W2003" };

export const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

const far: SavedPlace = { id: "far", lat: 31.2301, lng: 121.4702, source: "inferred", candidates: [nightMarket] };

export const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred" };

let hashes = 0;

const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "9").padEnd(64, "b"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: the lane, unnamed, no candidates, 14:20, two photos; the corner, unnamed,
 *   two candidates within 30 m, 16:05, one photo; a far spot, unnamed, one candidate 60 m off,
 *   17:00, one photo; The Bund, 18:30, one photo;
 * - Day 2, Fri 4 Dec: the alley, a point picked by hand and never named, 11:10, one photo;
 *   "Noodles", a titled log at the lane, 12:00, one photo; back at the lane at 15:00, one photo;
 *   "Tea" at a quiet unnamed place at 17:00, written by hand, no photos.
 * Places to name: the lane, the corner, the far spot and the alley; the to-do count is their six
 * photos (the titled log's not counted).
 */
export function shanghaiTrip(changes: { alley?: SavedPlace; logs?: StoredTripJson["logs"] } = {}): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id: "shanghai-todo-edit", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
    places: [lane, corner, far, bund, changes.alley ?? alley, quiet],
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
      { id: "far-1", time: at(dec3, "17:00"), createdAt: stamp, placeId: "far" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
      { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
      { id: "noodles", time: at(dec4, "12:00"), createdAt: stamp, placeId: "lane", title: "Noodles" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
      { id: "tea", time: at(dec4, "17:00"), createdAt: stamp, placeId: "quiet", description: "Tea" },
      ...(changes.logs ?? []),
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", lane),
      photo("l2", "lane-1", dec3, "14:25", lane),
      photo("c1", "corner-1", dec3, "16:05", corner),
      photo("f1", "far-1", dec3, "17:00", far),
      photo("b1", "bund-1", dec3, "18:30", bund),
      photo("a1", "alley-1", dec4, "11:10", alley),
      photo("n1", "noodles", dec4, "12:00", lane),
      photo("l3", "lane-2", dec4, "15:00", lane),
    ],
  };
}

export async function openShanghai(page: Page, trip: StoredTripJson = shanghaiTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

export const savedPlace = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.places as SavedPlace[]).find((p) => p.id === id);

// ---- What the screens offer

/** The titles of the logs, as the phone's sheet is named. */
const titles: Record<string, string> = {
  "lane-1": "31.208, 121.464",
  "lane-2": "31.208, 121.464",
  "corner-1": "31.216, 121.456",
  "far-1": "31.230, 121.470",
  "alley-1": "31.224, 121.446",
  "bund-1": "The Bund",
  noodles: "Noodles",
  tea: "31.195, 121.437",
  "lane-note": "31.208, 121.464",
};

/** Where a log's edit form is: on a phone the open sheet holding Save, on a desktop the log's card. */
export const formOf = (page: Page, logId: string): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : logById(page, logId);

/** Opens the log (on a phone, its sheet) and its edit form, and gives where the form is. */
export async function openForm(page: Page, logId: string): Promise<Locator> {
  if (onPhone()) {
    await logById(page, logId).click();
    await page.getByRole("dialog", { name: titles[logId] ?? logId, exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  } else {
    await logById(page, logId).getByRole("button", { name: "Edit", exact: true }).click();
  }
  const form = formOf(page, logId);
  await expect(saveButton(form)).toBeVisible();
  return form;
}

export const todoBox = (form: Locator) => form.getByRole("region", { name: "To do", exact: true }).or(form.getByRole("group", { name: "To do", exact: true }));

export const chips = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const chip = (where: Locator, name: string) => where.getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `) });

export const lookUpAgainIn = (where: Locator) => where.getByRole("button", { name: "Look up again", exact: true });

export const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });

export const seeAll = (where: Locator) => where.getByRole("button", { name: /^See all to do \(\d+\)$/ }).or(where.getByRole("link", { name: /^See all to do \(\d+\)$/ }));

export const titleField = (form: Locator) => form.getByLabel("Title", { exact: true });

export const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));

export const laneRow = (page: Page) => placeRows(page).filter({ hasText: "14:20" });

/** The form is gone and the list is showing. */
export async function expectListShowing(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
}

/** The trip's map and cards, with no list and no form. */
export async function expectBareTrip(page: Page): Promise<void> {
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
}

export const header = (box: Locator) => box.getByText(/^Name this place · /i);

/** The box's "Type a name", given the box. */
export const nameInput = (box: Locator) => box.getByRole("textbox", { name: "Type a name", exact: true });
