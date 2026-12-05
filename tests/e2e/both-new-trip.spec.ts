import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTrip, savedTrip, storedTripIds } from "./import-helpers";

// spec/features/trips.md, "Creating a trip" and "Several trips".
test.use({ timezoneId: "Asia/Taipei" });

/** Sets the home zone field, whether it is typed into or chosen from a list. */
async function setZone(field: Locator, zone: string) {
  if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption(zone);
  else await field.fill(zone);
}

const form = (page: Page) => ({
  name: page.getByLabel("Name", { exact: true }),
  zone: page.getByLabel("Home zone"),
  create: page.getByRole("button", { name: "Create trip" }),
});

test("opens on the new-trip form when the device has no trip, not the demo trip", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(form(page).name).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("new-trip.png"), animations: "disabled" });
});

test("prefills the home zone with the device's zone", async ({ page }) => {
  await page.goto("/");

  await expect(form(page).zone).toHaveValue("Asia/Taipei");
});

test("creates a named trip and saves it at once, empty", async ({ page }) => {
  await createTrip(page, "Taipei day");

  await expect(page.locator("[data-log-id]")).toHaveCount(0);
  const saved = await savedTrip(page);
  expect(saved.tripJson.trip).toMatchObject({ name: "Taipei day", homeZone: "Asia/Taipei" });
  expect([saved.tripJson.places, saved.tripJson.logs, saved.tripJson.photos]).toEqual([[], [], []]);
  // The app makes the identifier; it is safe as a folder name and names the trip's folder.
  expect(saved.tripJson.trip.id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
  expect(saved.tripIds).toEqual([saved.tripJson.trip.id]);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("empty-trip.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Add to this trip" }).click();
  await expect(page.getByText("Import photos", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("add-menu.png"), animations: "disabled" });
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

test("asks for a name instead of creating a trip without one", async ({ page }) => {
  await page.goto("/");
  await form(page).create.click();

  await expect(page.getByText("Give the trip a name")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await storedTripIds(page)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("new-trip-no-name.png"), animations: "disabled" });
});

// spec/features/trips.md, "Several trips": with a trip, the app opens to the list, which offers a new one.
test("opens to the trip list once a trip exists, offering a new trip there", async ({ page }) => {
  await createTrip(page, "Taipei day");
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create trip" })).toHaveCount(0);
});
