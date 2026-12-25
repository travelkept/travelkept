import { expect, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { editTrip, onPhone, openEditTrip, openTodo, timeMayBeWrong, todoButton, todoHeading, type EditTrip } from "./edit-helpers";

// Steps shared by both-todo-back.spec.ts and one-todo-back.spec.ts.

// The back button and the to-do list (spec/features/timeline.md, "Layout", the paragraphs on the
// back button; spec/platform.md, "The Android app"; spec/features/photo-import.md, "A to-do list"):
// back on the list closes it and shows the map, as its own back arrow does. What the list opens in
// its place (the edit form of "Edit time" and "Type a name", an assistant's sheet, choosing logs to
// merge started from that form) returns to the list on back, or on Discard after back asked about
// changes; closed any other way it shows the trip, with no step left for the list. What opens over
// the list ("Choose a place", a point being picked) closes back to the list.
//
// The trip is `editTrip` (edit-helpers.ts): "burst" and "late" have no place, "filetime" (Garden,
// 18:00) has a file time, and "lunch" is at the Garden too, so the two can be merged.

const tripName = editTrip.trip.name;

const tripHeading = (page: Page) => page.getByRole("heading", { name: tripName, exact: true });

const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

export const saveButton = (where: Page | Locator) => where.getByRole("button", { name: "Save", exact: true });

/** Where the filetime log's edit form is: the phone's sheet, or the desktop's card. */
export const form = (page: Page): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: saveButton(page) }) : logById(page, "filetime");

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
export async function openFromList(page: Page, trip: EditTrip = editTrip): Promise<void> {
  await openEditTrip(page, trip);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
}

/** The to-do list is showing, with nothing open in front of it. */
export async function expectTodo(page: Page): Promise<void> {
  await expect(todoHeading(page)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
}

/** The trip's map and cards, with nothing open over them. */
export async function expectBareTrip(page: Page): Promise<void> {
  await expect(tripHeading(page)).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
}

export async function expectTripList(page: Page): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
}

export async function editTimeFromTodo(page: Page): Promise<void> {
  await openTodo(page);
  await timeMayBeWrong(page).getByRole("button", { name: "Edit time", exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(saveButton(form(page))).toBeVisible();
}
