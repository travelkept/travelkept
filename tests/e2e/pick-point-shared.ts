import { expect, type Locator, type Page } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { editTrip, noPlace, openEdit, openEditTrip, openTodo, pickBar, pickPoint, placeButton, saved, type EditTrip } from "./edit-helpers";
import { centre, mapArea, pin, settledCentre } from "./map-helpers";
import { type Point } from "./pick-helpers";

// Steps shared by both-pick-point.spec.ts and one-pick-point.spec.ts.

export const garden = "Garden, 2 visits";

export const temple = "Temple, 2 visits";

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Whether the red pin marks `at`: its tip is on the point, so the pin sits just above it. Within
 * 40 pixels of its middle, well under the 100 pixels between the points the tests tap.
 */
const pinNear = async (page: Page, at: Point) => distance(await centre(preview(page)), at) < 40;

export async function expectPinAt(page: Page, at: Point, message = "the red pin is at the tapped point"): Promise<void> {
  await expect(preview(page)).toBeVisible();
  await expect.poll(() => pinNear(page, at), { message }).toBe(true);
}

/** Opens the log's form and starts picking from its Move, once the drawn map offers it. */
export async function pickForForm(page: Page, logId = "burst", title = "Note"): Promise<Locator> {
  const form = await openEdit(page, logId, title);
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  // On a phone the sheet has just stepped aside and the map is still growing to fill the screen.
  await settledCentre(pin(page, temple));
  return form;
}

const giveItAPlace = (page: Page, hhmm: string) =>
  noPlace(page).getByRole("listitem").filter({ hasText: hhmm }).getByRole("button", { name: "Give it a place", exact: true });

/** Opens the to-do list and starts picking a point for the 15:20 row with no place. */
export async function pickForRow(page: Page): Promise<void> {
  await openTodo(page);
  await giveItAPlace(page, "15:20").click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  // On a phone the list has just stepped aside and the map is still growing to fill the screen.
  await settledCentre(pin(page, temple));
}

/** Nothing was saved: the trip in storage is still the one the test wrote. */
export async function expectNothingSaved(page: Page, trip: EditTrip = editTrip): Promise<void> {
  // Long enough for a save that was going to happen to have been written.
  await page.waitForTimeout(500);
  expect(await saved(page)).toEqual(trip);
}

export const tripName = editTrip.trip.name;

/** Writes the trip and opens it from the trip list, so the page has a back step to take. */
export async function openFromList(page: Page): Promise<void> {
  await openEditTrip(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(page.getByRole("heading", { name: tripName, exact: true })).toBeVisible();
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}
