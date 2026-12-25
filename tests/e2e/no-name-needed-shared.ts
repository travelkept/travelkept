import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { onPhone, saveButton } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { placeRows, poiAsks, type Candidate } from "./poi-helpers";

// Steps shared by both-no-name-needed.spec.ts and one-no-name-needed.spec.ts.

// ---- The trip: two days in Shanghai, December 2026

export const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

export const dec3 = "2026-12-03";

export const dec4 = "2026-12-04";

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
  noNameNeeded?: boolean;
}

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

const nightMarket: Candidate = { name: "Night Market", tag: "amenity=marketplace", distanceMeters: 60, providerId: "osm:W2003" };

export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

const far: SavedPlace = { id: "far", lat: 31.2301, lng: 121.4702, source: "inferred", candidates: [nightMarket] };

export const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

export const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred" };

let hashes = 0;

export const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace, timeSource = "metadata") => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "4").padEnd(64, "f"), time: at(date, hhmm), timeSource, coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

interface Changes {
  /** Fields to change on places, by id. */
  places?: Record<string, Partial<SavedPlace>>;
  /** The second visit to the lane, at 15:00 on day 2, also has its time from the file. */
  laneTwoFromFile?: boolean;
}

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: the lane, unnamed, no candidates, 14:20, two photos; the corner, unnamed,
 *   two candidates within 30 m, 16:05, one photo; a far spot, unnamed, one candidate 60 m off,
 *   17:00, one photo; The Bund, 18:30, one photo;
 * - Day 2, Fri 4 Dec: the alley, a point picked by hand and never named, 11:10, one photo;
 *   "Noodles", a titled log at the lane, 12:00, one photo; back at the lane at 15:00, one photo;
 *   "Tea" at a quiet unnamed place at 17:00, written by hand, no photos.
 * "Name places · 4": the lane (two visits, three photos), the corner, the far spot and the alley;
 * the to-do count is their six photos (the titled log's not counted).
 */
export function shanghaiTrip(changes: Changes = {}): StoredTripJson {
  const placed = (p: SavedPlace): SavedPlace => ({ ...p, ...changes.places?.[p.id] });
  const fromFile = changes.laneTwoFromFile === true;
  return {
    schemaVersion: 1,
    trip: { id: "shanghai-no-name", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
    places: [lane, corner, far, bund, alley, quiet].map(placed),
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
      { id: "far-1", time: at(dec3, "17:00"), createdAt: stamp, placeId: "far" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
      { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
      { id: "noodles", time: at(dec4, "12:00"), createdAt: stamp, placeId: "lane", title: "Noodles" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane", ...(fromFile ? { todo: ["time-from-file"] } : {}) },
      { id: "tea", time: at(dec4, "17:00"), createdAt: stamp, placeId: "quiet", description: "Tea" },
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", lane),
      photo("l2", "lane-1", dec3, "14:25", lane),
      photo("c1", "corner-1", dec3, "16:05", corner),
      photo("f1", "far-1", dec3, "17:00", far),
      photo("b1", "bund-1", dec3, "18:30", bund),
      photo("a1", "alley-1", dec4, "11:10", alley),
      photo("n1", "noodles", dec4, "12:00", lane),
      photo("l3", "lane-2", dec4, "15:00", lane, fromFile ? "file" : "metadata"),
    ],
  };
}

export async function openTrip(page: Page, trip: StoredTripJson = shanghaiTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

export const savedPlace = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.places as SavedPlace[]).find((p) => p.id === id);

// ---- What the screens offer

export const noNameNeeded = (where: Locator) => where.getByRole("button", { name: "No name needed", exact: true });

export const undo = (where: Locator) => where.getByRole("button", { name: "Undo", exact: true });

/** The trip page's note, "Removed from to do", with its "Undo". */
export const removedNote = (page: Page) => page.getByRole("status").filter({ hasText: "Removed from to do" });

export const namePlacesHeading = (page: Page, n: number) => page.getByRole("heading", { name: `Name places · ${String(n)}`, exact: true });

/** The list's own heading line, "6 photos left · Shanghai walk". */
export const leftLine = (page: Page) => page.locator(".todo-title p");

export const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "14:20");

export const cornerRow = (page: Page) => rowAt(page, "16:05");

export const alleyRow = (page: Page) => rowAt(page, "11:10");

export const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });

export const chips = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const card = logById;

export const laneCoords = "31.208, 121.464";

/** The titles of the logs, as the phone's sheet is named. */
const titles: Record<string, string> = {
  "lane-1": laneCoords,
  "lane-2": laneCoords,
  "corner-1": "31.216, 121.456",
  "far-1": "31.230, 121.470",
  "alley-1": "31.224, 121.446",
  "bund-1": "The Bund",
  noodles: "Noodles",
};

/** Where a log's edit form is: on a phone the open sheet holding Save, on a desktop the log's card. */
const formOf = (page: Page, logId: string): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : logById(page, logId);

export async function openForm(page: Page, logId: string, title = titles[logId] ?? logId): Promise<Locator> {
  if (onPhone()) {
    await logById(page, logId).click();
    await page.getByRole("dialog", { name: title, exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  } else {
    await logById(page, logId).getByRole("button", { name: "Edit", exact: true }).click();
  }
  const form = formOf(page, logId);
  await expect(saveButton(form)).toBeVisible();
  return form;
}

export const todoBox = (form: Locator) => form.getByRole("region", { name: "To do", exact: true }).or(form.getByRole("group", { name: "To do", exact: true }));

export const seeAll = (where: Locator) => where.getByRole("button", { name: /^See all to do \(\d+\)$/ });

/** The box of a place marked "No name needed": those words, "Undo" and "See all to do (N)", and nothing else. */
export async function expectMarkedBox(box: Locator, todo: number): Promise<void> {
  await expect(box).toContainText("No name needed");
  await expect(undo(box)).toBeVisible();
  await expect(seeAll(box)).toHaveText(`See all to do (${String(todo)})`);
  await expect(noNameNeeded(box)).toHaveCount(0);
  await expect(chips(box)).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Look up again", exact: true })).toHaveCount(0);
  await expect(openInMaps(box)).toHaveCount(0);
  await expect(box).not.toContainText(/No nearby place found|Several places nearby/);
  // "No name needed · Undo" reads as one line.
  await expect.poll(async () => {
    const state = await box.getByText("No name needed", { exact: false }).first().boundingBox();
    const undoBox = await undo(box).boundingBox();
    return state !== null && undoBox !== null && Math.abs((undoBox.y + undoBox.height / 2) - (state.y + state.height / 2)) < 6;
  }, { message: "Undo on the line of 'No name needed'" }).toBe(true);
}
