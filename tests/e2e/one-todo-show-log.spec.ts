import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, openAddPlace, panel, releaseWrites } from "./add-place-helpers";
import { type StoredTripJson } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { estimatedPlace, nameInBox, openEdit, openTodo, renameStep, save, saveButton, timeMayBeWrong, todoButton, todoHeading, utc } from "./edit-helpers";
import { addControl, fixturePaths, importFiles } from "./import-helpers";
import { makeCurrent, mapArea, pin, pinCard } from "./map-helpers";
import { menuItem, mergeButton, tripMenu } from "./merge-helpers";
import { placeRows } from "./poi-helpers";
import { garden, lane, laneName, showTrip, tripHeading, listHeading, sheet, openShowTrip, openFromList, escapeRe, showButton, wordsOf, rowIn, noPlaceRow, newerRow, laneRow, expectList, expectShown, showNewer } from "./todo-show-log-shared";

// From a to-do row, show its log in the trip:
// - spec/features/photo-import.md, "After import", "A to-do list": tapping a row's words (its
//   day, time, reason and place, not its photos or its buttons) closes the list and makes the
//   row's log current; the map moves to it as when a card is chosen, or stays where it is for a log
//   with no point; its card is in view, on a phone in the middle of the row, with focus on it; no
//   sheet opens. Which log: a log's row that log; "Name places" its first visit; "Places to find"
//   its first log; "Camera clock may be wrong" the log of the camera's first photo. The target is
//   named "Show <title> on the map", "Show <title> in the trip" for a log with no point, and
//   "Show <camera>'s first log on the map" for a camera; the words stay readable as words.
// - photo-import.md, "Dealing with the to-do list": showing is offered in the read-only view and
//   the demo, never waits for work running, and waits only while a point is picked for the list.
// - spec/features/timeline.md, "Layout": the list closes but keeps its step under everything
//   opened from there; back returns to the list as it was (scroll, focus on the row's words, or on
//   the heading when the row has left); "To do" reopens it in the same step; the step goes when
//   nothing is left, when an import starts, when "Add a place" opens; the list's back arrow forgets
//   the scroll; nothing the trip offers waits meanwhile. "Following the map": a row's log stays
//   current even when its card cannot reach the middle. "Read-only view": the demo too.
// - spec/features/map.md, "Map and timeline together": the log made current from a row pans the
//   map to its place; the list opening closes a pin's card.
//
// What the screens are expected to offer: each row's words are covered by a button named as above
// (`showButton`), separate from the row's photos ("Show the N photos") and its own buttons.
test.use({ timezoneId: "Asia/Taipei" });

/** A trip whose list holds only the lane, at one visit, and, with `more`, a log with no place. */
function shortTrip(more: boolean): StoredTripJson {
  const keep = new Set(["noon", "lane-1", ...(more ? ["np-1"] : [])]);
  return {
    ...showTrip,
    trip: { ...showTrip.trip, id: more ? "taipei-two-left" : "taipei-one-left" },
    places: [garden, lane],
    logs: showTrip.logs.filter((l) => keep.has((l as { id: string }).id)),
    photos: showTrip.photos.filter((p) => keep.has(p.logId)),
  };
}
const scroller = (page: Page) => page.locator(".todo-groups");
const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);

/** Scrolls the list so the row is in its middle; returns the list's scroll position. */
async function scrollToRow(page: Page, row: Locator): Promise<number> {
  await row.evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await page.waitForTimeout(300);
  const top = await scrollTop(page);
  expect(top, "the list is scrolled down to the row").toBeGreaterThan(100);
  return top;
}

async function expectBareTrip(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await expect(tripHeading(page, trip)).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(sheet(page)).toHaveCount(0);
}

async function expectTripList(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page, trip)).toHaveCount(0);
}

// ---- Back (timeline.md, "Layout")

