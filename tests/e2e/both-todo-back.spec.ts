import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import {
  chooser, descriptionField, editTrip, noPlace, onPhone, openEditTrip, openTodo, pickBar, pickPoint, timeMayBeWrong, todoButton, todoHeading, type EditTrip,
} from "./edit-helpers";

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
const saveButton = (where: Page | Locator) => where.getByRole("button", { name: "Save", exact: true });
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Where the filetime log's edit form is: the phone's sheet, or the desktop's card. */
const form = (page: Page): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: saveButton(page) }) : logById(page, "filetime");

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
async function openFromList(page: Page, trip: EditTrip = editTrip): Promise<void> {
  await openEditTrip(page, trip);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
}

/** The to-do list is showing, with nothing open in front of it. */
async function expectTodo(page: Page): Promise<void> {
  await expect(todoHeading(page)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
}

/** The trip's map and cards, with nothing open over them. */
async function expectBareTrip(page: Page): Promise<void> {
  await expect(tripHeading(page)).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
}

async function expectTripList(page: Page): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
}

async function editTimeFromTodo(page: Page): Promise<void> {
  await openTodo(page);
  await timeMayBeWrong(page).getByRole("button", { name: "Edit time", exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(saveButton(form(page))).toBeVisible();
}

test("back on the to-do list shows the map, and the next back leaves the trip", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await shot(page, "todo-open.png");

  await page.goBack();
  await expectBareTrip(page);
  await shot(page, "todo-back-map.png");

  await page.goBack();
  await expectTripList(page);
});

test("the list's own back arrow leaves no step behind", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);

  await page.goBack();
  await expectTripList(page);
});

test("back from the form 'Edit time' opens returns to the list in one press", async ({ page }) => {
  await openFromList(page);
  await editTimeFromTodo(page);

  await page.goBack();
  await expectTodo(page);
  await shot(page, "todo-back-from-form.png");

  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

test("back on a changed form opened from the list asks first; Keep editing stays, Discard returns to the list", async ({ page }) => {
  await openFromList(page);
  await editTimeFromTodo(page);
  await descriptionField(form(page)).fill("Dinner");

  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(descriptionField(form(page))).toHaveValue("Dinner");
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await discardDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expectTodo(page);

  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

for (const way of ["Save", "Cancel"] as const) {
  test(`${way} on a form opened from the list shows the trip, and leaves no step for the list`, async ({ page }) => {
    await openFromList(page);
    await editTimeFromTodo(page);
    if (way === "Save") await descriptionField(form(page)).fill("Dinner");

    await form(page).getByRole("button", { name: way, exact: true }).click();
    await expect(saveButton(page)).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);

    // A phone's sheet may stay open after the form: back closes it first, as anywhere.
    if (onPhone() && (await page.locator(".sheet").count()) > 0) await page.goBack();
    await expectBareTrip(page);
    await page.goBack();
    await expectTripList(page);
  });
}

test("the trip's own back button leaves in one press with the list behind a form", async ({ page }) => {
  await openFromList(page);
  await editTimeFromTodo(page);

  await page.getByRole("button", { name: "Back to trips" }).click();
  await expectTripList(page);
});

test("back from choosing logs to merge, started from a form the list opened, returns to the list", async ({ page }) => {
  await openFromList(page);
  await editTimeFromTodo(page);
  await form(page).getByRole("button", { name: /^Merge with(…|\.\.\.)$/ }).click();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await expectTodo(page);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("back closes the list's 'Choose a place', then stops a point being picked, each back to the list", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();

  await page.goBack();
  await expect(chooser(page)).toHaveCount(0);
  await expectTodo(page);

  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();

  await page.goBack();
  await expect(pickBar(page)).toHaveCount(0);
  await expectTodo(page);

  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

// The Garden without a name: lunch and filetime are on "Name places", which offers the assistant.
const unnamedGarden: EditTrip = {
  ...editTrip,
  places: editTrip.places.map((p) => (p.id === "garden" ? { id: p.id, lat: p.lat, lng: p.lng, source: p.source } : p)),
};
const assistant = (page: Page) => page.getByRole("dialog", { name: "Name places with an assistant", exact: true });

test("back from the assistant's sheet the list opened returns to the list; its Close shows the trip", async ({ page }) => {
  await openFromList(page, unnamedGarden);
  await openTodo(page);
  await page.getByRole("button", { name: "Name places with an assistant", exact: true }).click();
  await expect(assistant(page)).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await expect(assistant(page)).toHaveCount(0);
  await expectTodo(page);

  await page.getByRole("button", { name: "Name places with an assistant", exact: true }).click();
  await assistant(page).getByRole("button", { name: "Close", exact: true }).click();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

test("back closes a camera clock's dialog and keeps the trip", async ({ page }) => {
  await openFromList(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText(/^Camera clocks(…|\.\.\.)$/).click();
  const clocks = page.getByRole("dialog", { name: "Camera clocks", exact: true });
  await expect(clocks).toBeVisible();

  await page.goBack();
  await expect(clocks).toHaveCount(0);
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});
