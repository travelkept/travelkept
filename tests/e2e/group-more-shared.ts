import { expect, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { beijingTrip, groupCard, hideStops, openGroupTrip, palaceGroup, showStops, type GroupTrip } from "./group-helpers";

// Steps shared by both-group-more.spec.ts and one-group-more.spec.ts.

export const palace = (page: Page) => groupCard(page, "Forbidden City");

/** A second group, over Jingshan Park and the Temple of Heaven the next morning. */
export const parkGroup = { id: "grp-park", name: "Park and temple", logs: ["jingshan", "heaven"] };

export const park = (page: Page) => groupCard(page, "Park and temple");

/** Opens the palace trip with its group and expands the group. */
export async function openExpanded(page: Page, trip: GroupTrip = beijingTrip([palaceGroup])): Promise<void> {
  await openGroupTrip(page, trip);
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
}
