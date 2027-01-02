import { expect, test } from "@playwright/test";
import { openFromList as openTripFromList, listHeading as tripList, tripHeading } from "./back-layers-shared";
import { openTodo, todoButton } from "./edit-helpers";
import { closeSettings, openSettings, settingsSheet } from "./settings-helpers";
import { expectShown, laneName, laneRow, listHeading, openFromList, tripHeading as showTripHeading, wordsOf, escapeRe } from "./todo-show-log-shared";

// The Settings sheet and the back button (spec/features/trips.md, "Settings": "Like the trip's other
// dialogs, it is not a layer for the back button yet ..., and opening it ends the to-do list's kept
// step, as any dialog does"; spec/features/timeline.md, "Layout": the trip's dialogs "are not layers
// yet").
test.use({ timezoneId: "Asia/Taipei" });

test("back with Settings open leaves the trip, as it is no layer to close", async ({ page }) => {
  await openTripFromList(page);
  await openSettings(page, "trip");

  await page.goBack();
  await expect(tripList(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
  await expect(settingsSheet(page)).toHaveCount(0);
});

test("Settings leaves no step behind: after closing it, one back leaves the trip", async ({ page }) => {
  await openTripFromList(page);
  await openSettings(page, "trip");
  await closeSettings(page);

  await page.goBack();
  await expect(tripList(page)).toBeVisible();
});

// Without Settings, back here returns to the to-do list (both-todo-show-log.spec.ts).
test("opening Settings while the to-do list's log is shown drops the list's step: back leaves the trip", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await (await wordsOf(laneRow(page))).click();
  await expectShown(page, "lane-1", new RegExp(`^${escapeRe(laneName)}`));

  await openSettings(page, "trip");
  await closeSettings(page);
  await expect(todoButton(page)).toBeVisible();

  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
  await expect(showTripHeading(page)).toHaveCount(0);
});
