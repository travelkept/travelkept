import { expect, test, type Page } from "@playwright/test";
import { runInApp } from "./android-helpers";

// spec/platform.md, "Installing": a browser on Android points to the Android app instead of
// offering to install the web app. Where the site is served says where the app is downloaded; the
// development server's "?served-at=" stands in for that address, since tests run on localhost.
test.use({ timezoneId: "Asia/Taipei", userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });

const apk = "https://github.com/alice/travelkept/releases/latest/download/TravelKept.apk";
const servedAt = `/?served-at=${encodeURIComponent("https://alice.github.io/travelkept/")}`;

const link = (page: Page) => page.getByRole("link", { name: "Get the Android app" });
const line = (page: Page) => page.getByText("Photo locations are kept only in the app. Trips made here stay in this browser.");
const installButton = (page: Page) => page.getByRole("button", { name: "Install app" });
const listMenu = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });
const menuItems = (page: Page) => page.locator(".trip-menu-items");

async function offerInstall(page: Page) {
  await page.addInitScript(() => {
    window.offerInstall = () => {
      const choice = { outcome: "accepted", platform: "web" };
      window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { platforms: ["web"], userChoice: Promise.resolve(choice), prompt: () => Promise.resolve(choice) }));
    };
  });
}

async function makeTrip(page: Page, name: string) {
  await page.goto(servedAt);
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

// "In the ⋯ menu the item is 'Get the Android app' and opens the link and line": the ⋯ menu of the
// form and of the list (spec/features/trips.md, "What the ⋯ menus hold"); the trip menu has none.
test("shows the link and the line on the new-trip form and the list, and from their ⋯ menus, not Install app", async ({ page }) => {
  await offerInstall(page);
  await page.goto(servedAt);
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.evaluate(() => window.offerInstall?.("accepted"));
  await expect(link(page)).toHaveAttribute("href", apk);
  await expect(line(page)).toBeVisible();
  await expect(installButton(page)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("new-trip-get-app.png"), animations: "disabled" });
  await listMenu(page).click();
  await expect(page.getByRole("button", { name: "Settings…", exact: true })).toBeVisible();
  await expect(menuItems(page).getByText("Install app", { exact: true })).toHaveCount(0);
  await menuItems(page).getByText("Get the Android app", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Get the Android app" })).toHaveAttribute("href", apk);
  await expect(dialog.getByText("Photo locations are kept only in the app. Trips made here stay in this browser.")).toBeVisible();
  await page.keyboard.press("Escape");

  await makeTrip(page, "Kyoto weekend");
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
  await expect(menuItems(page).getByText(/Get the Android app|Install app/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto(servedAt);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(link(page)).toHaveAttribute("href", apk);
  await expect(line(page)).toBeVisible();
  await listMenu(page).click();
  await expect(page.getByRole("button", { name: "Settings…", exact: true })).toBeVisible();
  await menuItems(page).getByText("Get the Android app", { exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Get the Android app" })).toHaveAttribute("href", apk);
});

test("shows neither inside the app", async ({ page }) => {
  await runInApp(page);
  await makeTrip(page, "Kyoto weekend");
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByText("Export trip", { exact: true })).toBeVisible();
  await expect(page.getByText(/Get the Android app/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto(servedAt);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  await listMenu(page).click();
  await expect(page.getByRole("button", { name: "Settings…", exact: true })).toBeVisible();
  await expect(page.getByText(/Get the Android app/)).toHaveCount(0);
});

test("keeps Chrome's Install app where the site's address names no app", async ({ page }) => {
  await offerInstall(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.evaluate(() => window.offerInstall?.("accepted"));
  await expect(installButton(page)).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
});
