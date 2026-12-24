import { expect, test } from "@playwright/test";
import { logById, mainPhoto } from "./card-helpers";
import { anyViewer, dayHeading, groupButton, groupDialog } from "./group-helpers";
import { expectNotChoosing, mergeButton, tripMenu } from "./merge-helpers";
import {
  drawAround, expectDrawing, expectTicked, hint, loopOnDay, openLassoTrip, places, scrollListTo, scrollTimelineBy, site, siteRun, startChoosing, startDrawing, tapCard, timelineRegion, tripHeading,
} from "./lasso-helpers";

// What only a desktop does while drawing around places (spec/features/timeline.md, "Drawing around
// places", "While drawing": "On a desktop, anything pressed outside the map (a card, its photo, a
// bar's button, the title bar's buttons) stops drawing first and then does what it does, so drawing
// is never under another layer; scrolling the list does not stop it"; "What the loop catches": on a
// desktop the day of the heading at the top of the list, "which scrolling the list while drawing
// changes"). The trip and what the screens offer are in lasso-helpers.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("a card pressed while drawing stops drawing, then ticks", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await startDrawing(page);
  await tapCard(page, "h1");
  await expectDrawing(page, false);
  await expect(hint(page)).toHaveCount(0);
  await expectTicked(page, ["h1"]);
  // Drawing's step of history went with it: one back ends choosing.
  await page.goBack();
  await expectNotChoosing(page);
});

test("a card's photo pressed while drawing stops drawing and opens the viewer, which back closes", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h1");
  await startDrawing(page);
  await mainPhoto(logById(page, "square")).click();
  await expectDrawing(page, false);
  await expect(anyViewer(page)).toBeVisible();
  await page.goBack();
  await expect(anyViewer(page)).toHaveCount(0);
  await expectDrawing(page, false);
  await expect(mergeButton(page)).toBeVisible();
  await expectTicked(page, ["h1"]);
  await page.goBack();
  await expectNotChoosing(page);
});

test("Group pressed while drawing stops drawing and opens its dialog, which back closes", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  await startDrawing(page);
  await groupButton(page).click();
  await expectDrawing(page, false);
  const dialog = groupDialog(page, 6);
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expectDrawing(page, false);
  await expect(mergeButton(page)).toBeVisible();
  await expectTicked(page, siteRun);
});

test("scrolling the list while drawing does not stop it, and the loop takes the day then at the top", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  // Day 1's heading is at the top of the list as the trip opens.
  await startDrawing(page);
  await scrollTimelineBy(page, 60);
  await expectDrawing(page, true);
  await scrollListTo(page, "h2");
  await expect(dayHeading(page, 2)).toBeInViewport();
  await expect(logById(page, "h1"), "Day 1 has scrolled up out of the list").not.toBeInViewport({ ratio: 0.25 });
  await expectDrawing(page, true);
  await expect(timelineRegion(page)).toBeVisible();
  await drawAround(page, [places.hotel, ...site]);
  await expectTicked(page, ["h2", ...siteRun]);
});

test("the trip menu pressed while drawing stops drawing and opens", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await startDrawing(page);
  await tripMenu(page).click();
  await expectDrawing(page, false);
  await expect(tripMenu(page)).toHaveAttribute("aria-expanded", "true");
});

test("the trip's back button pressed while drawing leaves the trip in one press", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await startDrawing(page);
  await page.getByRole("button", { name: "Back to trips" }).click();
  await expect(tripHeading(page)).toHaveCount(0);
  await expect(mergeButton(page)).toHaveCount(0);
});

// "Add" waits while logs are chosen, but a press on it is still a press outside the map.
test("Add pressed while drawing stops drawing", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await startDrawing(page);
  const add = await page.getByRole("button", { name: "Add to this trip" }).boundingBox();
  if (!add) throw new Error("no Add button");
  await page.mouse.click(add.x + add.width / 2, add.y + add.height / 2);
  await expectDrawing(page, false);
  await expect(mergeButton(page)).toBeVisible();
});
