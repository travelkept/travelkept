import { expect, test } from "@playwright/test";
import { addControl, createTrip, emptyImport, savedTrip, storedTripIds } from "./import-helpers";
import { form } from "./new-trip-shared";

// spec/features/trips.md, "Creating a trip" and "Several trips".
test.use({ timezoneId: "Asia/Taipei" });

test("opens on the new-trip form when the device has no trip, not the demo trip", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(form(page).name).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("new-trip.png"), animations: "disabled" });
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
  // spec/features/timeline.md, "Adding to a trip": an empty trip starts from its panel, not an add menu.
  await expect(emptyImport(page)).toBeVisible();
  await expect(addControl(page)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("empty-trip.png"), animations: "disabled" });
});

test("asks for a name instead of creating a trip without one", async ({ page }) => {
  await page.goto("/");
  await form(page).create.click();

  await expect(page.getByText("Give the trip a name")).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await storedTripIds(page)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("new-trip-no-name.png"), animations: "disabled" });
});
