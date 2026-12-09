import { expect, test, type Locator, type Page } from "@playwright/test";
import { kyotoAndTokyo } from "./add-place-helpers";
import { mapArea, openStoredTrip, pin } from "./map-helpers";
import { mapMenuItem, rightClickAt, type Point } from "./pick-helpers";

// spec/features/map.md, "Adding a place on the map": the map's menu "is one of the app's menus ...
// it leans away from the map's edges". On a phone the title card and the trip's buttons cover the
// top of the map, so a menu opened near the top shows below them, where it can be read and tapped.

/** A bare point of the map's drawing near its top, under the band the title and buttons cover. */
async function bareNearTop(page: Page): Promise<Point> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  for (let y = map.y + 40; y < map.y + 170; y += 10) {
    for (let fx = 0.1; fx <= 0.9; fx += 0.1) {
      const at = { x: map.x + map.width * fx, y };
      const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, at);
      if (bare) return at;
    }
  }
  throw new Error("no bare spot of the map near its top");
}

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error("not rendered");
  return b;
}

test("a right-click near the top of the map shows the menu below the title and the trip's buttons", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
  await openStoredTrip(page, kyotoAndTokyo);
  await expect(pin(page, "Temple")).toBeVisible();
  const at = await bareNearTop(page);

  // The base map may still be loading when the trip shows, and the menu waits for it.
  await expect(async () => {
    await rightClickAt(page, at);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });

  const menu = await box(mapMenuItem(page));
  const map = await box(mapArea(page));
  const topInset = await mapArea(page).evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--fit-top")));
  expect(menu.y, "the menu's top is below the band covering the map").toBeGreaterThanOrEqual(map.y + topInset - 1);
  expect(overlaps(menu, await box(page.locator("header")))).toBe(false);
  expect(overlaps(menu, await box(page.locator(".trip-tools")))).toBe(false);
  await mapMenuItem(page).click();
  await expect(page.getByRole("dialog", { name: "Add a place" })).toBeVisible();
});
