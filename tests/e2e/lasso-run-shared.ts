import { expect, type Page } from "@playwright/test";
import { barLine, expectTicked, loopOnDay, openLassoTrip, site, siteRun, startChoosing, type LassoGroup } from "./lasso-helpers";

// Steps shared by both-lasso-run.spec.ts and one-lasso-run.spec.ts.

/** Opens the trip, starts choosing and draws a loop around the Forbidden City on Day 2. */
export async function loopTheSite(page: Page, groups: LassoGroup[] = []): Promise<void> {
  await openLassoTrip(page, groups);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  await expect(barLine(page, "6 logs · +2 in between")).toBeVisible();
}
