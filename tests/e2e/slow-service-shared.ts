import { expect, type Page } from "@playwright/test";
import { kyotoAndTokyo } from "./add-place-helpers";
import { openStoredTrip, pin } from "./map-helpers";

// Steps shared by both-slow-service.spec.ts and one-slow-service.spec.ts.

// spec/features/map.md, "Map provider": "A service that does not answer is given up on after about
// 8 seconds, and that counts as a failure, shown as each failure is: a search that fails is an
// error with its details, a lookup of what is there says so quietly. While a search or a lookup is
// under way, the panel says so ("Searching…", "Looking up what is here…"), so a slow service never
// looks like an answer of nothing."
//
// The fakes answer as late as told; the development server's e2e mode gives up on them after
// 3 seconds rather than 8 (src/main.tsx), so these tests need not wait as long.

/** Longer than the fakes are waited for: a service that does not answer. */
export const never = 60_000;

export async function openTrip(page: Page) {
  await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
  await openStoredTrip(page, kyotoAndTokyo);
  await expect(pin(page, "Temple")).toBeVisible();
}