test("back returns to the list where it was, with focus on the row; then closes the list; then leaves the trip", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  const top = await scrollToRow(page, newerRow(page));
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");

  await page.goBack();
  await expectList(page);
  await expect.poll(() => scrollTop(page), { message: "the list is scrolled where it was" }).toBeCloseTo(top, -1);
  await expect(showButton(newerRow(page))).toBeFocused();

  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

// map.md, "Map and timeline together": the list opening closes a pin's card.
test("To do reopens the list where it was, closing a pin's card; one back then closes it, the next leaves the trip", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  const top = await scrollToRow(page, newerRow(page));
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");
  await pin(page, "Garden, 2 visits").click();
  await expect(pinCard(page, "Garden")).toBeVisible();

  await todoButton(page).click();
  await expectList(page);
  await expect(pinCard(page, "Garden")).toHaveCount(0);
  await expect.poll(() => scrollTop(page), { message: "the list is scrolled where it was" }).toBeCloseTo(top, -1);

  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

test("closed with its back arrow, the list next opens at the top", async ({ page }) => {
  await openShowTrip(page);
  await openTodo(page);
  await scrollToRow(page, newerRow(page));
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");
  await page.goBack();
  await expectList(page);

  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await openTodo(page);
  await expect.poll(() => scrollTop(page)).toBe(0);
});

// ---- When the list's step goes (timeline.md, "Layout")

/** Names the lane from the shown log's edit form, then closes a phone's sheet left open. */
async function nameLaneFromItsLog(page: Page): Promise<void> {
  const form = await openEdit(page, "lane-1", laneName);
  await nameInBox(form, "Lane noodles");
  await save(form);
  if ((await sheet(page).count()) > 0) await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
}

test("dealing with the last item while the log is shown drops the list's step: back leaves the trip", async ({ page }) => {
  const trip = shortTrip(false);
  await openFromList(page, trip);
  await openTodo(page);
  await (await wordsOf(laneRow(page))).click();
  await expectShown(page, "lane-1", new RegExp(`^${escapeRe(laneName)}`));

  await nameLaneFromItsLog(page);
  await expect(todoButton(page)).toHaveCount(0);

  await page.goBack();
  await expectTripList(page, trip);
});

test("dealing with the shown row's own item, others left, back returns to the list with focus on its heading", async ({ page }) => {
  const trip = shortTrip(true);
  await openFromList(page, trip);
  await openTodo(page);
  await (await wordsOf(laneRow(page))).click();
  await expectShown(page, "lane-1", new RegExp(`^${escapeRe(laneName)}`));

  await nameLaneFromItsLog(page);

  await page.goBack();
  await expectList(page);
  await expect(laneRow(page)).toHaveCount(0);
  await expect(noPlaceRow(page, "14:00")).toBeVisible();
  await expect(todoHeading(page)).toBeFocused();
});

test("opening Add a place while the log is shown drops the list's step", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");

  await openAddPlace(page);
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveCount(0);

  await page.goBack();
  await expectTripList(page);
});

test("starting an import while the log is shown drops the list's step", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");

  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await expectTripList(page);
});

// ---- Nothing waits, and showing waits only for a point being picked

test("while the list's step is kept, adding and choosing logs work as on the bare trip", async ({ page }) => {
  await openShowTrip(page);
  await openTodo(page);
  await (await wordsOf(rowIn(estimatedPlace(page), "08:00"))).click();
  await expectShown(page, "first", "Temple");

  await expect(addControl(page)).toBeVisible();
  await expect(addControl(page)).toBeEnabled();
  await startChoosingAt(page, "noon");
});

// photo-import.md, "Dealing with the to-do list": showing a log never waits for work running.
test("work running leaves the row's words to be tapped", async ({ page }) => {
  await installWriteGate(page);
  await openShowTrip(page);
  await openTodo(page);
  await expect(noPlaceRow(page, "14:00").getByRole("button", { name: "Give it a place", exact: true })).toBeEnabled();

  await holdWrites(page);
  await rowIn(timeMayBeWrong(page), "20:00").getByRole("button", { name: "Time is right", exact: true }).click();
  // Work is running: the list's fixes wait.
  await expect(noPlaceRow(page, "14:00").getByRole("button", { name: "Give it a place", exact: true })).toBeDisabled();

  const target = await wordsOf(noPlaceRow(page, "14:10"));
  await expect(target).toBeEnabled();
  await target.click();
  await expectShown(page, "np-2", null);
  await releaseWrites(page);
});

// ---- The demo (timeline.md, "Read-only view"; tests/demo-trip.ts: the back street, unnamed, at 15:50)

test("the demo's rows show their log, back returns to the list, and back on the list stays in the demo", async ({ page }) => {
  await page.goto("/");
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  const row = placeRows(page).filter({ hasText: "15:50" });
  await expect(await wordsOf(row)).toHaveAccessibleName(/^Show .+ on the map$/);

  await (await wordsOf(row)).click();
  await expectShown(page, "back-street", /^\d+\.\d{3}, \d+\.\d{3}/);

  await page.goBack();
  await expectList(page);
  await expect(showButton(row)).toBeFocused();

  await page.goBack();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Japan & Hawaii" })).toBeVisible();
  expect(new URL(page.url()).search).toBe("?demo");
});

