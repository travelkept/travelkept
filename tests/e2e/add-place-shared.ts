import { type Page } from "@playwright/test";
import { kyotoAndTokyo, panel, type Stored } from "./add-place-helpers";
import { savedTrip } from "./import-helpers";
import { openStoredTrip } from "./map-helpers";

// Steps shared by both-add-place.spec.ts and one-add-place.spec.ts.

const duringTrip = new Date("2026-10-22T05:30:00Z");

export async function openTrip(page: Page, stored: Stored = kyotoAndTokyo, now: Date = duringTrip): Promise<void> {
  await page.clock.setFixedTime(now);
  await openStoredTrip(page, stored);
}

export const cardOf = (page: Page, name: string) => page.locator("[data-log-id]").filter({ hasText: name });

/** The saved trip's places and logs, read straight from the browser's file storage. */
export const saved = async (page: Page) => (await savedTrip(page)).tripJson;

/** What the panel warns of: something pasted that cannot be read, set apart from its ordinary notes. */
export const warning = (page: Page) => panel(page).getByRole("alert");
