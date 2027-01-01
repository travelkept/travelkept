import { expect, test } from "@playwright/test";
import { openAddPlace, panel } from "./add-place-helpers";
import { openTodo } from "./edit-helpers";
import { expectMenuItemOffered, expectMenuItemWaits, menuItem, openMergeTrip, tripMenu } from "./merge-helpers";

// Renaming a trip on a desktop (spec/features/trips.md, "Renaming a trip"): "Inside a trip it also
// waits, as 'Select logs…' does, while ... 'Add a place', an assistant's sheet ... is open." On a
// desktop the trip menu stays in reach beside them; the rest is in both-rename-trip.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const renameItem = (page: Parameters<typeof menuItem>[0]) => menuItem(page, "Rename trip");

test("Rename trip waits while 'Add a place' is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await openAddPlace(page);
  await tripMenu(page).click();
  // Looked at with "Add a place" still open: the menu's item waits.
  await expect(panel(page)).toBeVisible();
  await expect.poll(async () => (await renameItem(page).count()) === 0 || (await renameItem(page).isDisabled())).toBe(true);
});

test("Rename trip waits while 'Find points with an assistant' is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await openTodo(page);
  await page.getByRole("button", { name: "Find points with an assistant", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Find points with an assistant", exact: true })).toBeVisible();
  await expectMenuItemWaits(page, renameItem(page));
});
