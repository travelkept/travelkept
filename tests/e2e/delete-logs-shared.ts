import { expect, type Page } from "@playwright/test";
import { mapArea } from "./map-helpers";
import { mergeTrip, openMergeTrip, saved, type MergeTrip } from "./merge-helpers";

// Steps shared by both-delete-logs.spec.ts and one-delete-logs.spec.ts.

const tripName = mergeTrip.trip.name;

export const tripHeading = (page: Page) => page.getByRole("heading", { name: tripName, exact: true });

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

export const yuPin = (page: Page) => mapArea(page).getByRole("button", { name: /^Yu Garden, \d+ visits?$/ });

/** The names of the photo files of these photos of mergeTrip, found by their hash. */
export const filesOf = (files: string[], ...photoIds: string[]) =>
  files.filter((name) => photoIds.some((id) => name.includes((mergeTrip.photos.find((p) => p.id === id)?.contentHash ?? "-").slice(0, 12))));

/** Nothing was saved: the trip on the device is the one written. */
export async function expectUnchanged(page: Page, trip: MergeTrip = mergeTrip): Promise<void> {
  const now = await saved(page);
  expect(now.logs.map((l) => l.id).sort()).toEqual(trip.logs.map((l) => l.id).sort());
  expect(now.photos.map((p) => p.id).sort()).toEqual(trip.photos.map((p) => p.id).sort());
  expect(now.places.map((p) => p.id).sort()).toEqual(trip.places.map((p) => p.id).sort());
}

/** Waits for the save that removes these logs. */
export async function savedWithout(page: Page, ...logIds: string[]): Promise<MergeTrip> {
  await expect.poll(async () => (await saved(page)).logs.some((l) => logIds.includes(l.id)), { message: "the delete is saved" }).toBe(false);
  return saved(page);
}

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
export async function openFromList(page: Page): Promise<void> {
  await openMergeTrip(page);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
}
