import { expect, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { removePhoto, undoRemove } from "./delete-helpers";
import { type EditPhoto } from "./edit-helpers";

// Steps shared by both-remove-photos.spec.ts and one-remove-photos.spec.ts.

export const card = logById;

export const cards = (page: Page) => page.locator("[data-log-id]");

export const line = (where: Locator, text: string) => where.getByText(text, { exact: true });

export const oneMarked = "1 photo will be removed when you save.";

/** The names of the photo files of these photos of `trip`, found by their hash. */
export const filesOf = (files: string[], trip: { photos: EditPhoto[] }, ...photoIds: string[]) =>
  files.filter((name) => photoIds.some((id) => name.includes((trip.photos.find((p) => p.id === id)?.contentHash ?? "-").slice(0, 12))));

/** Marks photo `n` to be removed, and checks it is marked. */
export async function mark(form: Locator, n: number): Promise<void> {
  await removePhoto(form, n).click();
  await expect(undoRemove(form, n)).toBeVisible();
}
