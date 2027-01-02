import { expect, test, type Page } from "@playwright/test";
import { packageVersion, shownVersion } from "../version-line";
import { inChinese } from "./language-helpers";
import { beijingTrip, openMergeTrip } from "./merge-helpers";
import { listMenuButton, openSettings, settingsItem, type Ui } from "./settings-helpers";
import { four, rows, seed } from "./trip-list-shared";

// spec/platform.md, "Versions": the app's version has one source, package.json, and is shown with
// the build's commit, as "TravelKept 0.1.0 · a1b2c3d", at the foot of the Settings sheet, the same
// in every language, and only there (the user's decision, January 2027): the ⋯ menus hold no
// version line.

const versionLine = (page: Page) => page.getByText(`TravelKept ${shownVersion}`, { exact: true });
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

test("the version is what package.json says, with the build's commit when it is known", () => {
  expect(packageVersion).toMatch(/^\d+\.\d+\.\d+$/);
  expect(shownVersion).toMatch(/^\d+\.\d+\.\d+( · [0-9a-f]{7})?$/);
});

for (const ui of ["en", "zh"] as Ui[]) {
  const suffix = ui === "zh" ? "-zh" : "";
  const address = (path: string) => (ui === "zh" ? inChinese(path) : path);

  test(`from the list, the Settings sheet shows the version at its foot, and the menu does not (${ui})`, async ({ page }) => {
    await seed(page, four);
    await page.goto(address("/"));
    await expect(rows(page)).toHaveCount(4);
    await listMenuButton(page, ui).click();
    await expect(settingsItem(page, ui)).toBeVisible();
    await expect(page.locator(".app-menu").getByText(/TravelKept/)).toHaveCount(0);
    await settingsItem(page, ui).click();

    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
    await shot(page, `settings-version-list${suffix}.png`);
  });

  test(`from a trip, the Settings sheet shows the same version line (${ui})`, async ({ page }) => {
    await openMergeTrip(page, beijingTrip);
    if (ui === "zh") {
      await page.goto(inChinese(`/?trip=${beijingTrip.trip.id}`));
      await expect(page.getByRole("heading", { name: beijingTrip.trip.name })).toBeVisible();
    }
    const sheet = await openSettings(page, "trip", ui);

    await expect(sheet.getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
    await shot(page, `settings-version-trip${suffix}.png`);
  });
}

test("before any trip, the first screen's menu has no version line, and its Settings sheet does", async ({ page }) => {
  await page.goto("/");
  await listMenuButton(page).click();
  await expect(settingsItem(page)).toBeVisible();
  await expect(versionLine(page)).toHaveCount(0);
  await settingsItem(page).click();
  await expect(page.getByRole("dialog").getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
});

test("the demo's Settings sheet shows the version line too", async ({ page }) => {
  await page.goto("/?demo");
  const sheet = await openSettings(page, "trip");
  await expect(sheet.getByText(`TravelKept ${shownVersion}`, { exact: true })).toBeVisible();
});
