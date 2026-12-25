import { expect, type Page } from "@playwright/test";
import { kyotoAndTokyo, type Stored } from "./add-place-helpers";
import { dropFiles } from "./drop-helpers";
import { mapArea, openStoredTrip } from "./map-helpers";

// Steps shared by both-drop-photos.spec.ts and one-drop-photos.spec.ts.

const duringTrip = new Date("2026-10-22T05:30:00Z");

export async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
}

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const cards = (page: Page) => page.locator("[data-log-id]");

/** Drops the named fixtures on the map, checking the app took the drop, so the browser does not open them. */
export async function dropOnMap(page: Page, files: string[]): Promise<void> {
  expect(await dropFiles(page, mapArea(page), files), "the app takes the drop").toEqual({ over: true, drop: true });
}
