import { expect, test, type Page } from "@playwright/test";
import { chooser, descriptionField, editTrip, noPlace, openTodo, pickBar, pickPoint, todoHeading, type EditTrip } from "./edit-helpers";
import { form, openFromList, expectTodo, expectBareTrip, expectTripList, editTimeFromTodo } from "./todo-back-shared";
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));

test("the list's own back arrow leaves no step behind", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await page.getByRole("button", { name: "Back to the trip" }).click();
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
