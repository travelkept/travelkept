import { expect, test, type Page } from "@playwright/test";
import { contextMenus, gestureHere, press, watchContextMenus } from "./delete-helpers";
import { onPhone, openTodo } from "./edit-helpers";
import { groupCard, hideStops, renameGroup, showStops, ungroupButton } from "./group-helpers";
import { allCheckboxes, mergeButton, shot } from "./merge-helpers";
import { namePlaces } from "./poi-helpers";

// Groups in the read-only view (spec/features/timeline.md, "Read-only view": "Groups show as in the
// trip, and expanding them ... work as usual" ('All photos' is in both-group-viewer.spec.ts); no grouping logs, no changing a group;
// a long press or a right click on a card does nothing of the app's own; spec/features/photo-import.md,
// "Stops of a group": "The read-only view and the demo show the usual rows"). The demo trip
// (tests/demo-trip.ts, `/?demo`) has on Day 1, in Nara, the group "Tōdai-ji" over two logs with
// photos, "Tōdai-ji Nandaimon" and "Tōdai-ji Great Buddha Hall", each at its own place.

const todaiji = (page: Page) => groupCard(page, "Tōdai-ji");
const stop = (page: Page, title: string) => page.locator("[data-log-id]").filter({ hasText: title });

test("the demo's group shows collapsed, expands to its stops and collapses", async ({ page }) => {
  await page.goto("/?demo");
  const card = todaiji(page);
  await expect(card).toBeVisible();
  await expect(card).toContainText(/2 stops · \d+ photos/);
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeHidden();
  await showStops(card).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeVisible();
  await expect(stop(page, "Tōdai-ji Great Buddha Hall")).toBeVisible();
  // "no changing a group".
  await expect(renameGroup(page)).toHaveCount(0);
  await expect(ungroupButton(page)).toHaveCount(0);
  await shot(page, "group-demo-expanded.png");
  await hideStops(page).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeHidden();
});


test("a long press or right click on the demo's group starts no choosing and offers no Group", async ({ page }) => {
  await page.goto("/?demo");
  await expect(todaiji(page)).toBeVisible();
  await watchContextMenus(page);
  await press(page, todaiji(page), gestureHere());
  await page.waitForTimeout(600);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await expect(mergeButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Group", exact: true })).toHaveCount(0);
  if (!onPhone()) expect(await contextMenus(page), "the browser's own right click").toEqual([false]);
});

test("the demo's to-do list shows the usual rows", async ({ page }) => {
  await page.goto("/?demo");
  await expect(todaiji(page)).toBeVisible();
  await openTodo(page);
  await expect(namePlaces(page)).toBeVisible();
  await expect(namePlaces(page)).not.toContainText("unnamed stop");
  await expect(page.getByRole("button", { name: "Fine as is", exact: true })).toHaveCount(0);
});
