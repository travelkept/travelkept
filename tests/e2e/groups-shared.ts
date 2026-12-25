import { expect, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { beijingTrip, groupCard, hideStops, openGroupTrip, palaceGroup, showStops, type GroupTrip } from "./group-helpers";

// Steps shared by both-groups.spec.ts and one-groups.spec.ts.

export const palace = (page: Page) => groupCard(page, "Forbidden City");

/** Opens the palace trip with its group and expands the group. */
export async function openExpanded(page: Page, trip: GroupTrip = beijingTrip([palaceGroup])): Promise<void> {
  await openGroupTrip(page, trip);
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
}
