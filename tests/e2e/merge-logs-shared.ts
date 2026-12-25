import { expect, type Page } from "@playwright/test";
import { mergeTrip, openMergeTrip, saved } from "./merge-helpers";

// Steps shared by both-merge-logs.spec.ts and one-merge-logs.spec.ts.

export const mergeable = ["y10", "y11", "y12", "tea", "y14", "y15", "y2", "lost", "lost2"];

const tripName = mergeTrip.trip.name;

export const tripHeading = (page: Page) => page.getByRole("heading", { name: tripName, exact: true });

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

/** Nothing was saved: the trip on the device is the one written. */
export async function expectUnchanged(page: Page): Promise<void> {
  const trip = await saved(page);
  expect(trip.logs.map((l) => l.id).sort()).toEqual(mergeTrip.logs.map((l) => l.id).sort());
  expect(trip.photos.map((p) => `${p.id}:${p.logId}`).sort()).toEqual(mergeTrip.photos.map((p) => `${p.id}:${p.logId}`).sort());
}

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
export async function openFromList(page: Page): Promise<void> {
  await openMergeTrip(page);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
}
