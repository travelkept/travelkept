import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-open-in-maps.spec.ts and one-open-in-maps.spec.ts.

// ---- The trip: two days in Shanghai, December 2026 (as in both-name-unnamed.spec.ts)

interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

export const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

export const dec3 = "2026-12-03";

const dec4 = "2026-12-04";

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
}

export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

export const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

export const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

let hashes = 0;

export const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "7").padEnd(64, "d"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

export const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: lane, unnamed, no candidates, 14:20, two photos; corner, unnamed, with two
 *   candidates, 16:05, one photo; The Bund, named, 18:30, one photo;
 * - Day 2, Fri 4 Dec: alley, a point picked by hand and never named, 11:10, one photo (visited
 *   once); back at the lane at 15:00, one photo (so the lane is visited twice).
 */
const shanghai = {
  schemaVersion: 1,
  trip: { id: "shanghai-maps", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
  places: [lane, corner, bund, alley],
  logs: [
    { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
    { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
    { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
    { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
    { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
  ],
  photos: [
    photo("l1", "lane-1", dec3, "14:20", lane),
    photo("l2", "lane-1", dec3, "14:25", lane),
    photo("c1", "corner-1", dec3, "16:05", corner),
    photo("b1", "bund-1", dec3, "18:30", bund),
    photo("a1", "alley-1", dec4, "11:10", alley),
    photo("l3", "lane-2", dec4, "15:00", lane),
  ],
} satisfies StoredTripJson;

export async function openShanghai(page: Page): Promise<void> {
  await storeTrip(page, shanghai, Object.fromEntries(shanghai.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

export const tripNow = async (page: Page) => (await savedTrip(page)).tripJson;

/** Amap's marker page, longitude first, the point marked as GPS's for Amap to convert. */
export const amapHref = (p: { lat: number; lng: number }) =>
  `https://uri.amap.com/marker?position=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&coordinate=wgs84&callnative=1&src=TravelKept`;

/** Answers every Google and Amap page with a stub, so following a link needs no network. */
export async function stubMaps(page: Page): Promise<void> {
  for (const site of ["https://www.google.com/**", "https://uri.amap.com/**"]) {
    await page.context().route(site, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Map stub</title><p>Map stub</p>" }));
  }
}

/** Follows `link` and gives the tab it opened, once loaded. */
export async function followToNewTab(page: Page, link: Locator): Promise<Page> {
  await expect(link).toBeVisible();
  const opened = page.waitForEvent("popup");
  await link.click();
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
}

// ---- What the screens offer

export const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });

export const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");

export const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");

export const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "14:20");

export const cornerRow = (page: Page) => rowAt(page, "16:05");

export const alleyRow = (page: Page) => rowAt(page, "11:10");

export const typeANameIn = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

/** A place's pin, by the start of its name ("31.208, 121.464, 2 visits"). */
export const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });

export const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });

export async function expectAmapLink(link: Locator, place: { lat: number; lng: number }): Promise<void> {
  await expectWebLink(link, amapHref(place));
}

export async function expectWebLink(link: Locator, href: string): Promise<void> {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /(^|\s)noopener(\s|$)/);
}
