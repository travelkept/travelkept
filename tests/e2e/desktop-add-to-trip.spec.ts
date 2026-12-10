import { expect, test, type Locator, type Page } from "@playwright/test";
import { kyotoAndTokyo, openAddPlace, panel, type Stored } from "./add-place-helpers";
import { addControl, chooseImport, createTrip, emptyImport, emptyPanel, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { mapArea, openStoredTrip } from "./map-helpers";
import { shot } from "./pick-helpers";

// The desktop's way of adding to a trip: spec/features/timeline.md, "Layout", "Adding to a trip".
// Once the trip has a log, an "Add" button at the right of the title bar opens the add menu; it
// waits, rather than hiding, while the trip has work running or "Add a place" is open, as the add
// menu does (spec/features/map.md, "Adding a place").
test.use({ timezoneId: "Asia/Taipei" });

const duringTrip = new Date("2026-10-22T05:30:00Z");

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
}

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const title = (page: Page) => page.getByRole("heading", { name: kyotoAndTokyo.trip.name });

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

test("shows an Add button at the right of the title bar once the trip has a log", async ({ page }) => {
  await openTrip(page);

  const add = addControl(page);
  await expect(add).toBeVisible();
  await expect(add).toHaveText("Add");
  const bar = page.locator("header").filter({ has: title(page) });
  await expect(bar.getByRole("button", { name: "Add to this trip" }), "in the title bar").toBeVisible();
  const [b, heading, header] = [await box(add), await box(title(page)), await box(bar)];
  expect(b.x, "right of the trip's name").toBeGreaterThanOrEqual(heading.x + heading.width);
  expect(b.x + b.width / 2, "at the bar's right").toBeGreaterThan(header.x + header.width / 2);
  expect(b.y < heading.y + heading.height && heading.y < b.y + b.height, "on the title's line").toBe(true);
  await shot(page, "add-button.png");
});

test("keeps Add waiting while an import runs, and offers it again when the import ends", async ({ page }) => {
  await installReadGate(page);
  await openTrip(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(addControl(page)).toBeVisible();
  await expect(addControl(page)).toBeDisabled();
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(addControl(page)).toBeEnabled();
});

test("keeps Add waiting while Add a place is open, and offers it again once the panel closes", async ({ page }) => {
  await openTrip(page);

  await openAddPlace(page);

  await expect(addControl(page)).toBeVisible();
  await expect(addControl(page)).toBeDisabled();
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(addControl(page)).toBeEnabled();
});

// "On a desktop it sits in the timeline column": left of the map, under the title bar.
test("puts the empty trip's panel in the timeline column, beside the map and under the title", async ({ page }) => {
  await createTrip(page);
  await expect(emptyPanel(page)).toBeVisible();

  const [panel, map, heading] = [await box(emptyPanel(page)), await box(mapArea(page)), await box(page.getByRole("heading", { name: "Taipei day" }))];
  expect(panel.x + panel.width, "left of the map").toBeLessThanOrEqual(map.x + 1);
  expect(panel.y, "under the title").toBeGreaterThanOrEqual(heading.y + heading.height);
  // It fills the column down to the window's bottom, so no map shows under it, and its button keeps its size.
  expect(panel.y + panel.height, "down to the bottom").toBeGreaterThanOrEqual((page.viewportSize()?.height ?? 0) - 1);
  const button = await box(emptyImport(page));
  expect(button.height, "a button, not a block").toBeLessThan(80);
  // Its button sits in the middle of the column, as the design shows, not at its top.
  expect(Math.abs(button.y + button.height / 2 - (panel.y + panel.height / 2)), "in the middle").toBeLessThan(panel.height / 6);
  expect(button.width, "a pill, not the column's width").toBeLessThan(panel.width / 2);
  await expect(addControl(page)).toBeHidden();
});