const renameTripDialog = (page: Page) => page.getByRole("dialog", { name: "Rename trip", exact: true });
const historyResult = (page: Page) => page.getByRole("dialog", { name: "Location history", exact: true });
/** A made-up GPX track around the no-place logs of the afternoon, between the temple and the garden. */
const afternoonTrack = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Taipei afternoon</name><trkseg>
${["13:50", "14:25", "15:20"].map((t) => `    <trkpt lat="25.05" lon="121.52"><time>${utc(t)}</time></trkpt>`).join("\n")}
  </trkseg></trk>
</gpx>
`;

// "The step goes ... when a location history import starts"; "Only then ... is the scroll position
// forgotten, so the list opens next at the top".
test("a location history import started while the log is shown drops the list's step and forgets its scroll", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await scrollToRow(page, newerRow(page));
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");

  const picker = page.waitForEvent("filechooser");
  await tripMenu(page).click();
  await menuItem(page, "Import location history").click();
  await (await picker).setFiles({ name: "afternoon.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(afternoonTrack) });
  await expect(historyResult(page)).toBeVisible();
  await historyResult(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(historyResult(page)).toHaveCount(0);
  await expect(todoHeading(page)).toHaveCount(0);

  await todoButton(page).click();
  await expect(todoHeading(page)).toBeVisible();
  await expect.poll(() => scrollTop(page), { message: "the list opens at the top" }).toBe(0);
  await page.goBack();
  await expectBareTrip(page);
  await page.goBack();
  await expectTripList(page);
});

test("opening Rename trip while the log is shown drops the list's step", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  await tripMenu(page).click();
  await menuItem(page, "Rename trip").click();
  await expect(renameTripDialog(page)).toBeVisible();
  await renameTripDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(renameTripDialog(page)).toHaveCount(0);

  await page.goBack();
  await expectTripList(page);
});

test("renaming a place from its pin's card while the log is shown drops the list's step", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  await pin(page, "Garden, 2 visits").click();
  await expect(pinCard(page, "Garden")).toBeVisible();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await expect(renameStep(page)).toBeVisible();
  await renameStep(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(renameStep(page)).toHaveCount(0);

  await page.goBack();
  await expectTripList(page);
});

// "Only then, or when the list is closed ... back on the list itself, is the scroll position forgotten".
test("back on the list itself, after returning to it, closes it, and it next opens at the top", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  const top = await scrollToRow(page, newerRow(page));
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");
  await page.goBack();
  await expectList(page);
  await expect.poll(() => scrollTop(page)).toBeCloseTo(top, -1);

  await page.goBack();
  await expectBareTrip(page);
  await openTodo(page);
  await expect.poll(() => scrollTop(page), { message: "the list opens at the top" }).toBe(0);
});

test("over the shown log, back ends choosing logs first, then returns to the list", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  await startChoosingAt(page, "newer");
  await expect(mergeButton(page)).toBeVisible();

  await page.goBack();
  await expect(mergeButton(page)).toHaveCount(0);
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await expectList(page);
  await expect(showButton(newerRow(page))).toBeFocused();
});

// "The step lasts however far the user goes in the trip meanwhile".
test("after another log is made current, back still returns to the list with focus on the row", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  await makeCurrent(page, "first");
  await expect(pin(page, "Temple")).toHaveAttribute("aria-current", "location");
  await makeCurrent(page, "last");
  await expect(pin(page, "Harbour")).toHaveAttribute("aria-current", "location");

  await page.goBack();
  await expectList(page);
  await expect(showButton(newerRow(page))).toBeFocused();
});

// "The list keeps its scroll the same way when back returns to it from what it opened in its
// place, such as an edit form."
test("back from the form Edit time opened on a lower row returns to the list where it was", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  const row = rowIn(timeMayBeWrong(page), "20:00");
  const top = await scrollToRow(page, row);
  await row.getByRole("button", { name: "Edit time", exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(saveButton(page.locator("body"))).toBeVisible();

  await page.goBack();
  await expectList(page);
  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect.poll(() => scrollTop(page), { message: "the list is scrolled where it was" }).toBeCloseTo(top, -1);
});
