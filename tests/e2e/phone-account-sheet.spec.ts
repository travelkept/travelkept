import { expect, test } from "@playwright/test";
import { expectSheet, hasScrim } from "./account-layout-shared";
import { ana, guardGoogle, openList, openPanel, panel, signIn } from "./sign-in-shared";

// The account panel on a phone: the PR 4 plan, rev 2 C, from the user's test on an Android phone.
// It opens as a bottom sheet, the page dimmed behind it, the screen's full width less its margins.
// The desktop popover is in desktop-account-panel.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

test("opens the account panel as a bottom sheet over a dimmed page, signed out and signed in", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await expectSheet(page);
  await page.screenshot({ path: test.info().outputPath("account-sheet-signed-out.png"), animations: "disabled" });

  await signIn(page, ana);
  await openPanel(page);
  await expectSheet(page);
  await page.screenshot({ path: test.info().outputPath("account-sheet-signed-in.png"), animations: "disabled" });

  // A tap on the dimmed page above it closes it.
  const box = await panel(page).boundingBox();
  if (!box) throw new Error("no panel");
  await page.mouse.click(8, box.y / 2);
  await expect(panel(page)).toHaveCount(0);
  expect(await hasScrim(page)).toBe(false);
});
