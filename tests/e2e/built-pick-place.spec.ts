import { expect, test, type Page } from "@playwright/test";
import { openAddPlace, placeField } from "./add-place-helpers";
import { bareMapPoint, kyotoDay, mapArea, openStoredTrip, pin } from "./map-helpers";
import { serverError, stubNetwork } from "./openfreemap-helpers";
import { mapMenuItem, pickButton, rightClickAt } from "./pick-helpers";

// spec/features/map.md, "Adding a place on the map": "Picking needs the drawn base map ... it is not
// offered ... when the base map's style did not load and the plain background stands in for it."
// Only the built app draws OpenFreeMap's style, which can fail; the development server's e2e mode
// draws the plain style, made on the device, which cannot. OpenFreeMap is answered from fixtures.
//
// NOTE: picking can only start once the base map has drawn, and after that a failure is of the
// map's data, which leaves the base map in place; so "if that happens while picking" cannot arise
// in this app, and is covered only by loadBaseMap's report (src/ui/map-drawing.test.ts).

async function openKyoto(page: Page) {
  await openStoredTrip(page, kyotoDay, "./");
  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  await expect(pin(page, "Temple")).toBeVisible();
}

test("offers the map's menu and Pick on the map once OpenFreeMap's map has drawn", async ({ page, context }) => {
  await stubNetwork(context);
  await openKyoto(page);

  await expect(async () => {
    await rightClickAt(page, await bareMapPoint(page));
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await openAddPlace(page);
  await expect(pickButton(page)).toBeVisible();
});

test("offers neither the map's menu nor Pick on the map when the map's style fails to load", async ({ page, context }) => {
  await stubNetwork(context, serverError);
  await openKyoto(page);
  await expect(page.getByRole("alert")).toContainText(/map/i);

  await rightClickAt(page, await bareMapPoint(page));
  await page.waitForTimeout(1000);
  await expect(mapMenuItem(page)).toHaveCount(0);

  await openAddPlace(page);
  await expect(placeField(page)).toBeVisible();
  await expect(pickButton(page)).toHaveCount(0);
});
