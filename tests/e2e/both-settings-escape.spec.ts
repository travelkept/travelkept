import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { descriptionField, openEdit } from "./edit-helpers";
import { card, historyDialog, keptTrip, openKeptDialog } from "./kept-history-shared";
import { bar, beijingTrip, openMergeTrip, startMerging, tick } from "./merge-helpers";
import { openSettings, settingsSheet } from "./settings-helpers";

// The Settings sheet opens over a selection or a form, since "Settings…" never waits, and its
// Escape closes it alone (spec/features/trips.md, "Settings": "Escape closes only the sheet,
// leaving chosen logs or an open form as they were, as an open menu's Escape does").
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

// spec/features/timeline.md, "Choosing logs": "Escape on a dialog open over the choosing (Settings,
// the kept location history) closes only that dialog, and the logs stay chosen." The trip is
// kept-history-shared.ts's, with a location history kept for 1 Oct.
test.describe("the kept location history's dialog over chosen logs", () => {
  test.use({ timezoneId: "Asia/Taipei" });

  test("Escape closes only the dialog, and the logs stay chosen", async ({ page }) => {
    await keptTrip(page);
    await startMerging(page);
    const ticked = card(page, "10:00").first().getByRole("checkbox");
    await ticked.click();
    await expect(ticked).toBeChecked();
    await openKeptDialog(page);

    await page.keyboard.press("Escape");
    await expect(historyDialog(page)).toHaveCount(0);
    await expect(bar(page)).toBeVisible();
    await expect(ticked).toBeChecked();
  });
});
