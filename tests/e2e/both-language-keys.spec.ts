import { expect, test } from "@playwright/test";
import { openSettings, settingsSheet } from "./settings-helpers";
import { four, seed } from "./trip-list-shared";

// spec/platform.md, "The interface language": "Language" in Settings is a radio group: "The group is
// one Tab stop: the arrows move in it, and Enter or Space chooses", and the sheet stays open,
// redrawn in the new language, with focus on the option chosen.
test("the arrow keys move between the languages, and Enter chooses the one reached", async ({ page }) => {
  await page.goto("/");
  await seed(page, four);
  await openSettings(page, "list");
  const radios = settingsSheet(page).getByRole("radiogroup", { name: /^(Language|語言)$/ }).getByRole("radio");
  // Focus reaches the group on the option in use, Automatic on a device that never chose.
  await radios.nth(0).focus();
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
  await expect(settingsSheet(page, "zh")).toBeVisible();
  await expect(radios.nth(2)).toBeChecked();
  await expect(radios.nth(2)).toBeFocused();
});

test("Space chooses the language reached with the arrows", async ({ page }) => {
  await page.goto("/");
  await seed(page, four);
  await openSettings(page, "list");
  const radios = settingsSheet(page).getByRole("radiogroup", { name: /^(Language|語言)$/ }).getByRole("radio");
  await radios.nth(0).focus();
  await page.keyboard.press("ArrowUp");
  await expect(radios.nth(2)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await expect(radios.nth(2)).toBeChecked();
});
