import { expect, test, type Page } from "@playwright/test";
import { kyotoAndTokyo, openAddPlace, panel, placeField, preview } from "./add-place-helpers";
import { bareMapPoint, mapArea, openStoredTrip, pin } from "./map-helpers";
import { nameInput, startPicking, tapAt } from "./pick-helpers";

// spec/features/map.md, "Adding a place on the map": "Pick on the map ... The panel steps aside
// (on a phone, it shrinks to one line, 'Tap the map where it is', with Cancel), and the next tap
// on the map picks the point." The preview then shows clear of the sheet, as for any point
// ("Map and timeline together"). The desktop's panel has no sheet to shrink.

/** Whether the preview marker is in the map and the window, clear of the panel. */
async function previewClear(page: Page): Promise<boolean> {
  const [p, map, sheet] = [await preview(page).boundingBox(), await mapArea(page).boundingBox(), await panel(page).boundingBox()];
  const viewport = page.viewportSize();
  if (!p || !map || !viewport) return false;
  const inside = p.x >= Math.max(map.x, 0) && p.y >= Math.max(map.y, 0)
    && p.x + p.width <= Math.min(map.x + map.width, viewport.width) && p.y + p.height <= Math.min(map.y + map.height, viewport.height);
  const covered = !!sheet && p.x < sheet.x + sheet.width && sheet.x < p.x + p.width && p.y < sheet.y + sheet.height && sheet.y < p.y + p.height;
  return inside && !covered;
}

test("while picking, the sheet shrinks to one line with Cancel, and the picked point shows clear of it", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
  await openStoredTrip(page, kyotoAndTokyo);
  await expect(pin(page, "Temple")).toBeVisible();
  await openAddPlace(page);
  await placeField(page).fill("Ozuru udon");

  await startPicking(page);

  const sheet = await panel(page).boundingBox();
  expect(sheet?.height, "one line").toBeLessThan(90);
  await expect(placeField(page)).toBeHidden();
  await expect(panel(page).getByRole("button", { name: "Cancel" })).toBeVisible();

  await tapAt(page, await bareMapPoint(page));

  await expect(nameInput(page)).toHaveValue("Ozuru udon");
  await expect.poll(() => previewClear(page), { message: "the preview is clear of the sheet", timeout: 10_000 }).toBe(true);
});
