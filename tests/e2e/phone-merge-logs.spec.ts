import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { addControl } from "./import-helpers";
import { cards, checkbox, mergeButton, selectLogsItem, openMergeTrip, tripMenu } from "./merge-helpers";

// Merging logs on a phone (spec/features/timeline.md, "Merging logs"; "Adding to a trip" for the
// "+"): "Starting closes a phone's open sheet, so the row of cards is in view"; a tap on a card
// ticks it "instead of opening it"; the bar is "just above the cards". The trip and what the
// screens offer are in merge-helpers.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const sheet = (page: import("@playwright/test").Page) => page.locator(".sheet");

test("starting from the menu closes an open sheet, showing the row of cards", async ({ page }) => {
  await openMergeTrip(page);
  await logById(page, "y10").click();
  await expect(page.getByRole("dialog", { name: "Yu Garden", exact: true })).toBeVisible();

  await tripMenu(page).click();
  await selectLogsItem(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeInViewport();
  await expect(mergeButton(page)).toBeVisible();
});

test("a tap on a card ticks it, opens no sheet, and the '+' is hidden", async ({ page }) => {
  await openMergeTrip(page);
  await expect(addControl(page)).toBeVisible();
  await tripMenu(page).click();
  await selectLogsItem(page).click();

  await logById(page, "y10").click();
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(sheet(page)).toHaveCount(0);
  await expect(addControl(page)).toBeHidden();
});

// "on a phone just above the cards".
test("the bar sits just above the row of cards", async ({ page }) => {
  await openMergeTrip(page);
  await tripMenu(page).click();
  await selectLogsItem(page).click();
  const button = await mergeButton(page).boundingBox();
  const card = await cards(page).first().boundingBox();
  if (!button || !card) throw new Error("not on screen");
  expect(button.y + button.height).toBeLessThanOrEqual(card.y + 1);
  expect(card.y - (button.y + button.height)).toBeLessThan(120);
});
