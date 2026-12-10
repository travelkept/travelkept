import { expect, test, type Page } from "@playwright/test";
import { createTrip } from "./import-helpers";
import { appUserAgent, runInApp } from "./android-helpers";

// spec/platform.md, "Installing": inside the Android app there is nothing to install, so no
// "Install app" button, steps or menu item shows. A WebView never offers an install prompt; this
// pins that the app adds none. The app exists on Android phones only, so this runs at phone size.
test.use({ timezoneId: "Asia/Taipei", userAgent: appUserAgent });

const installButton = (page: Page) => page.getByRole("button", { name: "Install app" });
const installText = (page: Page) => page.getByText(/Install app|Add to Home Screen|Add to Dock/);

test("shows no way to install on the new-trip form, the trip list or the trip menu in the app", async ({ page }) => {
  await runInApp(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(installText(page)).toHaveCount(0);

  await createTrip(page, "Kyoto weekend");
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
  await expect(installText(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(installText(page)).toHaveCount(0);
});
