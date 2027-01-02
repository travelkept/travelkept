import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { beijingTrip, openMergeTrip, shot } from "./merge-helpers";
import { closeSettings, languageGroup, openSettings, settingsSheet, sizeItem } from "./settings-helpers";
import { four, rows, seed } from "./trip-list-shared";

// spec/features/timeline.md, "Layout", "On a phone", "Card size": "It is offered only at phone size,
// where the timeline is a row, from a trip or the list ...; a desktop's list of cards has no size to
// choose." The Settings sheet (spec/features/trips.md, "Settings") holds "Card size" at phone size only.
test.use({ timezoneId: "Asia/Shanghai" });

const sizeItems = (page: Page) => settingsSheet(page).getByRole("group", { name: "Card size" }).or(settingsSheet(page).getByRole("button", { name: /^(Small|Medium|Large)$/ }));

test("a desktop's Settings from a trip offer no card size", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await openSettings(page, "trip");
  await expect(languageGroup(page)).toBeVisible();
  await expect(sizeItems(page)).toHaveCount(0);
  await shot(page, "desktop-settings-no-size.png");
});

test("a desktop's Settings from the list offer no card size", async ({ page }) => {
  await seed(page, four);
  await page.goto("/");
  await expect(rows(page)).toHaveCount(4);
  await openSettings(page, "list");
  await expect(languageGroup(page)).toBeVisible();
  await expect(sizeItems(page)).toHaveCount(0);
});

test("the demo's Settings on a desktop offer no card size either", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openSettings(page, "trip");
  await expect(languageGroup(page)).toBeVisible();
  await expect(sizeItems(page)).toHaveCount(0);
});

// "Desktop is unchanged": a card in the list still fills the list's width, whatever a phone chose.
test("a desktop's cards fill the list as before", async ({ page }) => {
  // Small is chosen at a phone's width first, so there is a choice kept that could leak.
  const desktop = page.viewportSize() ?? { width: 1280, height: 800 };
  await page.setViewportSize({ width: 390, height: 844 });
  await openMergeTrip(page, beijingTrip);
  await openSettings(page, "trip");
  await sizeItem(page, "Small").click();
  await expect.poll(async () => (await logById(page, "palace").boundingBox())?.width).toBeLessThan(120);
  await closeSettings(page);

  await page.setViewportSize(desktop);
  const expectFullWidth = async () => {
    await expect.poll(async () => {
      const list = await page.getByRole("region", { name: "Logs by day" }).boundingBox();
      const card = await logById(page, "palace").boundingBox();
      return list && card ? card.width / list.width : 0;
    }, { message: "the card spans most of the list" }).toBeGreaterThan(0.8);
  };
  await expectFullWidth();
  await page.reload();
  await expectFullWidth();
});
