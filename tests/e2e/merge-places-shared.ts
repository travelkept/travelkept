import { expect, type Locator, type Page } from "@playwright/test";
import { bundSouth, coordsOf, saved } from "./merge-helpers";

// Steps shared by both-merge-places.spec.ts and one-merge-places.spec.ts.

 // "31.241, 121.486"
export const south = coordsOf(bundSouth);

export const nameGoes = "The name Shanghai Tower goes with its place";

export const merge = async (dialog: Locator) => {
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
};

/** The saved trip once the merge is on the device: `gone` is no longer a log. */
export async function savedAfter(page: Page, gone: string) {
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === gone)).toBe(false);
  return saved(page);
}
