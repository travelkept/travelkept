import { expect, type Locator, type Page } from "@playwright/test";
import { editTrip, openEdit, openEditTrip, renameButton, renameInput, saved, type EditTrip } from "./edit-helpers";
import { setPoi, type Candidate } from "./poi-helpers";

// Steps shared by both-rename-helpers.spec.ts and one-rename-helpers.spec.ts.

// ---- What the screen offers

export const nearbyButton = (where: Locator) => where.getByRole("button", { name: "Nearby places", exact: true });

export const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+\s?m$/ });

export const candidate = (where: Locator, label: string) => where.getByRole("button", { name: label, exact: true });

export const looking = "Looking up nearby places";

export const noneFound = "No nearby place found";

// The links, as both-open-in-maps.spec.ts gives them: Google Maps outside mainland China, Amap's
// marker page inside it, the point to six decimals, in a new tab.
const pair = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export const googleHref = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${pair(p)}`;

export async function expectWebLink(link: Locator, href: string): Promise<void> {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /(^|\s)noopener(\s|$)/);
}

export const found = (name: string, tag: string, distanceMeters: number, providerId: string): Candidate => ({ name, tag, distanceMeters, providerId });

const longshan = found("Longshan Temple", "amenity=place_of_worship", 0, "osm:W9001");

export const herbLane = found("Herb Lane", "shop=herbalist", 18, "osm:N9002");

const bopiliao = found("Bopiliao", "tourism=attraction", 24, "osm:W9003");

const ancientStreet = found("Ancient Street", "historic=district", 24, "osm:R9004");

const station = found("Longshan Temple Station", "railway=station", 40, "osm:N9005");

export const market = found("Night Market", "amenity=marketplace", 60, "osm:W9006");

const cafe = found("Corner Café", "amenity=cafe", 70, "osm:N9007");

/** Seven things near the temple, given out of order; two at 24 m. */
export const aroundTemple = [cafe, bopiliao, station, longshan, market, ancientStreet, herbLane];

/** The nearest five, nearest first, Ancient Street before Bopiliao by name, as their buttons read. */
export const nearestFive = [
  "Longshan Temple · Place of worship · 0 m",
  "Herb Lane · Herbalist · 18 m",
  "Ancient Street · District · 24 m",
  "Bopiliao · Attraction · 24 m",
  "Longshan Temple Station · Station · 40 m",
];

export const longshanLabel = "Longshan Temple · Place of worship · 0 m";

/** Opens the morning's form at the temple and Rename's input. */
export async function openRename(page: Page, trip: EditTrip = editTrip): Promise<Locator> {
  await openEditTrip(page, trip);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await expect(renameInput(form)).toBeVisible();
  return form;
}

/** Taps Nearby places and waits for the candidates the fake was told to find. */
export async function lookNearby(page: Page, form: Locator, candidates: Candidate[] = aroundTemple): Promise<void> {
  await setPoi(page, { otherwise: candidates });
  await nearbyButton(form).click();
  await expect(candidateButtons(form).first()).toBeVisible();
}

export const savedPlace = async (page: Page, id: string) => (await saved(page)).places.find((p) => p.id === id) as (EditTrip["places"][number] & { providerId?: string }) | undefined;
