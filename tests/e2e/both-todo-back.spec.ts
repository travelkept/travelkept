import { expect, test, type Page } from "@playwright/test";
import { descriptionField, onPhone, openTodo, todoHeading } from "./edit-helpers";
import { saveButton, form, openFromList, expectTodo, expectBareTrip, expectTripList, editTimeFromTodo } from "./todo-back-shared";
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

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
