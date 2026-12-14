import { expect, test } from "@playwright/test";
import { isMarkedShown, logById, mainPhoto, thumbnails, titleButton, viewer } from "./card-helpers";
import { checkbox, choose, mergeButton, openMergeTrip, startMerging } from "./merge-helpers";

// Merging logs on a desktop (spec/features/timeline.md, "Merging logs", "Choosing"): a click on a
// card ticks it "instead of ... making it current"; "A desktop card's photo controls (the main
// photo, previous and next, the thumbnails) work as usual, and the photo viewer opens". The trip
// and what the screens offer are in merge-helpers.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("clicking a card's title ticks it without making it current", async ({ page }) => {
  await openMergeTrip(page);
  await expect(logById(page, "y12")).not.toHaveAttribute("aria-current", "true");
  await startMerging(page);

  await titleButton(logById(page, "y12"), "Yu Garden").or(logById(page, "y12").getByText("Yu Garden", { exact: true })).first().click();
  await expect(checkbox(page, "y12")).toBeChecked();
  await expect(logById(page, "y12")).not.toHaveAttribute("aria-current", "true");
});

test("a card's thumbnails work as usual while choosing and tick nothing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y11");
  const card = logById(page, "y10");
  await thumbnails(card).nth(1).click();

  await expect.poll(() => isMarkedShown(thumbnails(card).nth(1))).toBe(true);
  await expect(mainPhoto(card)).toHaveAccessibleName(/^Photo 2 of 2/);
  await expect(checkbox(page, "y10")).not.toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
});

test("the photo viewer opens while choosing, and Escape closes it, not the choosing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y11");
  await mainPhoto(logById(page, "y10")).click();
  await expect(viewer(page, "Yu Garden")).toBeVisible();
  await expect(checkbox(page, "y10")).not.toBeChecked();

  await page.keyboard.press("Escape");
  await expect(viewer(page, "Yu Garden")).toHaveCount(0);
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(mergeButton(page)).toBeVisible();
});

// "A bar shows 'Merge N logs' and Cancel, ... on a desktop at the foot of the list".
test("the bar sits at the foot of the list, in view", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await expect(mergeButton(page)).toBeInViewport();
  const button = await mergeButton(page).boundingBox();
  const card = await logById(page, "note").boundingBox();
  if (!button || !card) throw new Error("not on screen");
  // In the list's column, below where its first card begins.
  expect(button.x).toBeLessThan(card.x + card.width);
  expect(button.x + button.width).toBeGreaterThan(card.x);
  expect(button.y).toBeGreaterThan(card.y);
});
