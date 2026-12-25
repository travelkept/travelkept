import { expect, type Page } from "@playwright/test";
import { editTrip, openEditTrip } from "./edit-helpers";

// Steps shared by both-back-layers.spec.ts and one-back-layers.spec.ts.

const tripName = editTrip.trip.name;

export const tripHeading = (page: Page) => page.getByRole("heading", { name: tripName, exact: true });

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

export const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
export async function openFromList(page: Page): Promise<void> {
  await openEditTrip(page);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
}
