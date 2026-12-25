import { expect, type Page } from "@playwright/test";
import { kyotoAndTokyo, type Stored } from "./add-place-helpers";
import { savedTrip } from "./import-helpers";
import { centre, mapArea, openStoredTrip, pin } from "./map-helpers";

// Steps shared by both-pick-place.spec.ts and one-pick-place.spec.ts.

export const duringTrip = new Date("2026-10-22T05:30:00Z");

export async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await expect(pin(page, "Temple")).toBeVisible();
}

/** The saved trip's places and logs, read straight from the browser's file storage. */
export const saved = async (page: Page) => (await savedTrip(page)).tripJson;

/** The place added since the trip was opened, read from storage. */
export async function addedPlace(page: Page, stored: Stored = kyotoAndTokyo) {
  await expect.poll(async () => (await saved(page)).places.length, { message: "the place is saved" }).toBe(stored.places.length + 1);
  return (await saved(page)).places.find((p) => !stored.places.some((s) => s.id === p.id));
}

/** Checks that the pin is what a tap at its centre reaches, with no other pin over it. */
export async function expectUncovered(page: Page, name: string): Promise<void> {
  const at = await centre(pin(page, name));
  expect(await pin(page, name).evaluate((el, p) => {
    const top = document.elementFromPoint(p.x, p.y);
    return top !== null && (top === el || el.contains(top));
  }, at), `${name}'s pin is not covered`).toBe(true);
}

// map.md's example, the line in full as a search suggestion's.
export const nearUdon = "Near 嵐山烏冬, 宇多野嵐山山田線, 京都市, 日本";
