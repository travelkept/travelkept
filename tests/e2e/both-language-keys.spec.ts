import { expect, test } from "@playwright/test";
import { four, seed } from "./trip-list-shared";

// spec/platform.md, "The interface language": the chooser works from the keyboard, as a radio group
// does, and choosing is a key of its own since it closes the chooser.
test("the arrow keys move between the languages, and Enter chooses the one reached", async ({ page }) => {
  await page.goto("/");
  await seed(page, four);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Language", exact: true }).or(page.getByRole("menuitem", { name: "Language", exact: true })).click();
  const radios = page.getByRole("radiogroup", { name: "Language" }).getByRole("radio");
  await expect(radios.nth(0)).toBeFocused();

  await page.keyboard.press("ArrowUp");
  await expect(radios.nth(2)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(2)).toBeFocused();
  await expect(radios.nth(0)).toBeChecked();

  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
});
