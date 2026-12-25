import { expect, type Page } from "@playwright/test";

// Steps shared by both-update.spec.ts and one-update.spec.ts.

export const readyText = "A new version is ready";

export const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });

/** The notice: the nearest block holding both its text and its Reload button. */
const notice = (page: Page) =>
  page.getByText(readyText).locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]");

/** Expects the notice to be up with Reload pressable, and nothing about finishing first. */
export async function expectReloadReady(page: Page) {
  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
  await expect(notice(page)).not.toContainText(/finish/i);
}

/** Expects Reload to be disabled, the notice saying to finish first. */
export async function expectReloadHeld(page: Page) {
  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reloadButton(page)).toBeDisabled();
  await expect(notice(page)).toContainText(/finish/i);
}
