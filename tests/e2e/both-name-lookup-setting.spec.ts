import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { isPhone } from "./map-helpers";
import { closeSettings, languageGroup, openSettings, settingsSheet, settingsWords } from "./settings-helpers";
import { openTodo, todoHeading } from "./edit-helpers";
import { chooseImport, fixturePaths } from "./import-helpers";
import { bund, tripOf } from "./lookup-names-shared";
import { expectLookup, keepTrip, lookupChoice, lookupRow, offLine, openWhileOff, rowLabel, settingsTrip } from "./name-lookup-setting-shared";
import { lookUpAgain, namePlaces, poiAsks, poiFromStart, statusLine } from "./poi-helpers";

// The row of Settings that turns off the place names the app looks up on its own, at phone and
// desktop sizes (spec/features/timeline.md, "Looking up names automatically": chosen in Settings,
// "a segmented control like 'Card size', with one line that also describes it to assistive
// technology", offered from the list and on the device's own trips, not in the demo or the
// read-only view; it never waits for work running; spec/features/trips.md, "Settings").
//
// The surface these tests use (settings-helpers.ts, name-lookup-setting-shared.ts):
// - the row: a group named "Look up names automatically" in the Settings sheet, with the buttons
//   "On" and "Off", the one in use told as pressed, described by its line;
// - On on a device that never chose.
// What turning it off does, and its words, are in one-name-lookup-setting.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Whether `a` comes before `b` in the page. */
async function comesBefore(a: Locator, b: Locator): Promise<boolean> {
  const other = await b.elementHandle();
  return a.evaluate((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, other);
}

test("Settings from a trip offer 'Look up names automatically' with On and Off, On in use on a device that never chose", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await openSettings(page, "trip");

  // Present and visible at this size, not only in the page.
  await expect(lookupRow(page)).toBeVisible();
  await expect(lookupRow(page).getByText(rowLabel, { exact: true })).toBeVisible();
  await expect(lookupRow(page).getByRole("button")).toHaveText(["On", "Off"]);
  await expect(lookupRow(page)).toHaveAccessibleDescription(settingsWords.en.lookupLine);
  await expect(settingsSheet(page).getByText(settingsWords.en.lookupLine, { exact: true })).toBeVisible();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "false");
  // The row fits the sheet: its buttons lie inside the screen.
  const width = page.viewportSize()?.width ?? 0;
  for (const c of ["On", "Off"] as const) {
    const b = await lookupChoice(page, c).boundingBox();
    expect(b, c).not.toBeNull();
    expect((b?.x ?? -1) >= 0 && (b?.x ?? 0) + (b?.width ?? 0) <= width, `${c} within the screen`).toBe(true);
  }
  await shot(page, "name-lookup-setting.png");
});

// trips.md, "Settings": it holds, in order, "Language", "Card size" (at phone size only) and "Look
// up names automatically".
test("the row comes last: after Language, and after Card size on a phone", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await openSettings(page, "trip");
  await expect(lookupRow(page)).toBeVisible();
  expect(await comesBefore(languageGroup(page), lookupRow(page)), "after Language").toBe(true);
  const sizes = settingsSheet(page).getByRole("group", { name: "Card size", exact: true });
  if (isPhone()) {
    await expect(sizes).toBeVisible();
    expect(await comesBefore(sizes, lookupRow(page)), "after Card size").toBe(true);
  } else {
    await expect(sizes).toHaveCount(0);
  }
});

// "offered from the list".
test("the list's Settings offer the row too, and a choice there is the one a trip shows", async ({ page }) => {
  await page.goto("/");
  await keepTrip(page, settingsTrip);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await openSettings(page, "list");
  await expect(lookupRow(page)).toBeVisible();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
  await page.getByRole("listitem").filter({ hasText: settingsTrip.trip.name }).getByText(settingsTrip.trip.name, { exact: true }).click();
  await expect(page.getByRole("heading", { name: settingsTrip.trip.name, exact: true })).toBeVisible();
  await expectLookup(page, "Off");
});

// "each choice applies at once and the sheet stays open" (trips.md, "Settings").
test("a tap marks the choice and leaves the sheet open; Close closes it, and the choice is marked when it opens again", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await openSettings(page, "trip");
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "false");
  await expect(settingsSheet(page)).toBeVisible();
  await shot(page, "name-lookup-setting-off.png");
  await closeSettings(page);

  await expectLookup(page, "Off");
  await openSettings(page, "trip");
  await lookupChoice(page, "On").click();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(settingsSheet(page)).toHaveCount(0);
  await expectLookup(page, "On");
});

// "not in the demo or the read-only view, which look nothing up".
test("the demo's sheet has no such row", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openSettings(page, "trip");
  await expect(languageGroup(page)).toBeVisible();
  await expect(settingsSheet(page).getByRole("group", { name: rowLabel, exact: true })).toHaveCount(0);
  await expect(settingsSheet(page).getByRole("button", { name: /^(On|Off)$/ })).toHaveCount(0);
});

// What turning it Off looks like after an import, at both sizes: the summary's line, then the
// to-do list's rows saying "No suggested names", with "Look up again" and no status line
// (spec/features/photo-import.md, "After import", "Name places").
test("shows an import's summary line and the to-do list's rows while it is Off", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openWhileOff(page, tripOf("off-shots", "Off shots", [{ place: bund, hhmm: "15:00" }]));
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await expect(summary).toContainText(offLine);
  await shot(page, "name-lookup-off-summary.png");

  await summary.getByRole("button", { name: "Close", exact: true }).click();
  await expect(summary).toHaveCount(0);
  if (!(await todoHeading(page).isVisible())) await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(namePlaces(page)).toContainText("No suggested names");
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expect(statusLine(page)).toHaveCount(0);
  expect(await poiAsks(page)).toEqual([]);
  await shot(page, "name-lookup-off-todo.png");
});
