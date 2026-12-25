import { expect, type Locator, type Page } from "@playwright/test";
import { saved } from "./merge-helpers";

// Steps shared by both-merge-time.spec.ts and one-merge-time.spec.ts.

export const firstPhoto = "15:10 · first photo";

export const setByYou = "18:00 · set by you";

export const merge = async (dialog: Locator) => {
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
};

/** The saved trip once the merge is on the device: `gone` is no longer a log. */
export async function savedAfter(page: Page, gone: string) {
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === gone)).toBe(false);
  return saved(page);
}

/** Whether `a` comes before `b` in the page. */
export const before = async (a: Locator, b: Locator) => {
  const other = await b.elementHandle();
  return a.evaluate((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, other);
};

/** The radios are these, by accessible name, in this order. */
export async function expectChoices(radios: Locator, names: string[]): Promise<void> {
  await expect(radios).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(radios.nth(i)).toHaveAccessibleName(name);
}
