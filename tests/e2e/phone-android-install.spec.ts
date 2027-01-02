import { expect, test, type Page } from "@playwright/test";
import { createTrip } from "./import-helpers";
import { appUserAgent, runInApp } from "./android-helpers";

// spec/platform.md, "Installing": inside the Android app there is nothing to install, so no
// "Install app" button, steps or menu item shows: not in the ⋯ menu of the new-trip form or the
// list, where the item would be (spec/features/trips.md, "What the ⋯ menus hold"), nor in the trip
// menu. A WebView never offers an install prompt; this pins that the app adds none. The app exists
// on Android phones only, so this runs at phone size.
test.use({ timezoneId: "Asia/Taipei", userAgent: appUserAgent });

const installButton = (page: Page) => page.getByRole("button", { name: "Install app" });
const installText = (page: Page) => page.getByText(/Install app|Get the Android app|Add to Home Screen|Add to Dock/);
const menu = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });
const settingsItem = (page: Page) => page.getByRole("button", { name: "Settings…", exact: true });

test("shows no way to install on the new-trip form, the trip list, their menus or the trip menu in the app", async ({ page }) => {
  await runInApp(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(installText(page)).toHaveCount(0);
  await menu(page).click();
  await expect(settingsItem(page)).toBeVisible();
  await expect(installText(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await createTrip(page, "Kyoto weekend");
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
  await expect(installText(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(installText(page)).toHaveCount(0);
  await menu(page).click();
  await expect(settingsItem(page)).toBeVisible();
  await expect(installText(page)).toHaveCount(0);
});
