import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { descriptionField, openEdit } from "./edit-helpers";
import { bar, beijingTrip, openMergeTrip, startMerging, tick } from "./merge-helpers";
import { openSettings, settingsSheet } from "./settings-helpers";

// The Settings sheet opens over a selection or a form, since "Settings…" never waits, and its
// Escape closes it alone (spec/features/trips.md, "Settings": "'Close', Escape or a tap outside
// closes it"; "Nothing in the sheet" changes what lies under it).
test.use({ timezoneId: "Asia/Shanghai" });

test("Escape closes Settings and leaves the chosen logs chosen", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await startMerging(page);
  await tick(page, "palace");
  await openSettings(page, "trip");
  await page.keyboard.press("Escape");
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  await expect(logById(page, "palace").getByRole("checkbox")).toBeChecked();
});

test("Escape closes Settings and leaves the edit form as it was", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  const form = await openEdit(page, "palace", "Forbidden City");
  await descriptionField(form).fill("Worth keeping");
  await openSettings(page, "trip");
  await page.keyboard.press("Escape");
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Worth keeping");
  await expect(page.getByRole("dialog", { name: /Discard/ })).toHaveCount(0);
});
