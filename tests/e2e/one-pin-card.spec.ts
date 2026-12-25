import { expect, test } from "@playwright/test";
import { openAddPlace } from "./add-place-helpers";
import { editTrip, openEditTrip, openTodo, renameStep, todoHeading } from "./edit-helpers";
import { fixturePaths, importFiles } from "./import-helpers";
import { kyotoDay, mapArea, openStoredTrip, pin, pinCard, marketSixTimes } from "./map-helpers";
import { renameOnCard, tripHeading, openFromList, expectList, openCard, kyotoThenTokyo } from "./pin-card-shared";

// "a preview while adding a place" moves the map too, but no card can be open then: opening Add a
// place closes it, and pins take no tap while a place is being added. So only its opening is tested.
test("closes when Add a place opens", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openCard(page, "Temple");
  await openAddPlace(page);
  await expect(pinCard(page, "Temple")).toHaveCount(0);
});

test("closes when the map moves to an import's frame", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openCard(page, "Temple");
  // The fixture is in Taipei, far from every place of the trip.
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect(pin(page, "25.033, 121.500")).toBeVisible();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
});

// ---- The back button (map.md, "Map and timeline together"; timeline.md, "Layout")

test("back closes the card and the trip stays; the next back leaves the trip", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openFromList(page, kyotoDay.trip.name);
  await openCard(page, "Temple");

  await page.goBack();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await expect(tripHeading(page, kyotoDay.trip.name)).toBeVisible();

  await page.goBack();
  await expectList(page);
});

test("back after choosing a visit closes the card, then leaves the trip", async ({ page }) => {
  await openStoredTrip(page, marketSixTimes);
  await openFromList(page, marketSixTimes.trip.name);
  await openCard(page, "Night Market, 6 visits", "Night Market");
  await mapArea(page).getByRole("list", { name: "Night Market", exact: true }).getByRole("button").nth(2).click();

  await page.goBack();
  await expect(pinCard(page, "Night Market")).toHaveCount(0);
  await expect(tripHeading(page, marketSixTimes.trip.name)).toBeVisible();
  await page.goBack();
  await expectList(page);
});

// "anything else that opens over the trip ... closes it as it opens".
test.describe("closes as another layer opens, and back then closes that layer", () => {
  test.beforeEach(async ({ page }) => {
    await openEditTrip(page);
    await openFromList(page, editTrip.trip.name);
    await openCard(page, "Temple, 2 visits", "Temple");
  });

  test("the to-do list", async ({ page }) => {
    await openTodo(page);
    await expect(pinCard(page, "Temple")).toHaveCount(0);

    await page.goBack();
    await expect(todoHeading(page)).toHaveCount(0);
    await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
    await page.goBack();
    await expectList(page);
  });
});

// "Choosing "Rename" on the card closes it as the rename dialog opens, so back never closes a card
// hidden under that dialog."
test("Rename on the card closes the card as its dialog opens, leaving no step behind", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openFromList(page, kyotoDay.trip.name);
  await openCard(page, "Temple");

  await renameOnCard(page).click();
  await expect(renameStep(page)).toBeVisible();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await renameStep(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(renameStep(page)).toHaveCount(0);
  await expect(pinCard(page, "Temple")).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});
