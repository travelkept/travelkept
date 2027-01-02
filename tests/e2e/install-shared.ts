import { expect, type Page } from "@playwright/test";

// Steps shared by both-install.spec.ts, one-install.spec.ts and both-chinese-more.spec.ts.

export const iPhoneSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

export const macSafari17 = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

/**
 * Lets a test play the browser offering install. Chromium under test never offers it on its own,
 * so the event is a stand-in with the same `prompt()` and `userChoice`.
 */
export async function stubInstallPrompt(page: Page) {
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

/** Sets how many touch points the device reports: a Mac has none, an iPad reporting as a Mac has some. */
export async function touchPoints(page: Page, count: number) {
  await page.addInitScript((n) => {
    Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => n, configurable: true });
  }, count);
}

export const newTripForm = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
};

export const installButton = (page: Page) => page.getByRole("button", { name: "Install app" });

export const nameField = (page: Page) => page.getByLabel("Name", { exact: true });

export const openTripMenu = async (page: Page) => {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
};

/**
 * Opens the ⋯ menu of the trip list, or of the new-trip form a device with no trip opens to: it
 * holds "Settings…" and the install item when there is one (spec/features/trips.md, "What the ⋯
 * menus hold"; spec/platform.md, "Saying how to install").
 */
export const openListMenu = async (page: Page) => {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Settings…", exact: true })).toBeVisible();
};

/** The trip list, with one trip made from the new-trip form. */
export const listWithTrip = async (page: Page, name = "Taipei day") => {
  await newTripForm(page);
  await nameField(page).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Back to trips" }).click();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
};

/** The steps, in one piece of text however it is styled: "tap Share, then Add to Home Screen". */
export const homeScreenSteps = (page: Page) => page.getByText(/Share[\s\S]*Add to Home Screen/);

/** The open menu's "Install app", apart from the button of the words above the form or list. */
export const menuInstall = (page: Page) => page.locator(".trip-menu-items").getByText("Install app", { exact: true });
