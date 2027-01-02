import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { openFromList, listHeading, tripHeading } from "./back-layers-shared";
import { openSettings, settingsSheet } from "./settings-helpers";

// The Settings sheet over a phone's log sheet and the back button (spec/features/trips.md,
// "Settings": "Opening it ... what was under it stays as it was; on a trip it is the top layer for
// the back button"; spec/features/timeline.md, "Layout": "Settings first, whatever is under it",
// and a layer's step goes when it closes some other way, "the width crossing" among them, "so back
// never lands on a step where nothing closes"). A log's sheet exists only at phone size.
//
// The trip is `editTrip` (edit-helpers.ts): "morning" at the Temple.
test.use({ timezoneId: "Asia/Taipei" });

const logSheet = (page: Page) => page.getByRole("dialog", { name: "Temple", exact: true });

async function settingsOverSheet(page: Page): Promise<void> {
  await openFromList(page);
  await logById(page, "morning").click();
  await expect(logSheet(page)).toBeVisible();
  await openSettings(page, "trip");
}

test("back with Settings over a log's sheet closes only Settings; the sheet stays, then closes on the next back", async ({ page }) => {
  await settingsOverSheet(page);

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(logSheet(page)).toBeVisible();

  await page.goBack();
  await expect(logSheet(page)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();

  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// The sheet closes when the width crosses to a desktop's; Settings, above it, stays, and the
// sheet's step goes with it.
test("widening to a desktop with Settings over a log's sheet closes the sheet, keeps Settings, and back closes Settings, then leaves", async ({ page }) => {
  await settingsOverSheet(page);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(settingsSheet(page)).toBeVisible();

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();

  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
});
