import { expect, test, type Page } from "@playwright/test";
import { hasScrim } from "./account-layout-shared";
import { accountButton, ana, guardGoogle, openList, openPanel, panel, signIn } from "./sign-in-shared";

// The account panel on a desktop: the PR 4 plan, rev 2 C. It stays a small popover by the account
// button at the top right, with no dimmed page; a phone's bottom sheet is in phone-account-sheet.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

async function expectPopover(page: Page) {
  const viewport = page.viewportSize();
  const box = await panel(page).boundingBox();
  const button = await accountButton(page).boundingBox();
  if (!viewport || !box || !button) throw new Error("not drawn");
  expect(box.width).toBeLessThan(viewport.width / 2);
  // Just below the button, its right edge near the button's.
  expect(box.y).toBeGreaterThanOrEqual(button.y);
  expect(box.y).toBeLessThan(viewport.height / 3);
  expect(Math.abs(box.x + box.width - (button.x + button.width))).toBeLessThanOrEqual(48);
  expect(await hasScrim(page)).toBe(false);
}

test("opens the account panel as a popover by the account button, with the page not dimmed, signed out and signed in", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await expectPopover(page);
  await page.screenshot({ path: test.info().outputPath("account-popover-signed-out.png"), animations: "disabled" });

  await signIn(page, ana);
  await openPanel(page);
  await expectPopover(page);
  await page.screenshot({ path: test.info().outputPath("account-popover-signed-in.png"), animations: "disabled" });
});
