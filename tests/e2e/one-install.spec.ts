import { expect, test, type Page } from "@playwright/test";
import { iPhoneSafari, macSafari17, stubInstallPrompt, touchPoints, newTripForm, installButton, nameField, openTripMenu, openListMenu, listWithTrip, homeScreenSteps, menuInstall } from "./install-shared";

// Saying how to install the app: spec/platform.md, "Installing", and spec/features/trips.md,
// "Creating a trip" and "What the ⋯ menus hold" (the install item is in the list's and the form's ⋯
// menu, not the trip menu). Which browser gets which steps is in src/platform/install-hint.test.ts; here
// is what a user sees for each kind of step.
test.use({ timezoneId: "Asia/Taipei" });
const iPhoneChrome = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";

declare global {
  interface Window {
    /** Fires a stand-in for the browser's `beforeinstallprompt`; the user answers it with `outcome`. */
    offerInstall?: (outcome: "accepted" | "dismissed") => void;
    /** How many times the app opened the browser's install prompt. */
    installPrompts?: number;
  }
}

/**
 * Runs the page as an installed app: in its own window, as display mode and the iPhone's flag
 * say, or as the iPhone's flag alone says (`only: "flag"`).
 */
async function runInstalled(page: Page, only?: "flag") {
  await page.addInitScript((flagOnly) => {
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });
    if (flagOnly) return;
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      if (!/display-mode:\s*standalone/.test(query)) return real(query);
      return {
        matches: true,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
    };
  }, only === "flag");
}

test.describe("in a browser that offers its own install prompt", () => {
  test.beforeEach(async ({ page }) => {
    await stubInstallPrompt(page);
  });

  test("hides Install app after the user declines, until the browser offers again", async ({ page }) => {
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("dismissed"));
    await installButton(page).click();

    await expect(installButton(page)).toHaveCount(0);

    await page.evaluate(() => window.offerInstall?.("accepted"));
    await expect(installButton(page)).toBeVisible();
  });

  test("hides Install app when the browser reports the app installed", async ({ page }) => {
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await expect(installButton(page)).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));

    await expect(installButton(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.installPrompts)).toBe(0);
  });

  // "Installed means the app runs in its own window ... whatever the browser offers."
  test("says nothing about installing once installed, on the form, in its menu or in the list's", async ({ page }) => {
    await runInstalled(page);
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));

    await expect(nameField(page)).toBeVisible();
    await expect(installButton(page)).toHaveCount(0);
    await expect(page.getByText(/Add to Home Screen|Add to Dock/)).toHaveCount(0);
    await openListMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Menu", exact: true }).click();

    await listWithTrip(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await openListMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
  });
});

test.describe("in a browser on an iPhone", () => {
  test.use({ userAgent: iPhoneSafari });

  test("shows the home-screen steps from Install app in the list's menu, and none in the trip menu", async ({ page }) => {
    await listWithTrip(page);
    await openListMenu(page);
    await menuInstall(page).click();

    const dialog = page.getByRole("dialog", { name: "Install TravelKept" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Share[\s\S]*Add to Home Screen/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();

    await page.getByRole("listitem").filter({ hasText: "Taipei day" }).getByText("Taipei day", { exact: true }).click();
    await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
    await openTripMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
  });

  test("says nothing about installing once added to the home screen", async ({ page }) => {
    await runInstalled(page);
    await newTripForm(page);

    await expect(nameField(page)).toBeVisible();
    await expect(page.getByText(/Add to Home Screen/)).toHaveCount(0);
  });

  // "Installed means ... display mode standalone, or the iPhone's home-screen flag": the flag
  // alone is enough.
  test("says nothing about installing when only the iPhone's home-screen flag says installed", async ({ page }) => {
    await runInstalled(page, "flag");
    await newTripForm(page);

    await expect(nameField(page)).toBeVisible();
    await expect(page.getByText(/Add to Home Screen/)).toHaveCount(0);
  });
});

test.describe("in Chrome on an iPhone", () => {
  test.use({ userAgent: iPhoneChrome });

  test("shows the home-screen steps too", async ({ page }) => {
    await newTripForm(page);

    await expect(homeScreenSteps(page)).toBeVisible();
  });
});

test.describe("in Safari 17 on a Mac", () => {
  test.use({ userAgent: macSafari17 });

  test("shows the home-screen steps instead on an iPad reporting itself as a Mac", async ({ page }) => {
    await touchPoints(page, 5);
    await newTripForm(page);

    await expect(homeScreenSteps(page)).toBeVisible();
    await expect(page.getByText(/Add to Dock/)).toHaveCount(0);
  });
});

// "Anything else: nothing, and neither menu has 'Install app'." Chromium under test offers no prompt.
test("says nothing about installing in a browser that cannot install, on the form or in either menu", async ({ page }) => {
  await newTripForm(page);

  await expect(nameField(page)).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(page.getByText(/Add to Home Screen|Add to Dock/)).toHaveCount(0);
  await openListMenu(page);
  await expect(menuInstall(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Menu", exact: true }).click();

  await listWithTrip(page);
  await openListMenu(page);
  await expect(menuInstall(page)).toHaveCount(0);
});
