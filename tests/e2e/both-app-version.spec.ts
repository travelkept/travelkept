import { expect, test, type Page } from "@playwright/test";
import { inChinese } from "./language-helpers";
import { four, rows, seed } from "./trip-list-shared";
import { packageVersion, shownVersion } from "../version-line";

// spec/platform.md, "Versions": the app's version has one source, package.json, and the trip
// list's menu shows it at its foot with the build's commit, as "TravelKept 0.1.0 · a1b2c3d", the
// same in every language. The first screen, before any trip, has the same menu.

async function openMenu(page: Page, address: string, button: string): Promise<void> {
  await page.goto(address);
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page.getByRole("button", { name: button, exact: true })).toHaveAttribute("aria-expanded", "true");
}

test("the trip list's menu shows the app's version at its foot", async ({ page }) => {
  await seed(page, four);
  await openMenu(page, "/", "Menu");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator(".app-menu").getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("list-menu-version.png"), animations: "disabled" });
});

test("in Chinese the trip list's menu shows the same version line", async ({ page }) => {
  await seed(page, four);
  await openMenu(page, inChinese("/"), "選單");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator(".app-menu").getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("list-menu-version-zh.png"), animations: "disabled" });
});

test("before any trip, the first screen's menu shows the version too", async ({ page }) => {
  expect(packageVersion).toMatch(/^\d+\.\d+\.\d+$/);
  expect(shownVersion).toMatch(/^\d+\.\d+\.\d+( · [0-9a-f]{7})?$/);
  await openMenu(page, "/", "Menu");
  const foot = page.locator(".app-menu").getByText(`TravelKept ${shownVersion}`, { exact: true });
  await expect(foot).toBeVisible();
  // Plain text under the items, not a choice.
  await expect(page.locator(".app-menu").getByRole("button", { name: `TravelKept ${shownVersion}` })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("app-menu-version.png"), animations: "disabled" });
});

test("before any trip, in Chinese, the menu shows the same version line", async ({ page }) => {
  await openMenu(page, inChinese("/"), "選單");
  await expect(page.locator(".app-menu").getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("app-menu-version-zh.png"), animations: "disabled" });
});
