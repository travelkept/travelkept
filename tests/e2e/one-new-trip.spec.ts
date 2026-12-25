import { expect, test, type Locator } from "@playwright/test";
import { createTrip, savedTrip } from "./import-helpers";
import { form } from "./new-trip-shared";

// spec/features/trips.md, "Creating a trip" and "Several trips".
test.use({ timezoneId: "Asia/Taipei" });

/** Sets the home zone field, whether it is typed into or chosen from a list. */
async function setZone(field: Locator, zone: string) {
  if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption(zone);
  else await field.fill(zone);
}

test("prefills the home zone with the device's zone", async ({ page }) => {
  await page.goto("/");

  await expect(form(page).zone).toHaveValue("Asia/Taipei");
});

test("keeps a home zone the user changed", async ({ page }) => {
  await page.goto("/");
  const { name, zone, create } = form(page);
  await name.fill("Paris weekend");
  await setZone(zone, "Europe/Paris");
  await create.click();

  await expect(page.getByRole("heading", { name: "Paris weekend" })).toBeVisible();
  expect((await savedTrip(page)).tripJson.trip.homeZone).toBe("Europe/Paris");
});

// spec/features/trips.md, "Several trips": with a trip, the app opens to the list, which offers a new one.
test("opens to the trip list once a trip exists, offering a new trip there", async ({ page }) => {
  await createTrip(page, "Taipei day");
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create trip" })).toHaveCount(0);
});
