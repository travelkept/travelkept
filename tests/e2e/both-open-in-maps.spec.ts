import { expect, test, type Locator } from "@playwright/test";
import { expectButtonsOnOwnLine, onPhone, openTodo, shot, todoHeading } from "./edit-helpers";
import { makeCurrent, mapArea, zoomInAt } from "./map-helpers";
import { boxesNow } from "./layout-helpers";
import { lane, corner, alley, openShanghai, tripNow, amapHref, stubMaps, followToNewTab, openInMaps, placeRows, laneRow, cornerRow, alleyRow, typeANameIn, candidateButtons, pinStarting, renameOnCard, expectAmapLink } from "./open-in-maps-shared";

// "Open in maps", which opens a place with no name at its point in a map app, for the user to read
// its name there and come back to name it:
// - spec/features/photo-import.md, "Dealing with the to-do list" (not offered in the read-only
//   view or the demo; unlike the list's other actions it does not wait while the trip has work
//   running) and "Name places" (beside "Type a name" on every row, with candidates or without; in
//   mainland China Amap's own androidamap: link in the Android app and Amap's marker page in a new
//   tab in a browser; elsewhere a geo: link in the Android app and Google Maps in a new tab in a
//   browser; the point to six
//   decimals; the list stays as it was; it changes nothing in the trip);
// - spec/features/map.md, "Editing a place" (the pin card of a place with no name offers it beside
//   "Rename"; not in the read-only view or the demo, or while a log's edit form is open; it does
//   not wait while the trip has work running);
// - spec/platform.md, "The Android app" (a geo: link is handed to Android, which offers the map apps;
//   an androidamap: link goes to the Amap app).
// How the link is built for every point is in src/platform/map-link.test.ts.
//
// What the screens are expected to offer: a link (role link) named "Open in maps", never disabled.
// A web page opens with target="_blank" and rel holding "noopener"; a geo: link has no target.
test.use({ timezoneId: "Asia/Shanghai" });

/** Whether two controls sit beside each other: on the same line, their middles within half a control's height. */
async function expectBeside(a: Locator, b: Locator): Promise<void> {
  const [boxA, boxB] = await boxesNow(a, b);
  if (!boxA || !boxB) throw new Error("a control is not on screen");
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(Math.abs(middle(boxA) - middle(boxB)), "on the same line").toBeLessThan(Math.max(boxA.height, boxB.height) / 2);
}

/**
 * The link wears the look of the button beside it: same height, same corners, and its words
 * centred top to bottom as the button's are.
 */
async function expectSameLook(link: Locator, button: Locator): Promise<void> {
  const look = (el: Locator) => el.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(node);
    const words = range.getBoundingClientRect();
    return {
      height: Math.round(box.height),
      radius: getComputedStyle(node).borderTopLeftRadius,
      wordsOffCentre: Math.abs(words.top + words.height / 2 - (box.top + box.height / 2)),
    };
  });
  const [a, b] = [await look(link), await look(button)];
  expect(a.height, "same height").toBe(b.height);
  expect(a.radius, "same corners").toBe(b.radius);
  expect(a.wordsOffCentre, "words centred").toBeLessThan(1.5);
  expect(b.wordsOffCentre, "words centred on the button").toBeLessThan(1.5);
}

// ---- The to-do list's "Name places"

// "Name places": "'Open in maps', beside 'Type a name' on every row, with candidates or without";
// "in a browser it opens Google Maps at the point in a new tab"; "the point is the place's own ...
// to six decimals".
test("every row of 'Name places' offers 'Open in maps' beside 'Type a name', at the place's own point", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(placeRows(page)).toHaveCount(3);
  await expect(candidateButtons(cornerRow(page))).toHaveCount(2);

  for (const [row, place] of [[laneRow(page), lane], [cornerRow(page), corner], [alleyRow(page), alley]] as const) {
    await expectAmapLink(openInMaps(row), place);
    await expect(openInMaps(row)).toHaveCount(1);
    await expectBeside(openInMaps(row), typeANameIn(row));
  }
  await expectSameLook(openInMaps(cornerRow(page)), candidateButtons(cornerRow(page)).first());
  await shot(page, "open-in-maps-todo.png");
});

// ---- The pin card (map.md, "Editing a place")

