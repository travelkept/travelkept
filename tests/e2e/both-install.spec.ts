import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTrip } from "./import-helpers";

// Saying how to install the app: spec/platform.md, "Installing", and spec/features/trips.md,
// "Creating a trip". Which browser gets which steps is in src/platform/install-hint.test.ts; here
// is what a user sees for each kind of step.
test.use({ timezoneId: "Asia/Taipei" });

const iPhoneSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const iPhoneChrome = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const macSafari17 = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

declare global {
  interface Window {
    /** Fires a stand-in for the browser's `beforeinstallprompt`; the user answers it with `outcome`. */
    offerInstall?: (outcome: "accepted" | "dismissed") => void;
    /** How many times the app opened the browser's install prompt. */
    installPrompts?: number;
  }
}

/**
 * Lets a test play the browser offering install. Chromium under test never offers it on its own,
 * so the event is a stand-in with the same `prompt()` and `userChoice`.
 */
async function stubInstallPrompt(page: Page) {
  await page.addInitScript(() => {
    window.installPrompts = 0;
    window.offerInstall = (outcome) => {
      const choice = { outcome, platform: "web" };
      const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        platforms: ["web"],
        userChoice: Promise.resolve(choice),
        prompt: () => {
          window.installPrompts = (window.installPrompts ?? 0) + 1;
          return Promise.resolve(choice);
        },
      });
      window.dispatchEvent(event);
    };
  });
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

/** Sets how many touch points the device reports: a Mac has none, an iPad reporting as a Mac has some. */
async function touchPoints(page: Page, count: number) {
  await page.addInitScript((n) => {
    Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => n, configurable: true });
  }, count);
}

const newTripForm = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
};
const installButton = (page: Page) => page.getByRole("button", { name: "Install app" });
const nameField = (page: Page) => page.getByLabel("Name", { exact: true });
const openTripMenu = async (page: Page) => {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
};
/** The steps, in one piece of text however it is styled: "tap Share, then Add to Home Screen". */
const homeScreenSteps = (page: Page) => page.getByText(/Share[\s\S]*Add to Home Screen/);
const dockSteps = (page: Page) => page.getByText(/File[\s\S]*Add to Dock/);
const menuInstall = (page: Page) => page.getByText("Install app", { exact: true });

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

  test("has Install app in the trip menu, which opens the browser's prompt and goes once accepted", async ({ page }) => {
    await createTrip(page, "Taipei day");
    await page.evaluate(() => window.offerInstall?.("accepted"));
    await openTripMenu(page);

    await expect(menuInstall(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("trip-menu-install.png"), animations: "disabled" });
    await menuInstall(page).click();

    expect(await page.evaluate(() => window.installPrompts)).toBe(1);
    await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
    if (!(await page.getByText("Export trip", { exact: true }).isVisible())) await openTripMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
  });

  // "Installed means the app runs in its own window ... whatever the browser offers."
  test("says nothing about installing once installed, on the form or in the trip menu", async ({ page }) => {
    await runInstalled(page);
    await newTripForm(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));

    await expect(nameField(page)).toBeVisible();
    await expect(installButton(page)).toHaveCount(0);
    await expect(page.getByText(/Add to Home Screen|Add to Dock/)).toHaveCount(0);

    await nameField(page).fill("Taipei day");
    await page.getByRole("button", { name: "Create trip" }).click();
    await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
    await openTripMenu(page);
    await expect(menuInstall(page)).toHaveCount(0);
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

  test("shows the home-screen steps from Install app in the trip menu", async ({ page }) => {
    await createTrip(page, "Taipei day");
    await openTripMenu(page);
    await menuInstall(page).click();

    await expect(page.getByRole("heading", { name: "Install TravelKept" })).toBeVisible();
    await expect(homeScreenSteps(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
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

  test("shows the Dock steps above the new-trip form, and from Install app in the trip menu", async ({ page }) => {
    await touchPoints(page, 0);
    await newTripForm(page);

    const steps = dockSteps(page);
    await expect(steps).toBeVisible();
    // A Dock app keeps its own storage, as an iPhone's home-screen app does.
    await expect(page.getByText(/made[\s\S]*stay/i)).toBeVisible();
    await expectAbove(steps, nameField(page));
    await expect(installButton(page)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("new-trip-install-dock.png"), animations: "disabled" });

    await nameField(page).fill("Taipei day");
    await page.getByRole("button", { name: "Create trip" }).click();
    await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
    await openTripMenu(page);
    await menuInstall(page).click();
    await expect(page.getByRole("heading", { name: "Install TravelKept" })).toBeVisible();
    await expect(dockSteps(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("install-steps-dialog.png"), animations: "disabled" });
  });

  test("shows the home-screen steps instead on an iPad reporting itself as a Mac", async ({ page }) => {
    await touchPoints(page, 5);
    await newTripForm(page);

    await expect(homeScreenSteps(page)).toBeVisible();
    await expect(page.getByText(/Add to Dock/)).toHaveCount(0);
  });
});

// "Anything else: nothing, and the menu has no Install app." Chromium under test offers no prompt.
test("says nothing about installing in a browser that cannot install, on the form or in the trip menu", async ({ page }) => {
  await newTripForm(page);

  await expect(nameField(page)).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await expect(page.getByText(/Add to Home Screen|Add to Dock/)).toHaveCount(0);

  await nameField(page).fill("Taipei day");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await openTripMenu(page);
  await expect(menuInstall(page)).toHaveCount(0);
});
