import { expect, test, type Locator, type Page } from "@playwright/test";
import { kyotoAndTokyo, openAddPlace, panel, type Stored } from "./add-place-helpers";
import { addControl, chooseImport, createTrip, createTripAndImport, emptyPanel, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { bareMapPoint, mapArea, openStoredTrip } from "./map-helpers";
import { mapMenuItem, shot, startPicking, type Point } from "./pick-helpers";

// The phone's ways of adding to a trip: spec/features/timeline.md, "Layout", "Adding to a trip".
// The empty trip's panel lies along the bottom, where the cards would be; once the trip has a log
// a round "+" sits at the bottom right, above the cards, shows "×" while its menu is open, and is
// hidden while a log's sheet, "Add a place" (picking on the map too), the to-do list or an import
// has the screen. It steps aside while the map is moved, and comes back after.
test.use({ timezoneId: "Asia/Taipei" });

const duringTrip = new Date("2026-10-22T05:30:00Z");

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

const cards = (page: Page) => page.getByRole("region", { name: "Logs by day" });
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const importPhotosItem = (page: Page) => page.getByText("Import photos", { exact: true });
const addPlaceItem = (page: Page) => page.getByRole("button", { name: "Add a place", exact: true });

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

function viewport(page: Page) {
  const v = page.viewportSize();
  if (!v) throw new Error("no viewport");
  return v;
}

test("lays the empty trip's panel along the bottom, where the cards would be, under the map", async ({ page }) => {
  await createTrip(page);
  await expect(emptyPanel(page)).toBeVisible();

  const [p, map, v] = [await box(emptyPanel(page)), await box(mapArea(page)), viewport(page)];
  expect(p.y + p.height, "the panel reaches the bottom").toBeGreaterThanOrEqual(v.height - 24);
  expect(p.width, "the panel spans the screen").toBeGreaterThanOrEqual(v.width * 0.85);
  expect(p.y, "the panel is in the lower part").toBeGreaterThan(v.height / 2);
  expect(map.y, "the map is above it").toBeLessThan(p.y);
  // The map's attribution sits just above the panel, as it sits just above the cards.
  const credit = await box(page.getByLabel("Toggle attribution"));
  expect(p.y - (credit.y + credit.height), "attribution just above the panel").toBeLessThan(40);
  expect(p.y - (credit.y + credit.height), "not under it").toBeGreaterThanOrEqual(0);
});

test("shows a round + at the bottom right, above the cards, once the trip has a log", async ({ page }) => {
  await openTrip(page);

  const add = addControl(page);
  await expect(add).toBeVisible();
  await expect(add).toHaveText("+");
  const [b, row, v] = [await box(add), await box(cards(page)), viewport(page)];
  expect(b.x + b.width / 2, "at the right").toBeGreaterThan(v.width * 0.75);
  expect(b.y + b.height, "above the cards").toBeLessThanOrEqual(row.y + 1);
  expect(Math.abs(b.width - b.height), "as wide as it is tall").toBeLessThanOrEqual(2);
  const radius = await add.evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
  const round = radius.endsWith("%") ? parseFloat(radius) >= 50 : parseFloat(radius) >= b.width / 2 - 1;
  expect(round, `round (border radius ${radius})`).toBe(true);
  await shot(page, "add-button.png");
});

test("shows × while the add menu is open and + again once it closes", async ({ page }) => {
  await openTrip(page);

  await addControl(page).click();

  await expect(addControl(page)).toHaveAttribute("aria-expanded", "true");
  await expect(addControl(page)).toHaveText("×");
  await expect(importPhotosItem(page)).toBeVisible();
  await expect(addPlaceItem(page)).toBeVisible();
  await shot(page, "add-menu-open.png");

  await addControl(page).click();
  await expect(addControl(page)).toHaveAttribute("aria-expanded", "false");
  await expect(addControl(page)).toHaveText("+");
  await expect(importPhotosItem(page)).toBeHidden();
});

// "... and a tap anywhere else closes it"; trips.md, "Menus": "a tap outside only closes it".
test("closes the add menu on a tap on the map, which does nothing else", async ({ page }) => {
  await openTrip(page);
  await addControl(page).click();
  await expect(addControl(page)).toHaveAttribute("aria-expanded", "true");

  const at = await bareMapPoint(page);
  await page.touchscreen.tap(at.x, at.y);

  await expect(addControl(page)).toHaveAttribute("aria-expanded", "false");
  await expect(addControl(page)).toHaveText("+");
  await expect(importPhotosItem(page)).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mapMenuItem(page)).toHaveCount(0);
});

