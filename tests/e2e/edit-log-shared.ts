import { expect, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { pickBar, pickPoint, placeButton, surface } from "./edit-helpers";

// Steps shared by both-edit-log.spec.ts and one-edit-log.spec.ts.

export const card = logById;

/** Starts picking from the form's "Choose a place", once the drawn map offers it. */
export async function startPick(page: Page, form: ReturnType<typeof surface>): Promise<void> {
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
}
