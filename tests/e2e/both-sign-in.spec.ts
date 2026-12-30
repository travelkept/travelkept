import { expect, test, type Page } from "@playwright/test";
import {
  accountButton, ana, dot, expectSignedOut, guardGoogle, openList, openPanel, panel, prepares, requests, signIn,
} from "./sign-in-shared";

// Google sign-in on the web, what a user sees at either size: spec/features/sync.md, "Signing in"
// and "Sync status"; spec/drive-spike.md, "Sign-in on the web". The behaviour that is the same at
// both sizes is in one-sign-in.spec.ts, the rules behind the states in src/domain/account.test.ts,
// and how Google's window is driven in src/providers/sign-in.test.ts.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

test("shows a person icon with no dot at the top right of the list, and never asks on its own", async ({ page }) => {
  await openList(page);
  const button = accountButton(page);
  await expect(button).toBeVisible();
  await expect(dot(page)).toHaveCount(0);

  // "Sits at the top right of the trip list": above the trips, at the list's right edge.
  const box = await button.boundingBox();
  const row = await page.locator(".trip-row").first().boundingBox();
  if (!box || !row) throw new Error("account button or trip row not on screen");
  expect(box.y + box.height).toBeLessThanOrEqual(row.y);
  expect(box.x + box.width).toBeGreaterThan(row.x + row.width - 24);

  // "The app never asks the user to sign in on its own."
  await expect(panel(page)).toHaveCount(0);
  expect(await requests(page)).toEqual([]);
  // Nothing of Google's is loaded until the user opens the panel.
  expect(await prepares(page)).toBe(0);

  await expectSignedOut(page);
  expect(await prepares(page)).toBeGreaterThan(0);
  await shot(page, "sign-in-signed-out.png");
});

test("closes the account panel on Escape and on a tap outside it", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  await openPanel(page);
  const viewport = page.viewportSize();
  const box = await panel(page).boundingBox();
  if (!viewport || !box) throw new Error("no viewport or panel");
  // Outside the panel: above it where it is a sheet at the bottom (a phone, PR 4), below it where
  // it is a popover at the top.
  await page.mouse.click(8, box.y > viewport.height / 3 ? box.y / 2 : viewport.height - 8);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});

test("signs in through Google's account chooser and shows the account's initial and status", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);

  // A fresh sign-in asks with no account named, so Google shows its chooser.
  expect(await requests(page)).toEqual([null]);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBe(ana);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "sign-in-signed-in.png");
  // The list itself, with the button beside the heading and the panel closed.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await page.mouse.move(0, 0);
  await shot(page, "sign-in-list.png");
});
