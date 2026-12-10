import { expect, test, type Page } from "@playwright/test";
import { kyotoAndTokyo } from "./add-place-helpers";
import { mapArea, openStoredTrip, pin } from "./map-helpers";
import { mapMenuItem, rightClickAt, type Point } from "./pick-helpers";

// spec/features/map.md, "Adding a place on the map": the map's menu "leans away from the map's
// edges": opened near a side, it shows on the side of the spot away from that edge, inside the map.

/** A bare point of the map's drawing whose distance from its left edge is `fx` of its width. */
async function bareAt(page: Page, fx: number): Promise<Point> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  for (let fy = 0.3; fy <= 0.8; fy += 0.05) {
    const at = { x: map.x + map.width * fx, y: map.y + map.height * fy };
    const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, at);
    if (bare) return at;
  }
  throw new Error(`no bare spot of the map at ${String(fx)} of its width`);
}

async function openMenuAt(page: Page, at: Point) {
  // The base map may still be loading when the trip shows, and the menu waits for it.
  await expect(async () => {
    await rightClickAt(page, at);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  const menu = await mapMenuItem(page).boundingBox();
  const map = await mapArea(page).boundingBox();
  if (!menu || !map) throw new Error("not rendered");
  return { menu, map };
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
  await openStoredTrip(page, kyotoAndTokyo);
  await expect(pin(page, "Temple")).toBeVisible();
});

test("opened near the map's right edge, the menu shows left of the spot, inside the map", async ({ page }) => {
  const at = await bareAt(page, 0.95);
  const { menu, map } = await openMenuAt(page, at);
  expect(menu.x + menu.width).toBeLessThanOrEqual(at.x);
  expect(menu.x).toBeGreaterThanOrEqual(map.x);
});

test("opened near the map's left edge, the menu shows right of the spot, inside the map", async ({ page }) => {
  const at = await bareAt(page, 0.05);
  const { menu, map } = await openMenuAt(page, at);
  expect(menu.x).toBeGreaterThanOrEqual(at.x);
  expect(menu.x + menu.width).toBeLessThanOrEqual(map.x + map.width);
});