test("closes the add menu on a tap on a card, without opening the card's sheet", async ({ page }) => {
  await openTrip(page);
  await addControl(page).click();
  await expect(addControl(page)).toHaveAttribute("aria-expanded", "true");

  const card = await box(page.locator("[data-log-id]").first());
  await page.touchscreen.tap(card.x + card.width / 2, card.y + card.height / 2);

  await expect(addControl(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// "Over the top of the map, the trip's name floats between a round back button on the left and a
// round trip menu button on the right, with no bar behind it; the to-do count sits under the menu
// button. The map's attribution button sits faintly at the map's bottom left, just above the cards."
test("floats the trip's name between round back and menu buttons, the to-do count under the menu, the attribution at the bottom left", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const back = await box(page.getByRole("button", { name: "Back to trips" }));
  const menu = await box(page.getByRole("button", { name: "Trip menu" }));
  const name = await box(page.getByRole("heading", { level: 1 }));
  const todo = await box(page.getByRole("button", { name: /^To do · / }));
  const strip = await box(cards(page));
  const v = viewport(page);

  for (const [what, b] of [["back", back], ["menu", menu]] as const) {
    expect(b.width, `${what} is round and big enough to tap`).toBeGreaterThanOrEqual(40);
    expect(Math.abs(b.width - b.height), `${what} is round`).toBeLessThan(2);
  }
  expect(back.x, "back at the left").toBeLessThan(v.width / 4);
  expect(menu.x + menu.width, "menu at the right").toBeGreaterThan((v.width * 3) / 4);
  expect(Math.abs(name.x + name.width / 2 - v.width / 2), "name in the middle").toBeLessThan(24);
  await expect(page.locator("header").first(), "no bar behind the name").toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect(todo.y, "to-do under the menu").toBeGreaterThanOrEqual(menu.y + menu.height);
  expect(Math.abs(todo.x + todo.width - (menu.x + menu.width)), "to-do lined up with the menu").toBeLessThan(4);

  const credit = await box(page.getByLabel("Toggle attribution"));
  expect(credit.x, "attribution at the left").toBeLessThan(v.width / 4);
  expect(strip.y - (credit.y + credit.height), "just above the cards").toBeLessThan(40);
  expect(strip.y - (credit.y + credit.height), "not under them").toBeGreaterThanOrEqual(0);
  await shot(page, "phone-top-of-map.png");
});

// "The map's attribution button sits faintly ...": on a phone it starts folded to its button, one tap away.
test("starts the map's attribution folded to a faint button, and shows it on a tap", async ({ page }) => {
  await openTrip(page);
  const credit = page.getByLabel("Toggle attribution");
  await expect(credit).toBeVisible();
  const text = page.locator(".maplibregl-ctrl-attrib-inner");
  await expect(text, "folded from the start").toBeHidden();
  const faint = await page.locator(".maplibregl-ctrl-attrib").evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(faint, "faint").toBeLessThan(0.8);
  await credit.click();
  await expect(text, "shown on a tap").toBeVisible();
});

// "The phone's '+' steps aside while the map is being moved by a finger ... and comes back a moment after the map settles."
test("hides the + while the map is moved by a finger, and shows it again once the map settles", async ({ page }) => {
  await openTrip(page);
  await expect(addControl(page)).toBeVisible();

  const from = await bareMapPoint(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (p: Point) => [{ x: p.x, y: p.y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(from) });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch({ x: from.x + 6 * i, y: from.y + 4 * i }) });
    await page.waitForTimeout(16);
  }
  await expect(addControl(page), "while the finger is still on the map").toBeHidden();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();

  await expect(addControl(page), "once the map has settled").toBeVisible({ timeout: 3000 });
});

// ---- Hidden while something else has the screen.

test("hides the + while a log's sheet is open", async ({ page }) => {
  await openTrip(page);

  await page.locator("[data-log-id]").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await expect(addControl(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(addControl(page)).toBeVisible();
});

test("hides the + while Add a place is open, and while a point is picked on the map", async ({ page }) => {
  await openTrip(page);

  await openAddPlace(page);
  await expect(addControl(page), "while the panel is open").toBeHidden();

  await startPicking(page);
  await expect(addControl(page), "while picking on the map").toBeHidden();
  await shot(page, "picking-no-add.png");

  // The one Cancel while picking stops picking; the field step's Cancel closes the panel.
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toBeVisible();
  await expect(addControl(page)).toBeHidden();
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(addControl(page)).toBeVisible();
});

test("hides the + while the to-do list covers the screen", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(addControl(page)).toBeVisible();

  await page.getByRole("button", { name: /^To do · / }).click();
  const back = page.getByRole("button", { name: "Back to the trip" });
  await expect(back).toBeVisible();

  await expect(addControl(page)).toBeHidden();
  await back.click();
  await expect(addControl(page)).toBeVisible();
});

test("hides the + while an import runs, and shows it again when the import ends", async ({ page }) => {
  await installReadGate(page);
  await openTrip(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(addControl(page)).toBeHidden();
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(addControl(page)).toBeVisible();
});
