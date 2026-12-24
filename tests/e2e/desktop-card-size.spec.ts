import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { beijingTrip, menuItem, openMergeTrip, shot, tripMenu } from "./merge-helpers";

// spec/features/timeline.md, "Layout", "On a phone", "Card size": "It is offered only while the
// timeline is a row ...; a desktop's list of cards has no size to choose."
test.use({ timezoneId: "Asia/Shanghai" });

const sizeItems = (page: Page) => page.getByRole("group", { name: "Card size" }).or(page.getByRole("button", { name: /^(Small|Medium|Large)$/ }));

test("a desktop's trip menu offers no card size", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await tripMenu(page).click();
  await expect(menuItem(page, "Rename trip")).toBeVisible();
  await expect(sizeItems(page)).toHaveCount(0);
  await shot(page, "desktop-trip-menu.png");
});

test("the demo's menu on a desktop offers no card size either", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await tripMenu(page).click();
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  await expect(sizeItems(page)).toHaveCount(0);
});

// "Desktop is unchanged": a card in the list still fills the list's width, whatever a phone chose.
test("a desktop's cards fill the list as before", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  const list = await page.getByRole("region", { name: "Logs by day" }).boundingBox();
  const card = await logById(page, "palace").boundingBox();
  if (!list || !card) throw new Error("not on screen");
  expect(card.width, "the card spans most of the list").toBeGreaterThan(list.width * 0.8);
});
