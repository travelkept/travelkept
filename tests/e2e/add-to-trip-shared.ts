import { type Page } from "@playwright/test";
import { kyotoAndTokyo, type Stored } from "./add-place-helpers";
import { mapArea, openStoredTrip } from "./map-helpers";

// Steps shared by both-add-to-trip.spec.ts and one-add-to-trip.spec.ts.

const duringTrip = new Date("2026-10-22T05:30:00Z");

/** A trip with no logs, in Kyoto, saved before the app opens it. */
export const emptyKyoto: Stored = { trip: { id: "empty-kyoto", name: "Kyoto later", homeZone: "Asia/Tokyo" }, places: [], logs: [] };

export async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
}

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const mapHint = (page: Page) => mapArea(page).getByText("Your places will appear here", { exact: true });