// "The pin card of a place with no name offers 'Open in maps' beside 'Rename'".
test("the pin card of an unnamed place visited twice offers 'Open in maps' beside 'Rename'", async ({ page }) => {
  await stubMaps(page);
  await openShanghai(page);
  await pinStarting(page, "31.208, 121.464, 2 visits").click();
  await expect(renameOnCard(page)).toBeVisible();
  await expectAmapLink(openInMaps(mapArea(page)), lane);
  await expectBeside(openInMaps(mapArea(page)), renameOnCard(page));
  await expectSameLook(openInMaps(mapArea(page)), renameOnCard(page));
  await shot(page, "open-in-maps-pin-card.png");

  const before = await tripNow(page);
  const tab = await followToNewTab(page, openInMaps(mapArea(page)));
  expect(tab.url()).toBe(amapHref(lane));
  await expect(renameOnCard(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await tripNow(page)).toEqual(before);
});

test("the pin card of an unnamed place visited once offers 'Open in maps' beside 'Rename'", async ({ page }) => {
  await openShanghai(page);
  const pin = pinStarting(page, "31.224, 121.446");
  await expect(pin).toHaveAccessibleName(/^31\.224, 121\.446$/);
  await pin.click();
  await expect(renameOnCard(page)).toBeVisible();
  await expectAmapLink(openInMaps(mapArea(page)), alley);
  await expectBeside(openInMaps(mapArea(page)), renameOnCard(page));
  await expectSameLook(openInMaps(mapArea(page)), renameOnCard(page));
});

// "Like 'Rename' it is not offered ... while a log's edit form is open." On a phone the form is a
// sheet over the map, so the pin card cannot be reached while it is open.
test("the pin card does not offer 'Open in maps' while a log's edit form is open", async ({ page }) => {
  test.skip(onPhone(), "on a phone the edit form covers the map, so no pin card can be opened");
  await openShanghai(page);
  await openTodo(page);
  await typeANameIn(alleyRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();

  await pinStarting(page, "31.208, 121.464, 2 visits").click();
  await expect(mapArea(page).getByRole("list").getByRole("button")).toHaveCount(2);
  await expect(renameOnCard(page)).toHaveCount(0);
  await expect(openInMaps(mapArea(page))).toHaveCount(0);
});

// ---- The row's buttons ("Dealing with the to-do list": a row's buttons on a line of their own under
// its photos and words, each with its words on one line). Phones as narrow as 360 and 390 px, where
// the user saw "Open in / maps" and "Type a / name" beside the photos; and the desktop's panel.

for (const width of [360, 390]) {
  test(`at ${String(width)} px, each Name places row has its buttons on their own line, each on one line`, async ({ page }) => {
    test.skip(!onPhone(), "a phone's width");
    await page.setViewportSize({ width, height: 800 });
    await openShanghai(page);
    await openTodo(page);
    for (const row of [laneRow(page), cornerRow(page), alleyRow(page)]) {
      await expectButtonsOnOwnLine(row, ["Open in maps", "Type a name"]);
      await expectBeside(openInMaps(row), typeANameIn(row));
    }
    await shot(page, `open-in-maps-todo-${String(width)}.png`);
  });
}

test("on a desktop, each Name places row has its buttons on their own line, each on one line", async ({ page }) => {
  test.skip(onPhone(), "the desktop's panel");
  await openShanghai(page);
  await openTodo(page);
  for (const row of [laneRow(page), cornerRow(page), alleyRow(page)]) {
    await expectButtonsOnOwnLine(row, ["Open in maps", "Type a name"]);
  }
});

// The demo's place with no name, a back street in Nara, lies under Tōdai-ji's marker from the whole
// trip, which is drawn above place pins (spec/features/map.md, "Groups on the map"): zoomed in
// until its pin is its own to tap.
test("the demo's pin card of its place with no name does not offer 'Open in maps'", async ({ page }) => {
  // Zooming in one wheel notch at a time, each left to settle, takes about 18 s on a phone-sized
  // page even on a fast machine, too close to the 30 s default on a busy CI runner.
  test.slow();
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  const current = mapArea(page).locator('button[aria-current="location"]');
  await expect(async () => {
    await makeCurrent(page, "back-street");
    await expect(current).toHaveAttribute("aria-label", /^34\.684, 135\.830/, { timeout: 1000 });
  }).toPass();
  const name = ((await current.getAttribute("aria-label")) ?? "").replace(/, \d+ visits$/, "");
  const tappable = () => current.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === el;
  });
  await zoomInAt(page, name, tappable);
  await current.click();
  await expect(mapArea(page).getByText(name, { exact: true })).toBeVisible();
  await expect(openInMaps(mapArea(page))).toHaveCount(0);
});
