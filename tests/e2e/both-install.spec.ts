import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTrip } from "./import-helpers";
import { iPhoneSafari, macSafari17, stubInstallPrompt, touchPoints, newTripForm, installButton, nameField, openTripMenu, openListMenu, listWithTrip, homeScreenSteps, menuInstall } from "./install-shared";

// Saying how to install the app: spec/platform.md, "Installing", and spec/features/trips.md,
// "Creating a trip" and "What the ⋯ menus hold": the install item is in the ⋯ menu of the list and
// of the new-trip form, beside "Settings…", and no longer in the trip menu. Which browser gets which steps is in src/platform/install-hint.test.ts; here
// is what a user sees for each kind of step.
test.use({ timezoneId: "Asia/Taipei" });

declare global {
  interface Window {
    /** Fires a stand-in for the browser's `beforeinstallprompt`; the user answers it with `outcome`. */
    offerInstall?: (outcome: "accepted" | "dismissed") => void;
    /** How many times the app opened the browser's install prompt. */
    installPrompts?: number;
  }
}
const dockSteps = (page: Page) => page.getByText(/File[\s\S]*Add to Dock/);

/** The top of `a` is above the top of `b` on screen. */
async function expectAbove(a: Locator, b: Locator) {
  const [boxA, boxB] = [await a.boundingBox(), await b.boundingBox()];
  if (!boxA || !boxB) throw new Error("not on screen");
  expect(boxA.y).toBeLessThan(boxB.y);
}

test.describe("in a browser that offers its own install prompt", () => {
  test.beforeEach(async ({ page }) => {
    await stubInstallPrompt(page);
  });

  test("shows Install app above the new-trip form, which opens the browser's prompt and goes once accepted", async ({ page }) => {
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));

    await expect(installButton(page)).toBeVisible();
    await expectAbove(installButton(page), nameField(page));
    await page.screenshot({ path: test.info().outputPath("new-trip-install-prompt.png"), animations: "disabled" });

    await installButton(page).click();

    expect(await page.evaluate(() => window.installPrompts)).toBe(1);
    await expect(installButton(page)).toHaveCount(0);
    await expect(nameField(page)).toBeVisible();
  });

  test("has Install app in the list's menu, beside Settings…, which opens the browser's prompt and goes once accepted", async ({ page }) => {
    await listWithTrip(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await openListMenu(page);

    await expect(menuInstall(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("list-menu-install.png"), animations: "disabled" });
    await menuInstall(page).click();

    expect(await page.evaluate(() => window.installPrompts)).toBe(1);
    await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
    if (!(await page.getByRole("button", { name: "Settings…", exact: true }).isVisible())) await openListMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
  });

  test("has Install app in the new-trip form's menu, which opens the browser's prompt", async ({ page }) => {
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await openListMenu(page);
    await expect(menuInstall(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("new-trip-menu-install.png"), animations: "disabled" });
    await menuInstall(page).click();
    expect(await page.evaluate(() => window.installPrompts)).toBe(1);
  });

  // platform.md, "Saying how to install": "(the user's decision, January 2027: it left the trip menu)".
  test("has no Install app in the trip menu, even while the browser offers it", async ({ page }) => {
    await createTrip(page, "Taipei day");
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await openTripMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Settings…", exact: true })).toBeVisible();
  });
});

test.describe("in a browser on an iPhone", () => {
  test.use({ userAgent: iPhoneSafari });

  test("shows the home-screen steps above the new-trip form, saying trips made in the browser stay there", async ({ page }) => {
    await newTripForm(page);

    const steps = homeScreenSteps(page);
    await expect(steps).toBeVisible();
    await expect(page.getByText(/made[\s\S]*stay/i)).toBeVisible();
    await expectAbove(steps, nameField(page));
    await expect(installButton(page)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("new-trip-install-share.png"), animations: "disabled" });
  });

  // spec/features/trips.md, "Creating a trip": the hint is "below any error from importing a trip".
  test("shows an import error above the home-screen steps", async ({ page }) => {
    const path = test.info().outputPath("not-a-zip.zip");
    writeFileSync(path, "just some text");
    await newTripForm(page);

    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import a trip" }).click();
    await (await chooser).setFiles(path);

    const notice = page.getByRole("alert");
    await expect(notice).toBeVisible();
    const steps = homeScreenSteps(page);
    await expect(steps).toBeVisible();
    await expectAbove(notice, steps);
    await expectAbove(steps, nameField(page));
  });
});

test.describe("in Safari 17 on a Mac", () => {
  test.use({ userAgent: macSafari17 });

  test("shows the Dock steps above the new-trip form, and from Install app in its menu and the list's", async ({ page }) => {
    await touchPoints(page, 0);
    await newTripForm(page);

    const steps = dockSteps(page);
    await expect(steps).toBeVisible();
    // A Dock app keeps its own storage, as an iPhone's home-screen app does.
    await expect(page.getByText(/made[\s\S]*stay/i)).toBeVisible();
    await expectAbove(steps, nameField(page));
    await expect(installButton(page)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("new-trip-install-dock.png"), animations: "disabled" });

    await openListMenu(page);
    await menuInstall(page).click();
    const dialog = page.getByRole("dialog", { name: "Install TravelKept" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/File[\s\S]*Add to Dock/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("install-steps-dialog.png"), animations: "disabled" });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await listWithTrip(page);
    await openListMenu(page);
    await menuInstall(page).click();
    await expect(page.getByRole("heading", { name: "Install TravelKept" })).toBeVisible();
  });
});
