import { expect, type Page } from "@playwright/test";
import { mapArea, pin, pinCard, type StoredTrip } from "./map-helpers";

// Steps shared by both-pin-card.spec.ts and one-pin-card.spec.ts.

// The card a selected pin shows on the map (spec/features/map.md, "Map and timeline together",
// the bullets after the first: the card is above every other marker; what closes it and what does
// not; the card as a layer for the back button) and spec/features/timeline.md, "Layout", the
// paragraph on the back button (the card is the first layer back closes; its ways of closing take
// its step away).

export const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });

export const tripHeading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

/** Opens a stored trip from the trip list, so one back from the bare trip returns to the list. */
export async function openFromList(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: name }).getByText(name, { exact: true }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

export async function expectList(page: Page): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
}

/** Selects a pin and waits for its card. */
export async function openCard(page: Page, pinName: string, place = pinName): Promise<void> {
  await pin(page, pinName).click();
  await expect(pinCard(page, place)).toBeVisible();
}

// ---- Trips

export const log = (id: string, instant: string, placeId: string) => ({ id, time: { instant, zone: "+09:00", zoneSource: "metadata" }, createdAt: instant, placeId });

/** Kyoto, a temple and a garden 45 km apart, then Tokyo the next day: far enough to fly to once zoomed in. */
export const kyotoThenTokyo: StoredTrip = {
  trip: { id: "kyoto-tokyo", name: "Kyoto then Tokyo", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "garden", lat: 35.0, lng: 136.2, name: "Garden", source: "manual" },
    { id: "tower", lat: 35.6586, lng: 139.7454, name: "Tokyo Tower", source: "manual" },
    { id: "station", lat: 35.6812, lng: 139.7671, name: "Tokyo Station", source: "manual" },
  ],
  logs: [
    log("temple", "2026-10-22T00:00:00Z", "temple"),
    log("garden", "2026-10-22T03:00:00Z", "garden"),
    log("tower", "2026-10-23T01:00:00Z", "tower"),
    log("station", "2026-10-23T03:00:00Z", "station"),
  ],
};
