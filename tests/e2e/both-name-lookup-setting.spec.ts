import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { isPhone } from "./map-helpers";
import { menuItem, tripMenu } from "./merge-helpers";
import { openTodo, todoHeading } from "./edit-helpers";
import { chooseImport, fixturePaths } from "./import-helpers";
import { bund, tripOf } from "./lookup-names-shared";
import { expectLookup, lookupChoice, lookupRow, offLine, openWhileOff, rowLabel, settingsTrip } from "./name-lookup-setting-shared";
import { lookUpAgain, namePlaces, poiAsks, poiFromStart, statusLine } from "./poi-helpers";

// The trip menu's row that turns off the place names the app looks up on its own, at phone and
// desktop sizes (spec/features/timeline.md, "Card size": the trip menu's one row of settings, and
// the plan's row "Look up names automatically  On · Off" right after "Card size", offered in both
// arrangements, on stored trips only; it never waits for work running).
//
// The surface these tests use, from the plan:
// - the row: a group named "Look up names automatically" in the trip menu, with the buttons "On"
//   and "Off", the one in use told as pressed (src/ui/name-lookup-setting.ts, useNameLookupSetting,
//   a MenuChoices row);
// - On on a device that never chose (src/storage, readNameLookup/saveNameLookup, under the key
//   "travelkept.nameLookup").
// What turning it off does, and its words, are in one-name-lookup-setting.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Whether `a` comes before `b` in the page. */
async function comesBefore(a: Locator, b: Locator): Promise<boolean> {
  const other = await b.elementHandle();
  return a.evaluate((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, other);
}

/** How many visible buttons lie between `from` and `to` in the page. */
async function buttonsBetween(from: Locator, to: Locator): Promise<number> {
  return from.evaluate((start, end) => {
    let n = 0;
    for (const b of document.querySelectorAll("button")) {
      const after = (start.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const before = (b.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      if (after && before && b.checkVisibility()) n += 1;
    }
    return n;
  }, await to.elementHandle());
}

test("the trip menu offers 'Look up names automatically' with On and Off, On in use on a device that never chose", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await tripMenu(page).click();

  // Present and visible at this size, not only in the page.
  await expect(lookupRow(page)).toBeVisible();
  await expect(lookupRow(page).getByText(rowLabel, { exact: true })).toBeVisible();
  await expect(lookupRow(page).getByRole("button")).toHaveText(["On", "Off"]);
  await expect(lookupChoice(page, "On")).toBeVisible();
  await expect(lookupChoice(page, "Off")).toBeVisible();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "false");
  // The row fits the menu: its buttons lie inside the screen.
  const width = page.viewportSize()?.width ?? 0;
  for (const c of ["On", "Off"] as const) {
    const b = await lookupChoice(page, c).boundingBox();
    expect(b, c).not.toBeNull();
    expect((b?.x ?? -1) >= 0 && (b?.x ?? 0) + (b?.width ?? 0) <= width, `${c} within the screen`).toBe(true);
  }
  await shot(page, "name-lookup-setting.png");
});

// "right after 'Card size'" (which a phone's row of cards has and a desktop's list has not), and
// before "Rename trip" at either size.
test("the row comes right after Card size on a phone, and just before Rename trip at either size", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await tripMenu(page).click();
  const rename = menuItem(page, "Rename trip");
  await expect(rename).toBeVisible();
  await expect(lookupRow(page)).toBeVisible();

  const history = page.getByRole("button", { name: /^Import location history(…|\.\.\.)$/ });
  expect(await comesBefore(history, lookupRow(page)), "after the location history items").toBe(true);
  expect(await comesBefore(lookupRow(page), rename), "before Rename trip").toBe(true);
  expect(await buttonsBetween(lookupChoice(page, "Off"), rename), "nothing between the row and Rename trip").toBe(0);

  const sizeRow = page.getByRole("group", { name: "Card size", exact: true });
  if (isPhone()) {
    await expect(sizeRow).toBeVisible();
    expect(await comesBefore(sizeRow, lookupRow(page)), "after Card size").toBe(true);
    expect(await buttonsBetween(sizeRow.getByRole("button", { name: "Large", exact: true }), lookupChoice(page, "On")), "nothing between Card size and the row").toBe(0);
  } else {
    await expect(sizeRow).toHaveCount(0);
  }
});

// "A tap changes ... at once; the menu stays open ... and closes as any menu does" (as Card size).
test("a tap marks the choice and leaves the menu open; Escape closes it, and the choice is marked when it opens again", async ({ page }) => {
  await storeTrip(page, settingsTrip, { "temple-photo": "gps-and-zone.jpg" });
  await tripMenu(page).click();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "false");
  await expect(menuItem(page, "Rename trip")).toBeVisible();
  await shot(page, "name-lookup-setting-off.png");
  await page.keyboard.press("Escape");
  await expect(lookupRow(page)).toBeHidden();

  await expectLookup(page, "Off");
  await tripMenu(page).click();
  await lookupChoice(page, "On").click();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expectLookup(page, "On");
});

// "stored trips only (not demo/read-only)": the demo looks nothing up, so there is nothing to turn off.
test("the demo's menu has no such row", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await tripMenu(page).click();
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  await expect(lookupRow(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(On|Off)$/ })).toHaveCount(0);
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
