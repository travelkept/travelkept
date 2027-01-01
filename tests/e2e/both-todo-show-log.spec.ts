import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, mainPhoto, type StoredTripJson } from "./card-helpers";
import { editButton, estimatedPlace, noPlace, onPhone, openTodo, pickBar, pickPoint, chooser, saveButton, shot, timeMayBeWrong, todoHeading } from "./edit-helpers";
import { fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";
import { expectInView, inView, makeCurrent, offCentre, pin, pinCard, settledCentre, untilStill, zoomInAt } from "./map-helpers";
import { menuItem, tripMenu } from "./merge-helpers";
import { laneName, sheet, openShowTrip, openFromList, escapeRe, showButton, wordsOf, groupOf, rowIn, noPlaceRow, newerRow, laneRow, anyViewer, expectList, pinNamed, expectShown, showNewer } from "./todo-show-log-shared";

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
const placesToFind = (page: Page) => groupOf(page, /^Places to find · \d+$/);
const cameraGroup = (page: Page) => groupOf(page, /^Camera clock may be wrong( · \d+)?$/);
const photosButton = (row: Locator) => row.getByRole("button", { name: /^Show the (\d+ photos|photo)$/ });

// ---- Which log each group's row shows

test("a No place row shows its log in the trip and leaves the map where it is", async ({ page }) => {
  await openShowTrip(page);
  await makeCurrent(page, "noon");
  await expect(pin(page, "Garden, 2 visits")).toHaveAttribute("aria-current", "location");
  const before = await settledCentre(pin(page, "Temple"));
  await openTodo(page);

  const target = await wordsOf(noPlaceRow(page, "14:20"));
  await expect(target).toHaveAccessibleName("Show Note in the trip");
  await target.click();

  await expectShown(page, "np-3", null);
  const after = await settledCentre(pin(page, "Temple"));
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
});

// map.md, "Map and timeline together": "A place far off screen is reached with a flight"; the
// marker of the current log stands out.
test("a Time may be wrong row moves the map to its place off screen and highlights it", async ({ page }) => {
  test.slow();
  await openShowTrip(page);
  await makeCurrent(page, "noon");
  await zoomInAt(page, "Garden, 2 visits", async () => !(await inView(page, "Harbour")));
  await openTodo(page);
  await expect(await wordsOf(noPlaceRow(page, "14:00"))).toBeVisible();
  await shot(page, "todo-show-list.png");

  const target = await wordsOf(rowIn(timeMayBeWrong(page), "20:00"));
  await expect(target).toHaveAccessibleName("Show Harbour on the map");
  await target.click();
  await shot(page, "todo-show-log.png");

  await expectShown(page, "last", "Harbour");
  await expectInView(page, "Harbour");
  await expect(pin(page, "Garden, 2 visits")).not.toHaveAttribute("aria-current", "location");
});

// timeline.md, "Following the map": it stays current while the row of cards scrolls to it, even
// when it cannot reach the middle. "first" is the trip's first log.
test("an Estimated place row shows its log, which stays current at the start of the row", async ({ page }) => {
  await openShowTrip(page);
  await makeCurrent(page, "noon");
  await expect(pin(page, "Garden, 2 visits")).toHaveAttribute("aria-current", "location");
  await openTodo(page);

  const target = await wordsOf(rowIn(estimatedPlace(page), "08:00"));
  await expect(target).toHaveAccessibleName("Show Temple on the map");
  await target.click();

  await expectShown(page, "first", "Temple");
});

// map.md, "Map and timeline together": a log made current from a row of the to-do list pans the
// map to put its place at the centre of the map's visible area, also a place already in view (the
// user's decision, January 2027).
test("a row whose place is already in view pans the map to put it at the centre", async ({ page }) => {
  await openShowTrip(page);
  await makeCurrent(page, "noon");
  await expect(pin(page, "Garden, 2 visits")).toHaveAttribute("aria-current", "location");
  await untilStill(page);
  await expectInView(page, "Temple");
  expect(await offCentre(page, pin(page, "Temple")), "how far the Temple starts from the centre").toBeGreaterThan(30);
  await openTodo(page);

  await (await wordsOf(rowIn(estimatedPlace(page), "08:00"))).click();

  await expectShown(page, "first", "Temple");
  expect(await offCentre(page, pin(page, "Temple")), "how far the Temple ends from the centre").toBeLessThan(4);
});

test("a row in the plain To do group, for a reason a newer app wrote, shows its log", async ({ page }) => {
  await openShowTrip(page);
  await openTodo(page);

  const target = await wordsOf(newerRow(page));
  await expect(target).toHaveAccessibleName("Show Garden on the map");
  await target.click();

  await expectShown(page, "newer", "Garden, 2 visits");
});

test("a Name places row of two visits shows the first visit", async ({ page }) => {
  await openShowTrip(page);
  await makeCurrent(page, "noon");
  await openTodo(page);

  const target = await wordsOf(laneRow(page));
  await expect(target).toHaveAccessibleName(`Show ${laneName} on the map`);
  await target.click();

  await expectShown(page, "lane-1", new RegExp(`^${escapeRe(laneName)}`));
});

test("a Places to find row shows its first log, in the trip", async ({ page }) => {
  await openShowTrip(page);
  await openTodo(page);

  const target = await wordsOf(rowIn(placesToFind(page), "Dumpling shop").first());
  await expect(target).toHaveAccessibleName("Show Dumpling shop in the trip");
  await target.click();

  await expectShown(page, "dumplings-1", null);
});

// photo-import.md, "After import": a log on the list for two reasons shows in both groups.
test("a log listed for two reasons is shown from either of its rows", async ({ page }) => {
  await openShowTrip(page);
  for (const group of [noPlace, timeMayBeWrong]) {
    await openTodo(page);
    const target = await wordsOf(rowIn(group(page), "16:00"));
    await expect(target).toHaveAccessibleName("Show Note in the trip");
    await target.click();
    await expectShown(page, "both", null);
    await makeCurrent(page, "noon");
  }
});

// The clock fixtures of tests/e2e/both-camera-clock.spec.ts: a SONY ILCE-6000 one hour behind,
// its photos saying 10:11 - 10:23 on Saturday 3 October 2026, beside a phone's at spots C and D.
test("a camera's row shows the log of the camera's first photo", async ({ page }) => {
  const camera = "SONY ILCE-6000";
  const phoneFiles = ["c-0945", "c-1005", "c-1029", "c-1045", "d-1100", "d-1114", "d-1120", "d-1135"].map((f) => `clock-phone-${f}.jpg`);
  const sonyFiles = ["1011", "1014", "1017", "1020", "1023"].map((f) => `clock-sony-${f}.jpg`);
  const clockTrip: StoredTripJson = {
    schemaVersion: 1,
    trip: { id: "taipei-clocks", name: "Taipei clocks", homeZone: "Asia/Taipei" },
    places: [
      { id: "temple", lat: spots.C.lat, lng: spots.C.lng, name: "Longshan Temple", source: "search" },
      { id: "garden", lat: spots.D.lat, lng: spots.D.lng, name: "Botanical Garden", source: "search" },
    ],
    logs: [],
    photos: [],
  };
  await openShowTrip(page, clockTrip);
  await importFiles(page, fixturePaths([...phoneFiles, ...sonyFiles]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();

  const saved = (await savedTrip(page)).tripJson as unknown as { photos: { logId: string; camera?: string; time: { instant: string } }[] };
  const firstShot = saved.photos.filter((p) => p.camera === camera).sort((a, b) => a.time.instant.localeCompare(b.time.instant))[0];
  if (!firstShot) throw new Error("the import did not make the expected logs");
  // Another log current first: the garden's, by its pin, which also opens its card.
  await pinNamed(page, /^Botanical Garden/).click();
  await expect(pinNamed(page, /^Botanical Garden/)).toHaveAttribute("aria-current", "location");

  await openTodo(page);
  const target = await wordsOf(rowIn(cameraGroup(page), camera));
  await expect(target).toHaveAccessibleName(`Show ${camera}'s first log on the map`);
  await target.click();

  await expectShown(page, firstShot.logId, /^Longshan Temple/);
});

test("back closes what was opened over the shown log first, then returns to the list", async ({ page }) => {
  await openFromList(page);
  await openTodo(page);
  await (await wordsOf(rowIn(estimatedPlace(page), "08:00"))).click();
  await expectShown(page, "first", "Temple");

  if (onPhone()) {
    await logById(page, "first").click();
    await expect(sheet(page)).toBeVisible();
    await pin(page, "Temple").click();
    await expect(pinCard(page, "Temple")).toBeVisible();

    await page.goBack();
    await expect(pinCard(page, "Temple")).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);
  } else {
    await mainPhoto(logById(page, "first")).click();
    await expect(page.getByRole("dialog", { name: "Temple", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog", { name: "Temple", exact: true })).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);

    await pin(page, "Temple").click();
    await expect(pinCard(page, "Temple")).toBeVisible();
    await page.goBack();
    await expect(pinCard(page, "Temple")).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);
  }

  await page.goBack();
  await expectList(page);
  await expect(showButton(rowIn(estimatedPlace(page), "08:00"))).toBeFocused();
});

/** Whether a control cannot be used: disabled, marked so, or inside an inert part of the page. */
const waits = (el: Locator) =>
  el.evaluate((e) => (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true" || e.closest("[inert]") !== null);

test("while a point is picked for a row, the rows' words wait", async ({ page }) => {
  test.skip(onPhone(), "On a phone the map takes the list's place while a point is picked");
  await openShowTrip(page);
  await openTodo(page);
  await noPlaceRow(page, "14:00").getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();

  for (const hhmm of ["14:00", "14:10"]) {
    const target = await wordsOf(noPlaceRow(page, hhmm));
    await expect(target).toHaveCount(1);
    await expect.poll(() => waits(target), { message: `the ${hhmm} row's words wait` }).toBe(true);
  }
  await expect(todoHeading(page)).toBeVisible();
});

// ---- The rest of the row is as before

test("a row's photos still open the viewer, its buttons do their own thing, and its words read as words", async ({ page }) => {
  await openShowTrip(page);
  await openTodo(page);

  const row = noPlaceRow(page, "14:00");
  await photosButton(row).click();
  await expect(anyViewer(page)).toBeVisible();
  await anyViewer(page).getByRole("button", { name: "Close", exact: true }).click();
  await expectList(page);

  await row.getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  await expectList(page);

  // The words are not swallowed into the button's name: they read as text of their own.
  const find = rowIn(placesToFind(page), "Dumpling shop").first();
  await expect(find.getByText("Dumpling shop", { exact: true })).toBeVisible();
  await expect(find.getByText("No point on the map", { exact: true })).toBeVisible();
  await expect(laneRow(page).getByText(laneName, { exact: true })).toBeVisible();
  await expect(await wordsOf(find)).toHaveAccessibleName("Show Dumpling shop in the trip");
});

// timeline.md, "Layout": an open edit form closes on back before a phone's sheet, and both before
// the list's step.
test("over the shown log, back closes its edit form first, then returns to the list", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  if (onPhone()) await logById(page, "newer").click();
  const where = onPhone() ? sheet(page) : logById(page, "newer");
  await editButton(where).click();
  await expect(saveButton(where)).toBeVisible();

  await page.goBack();
  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(todoHeading(page)).toHaveCount(0);
  if (onPhone()) {
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);
  }

  await page.goBack();
  await expectList(page);
  await expect(showButton(newerRow(page))).toBeFocused();
});

// "Nothing the trip offers waits while the list's step is kept: ... the trip menu".
test("while the list's step is kept, the trip menu opens with Rename trip offered", async ({ page }) => {
  await openFromList(page);
  await showNewer(page);

  await tripMenu(page).click();
  await expect(menuItem(page, "Rename trip")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(menuItem(page, "Rename trip")).toBeHidden();

  // Opening the menu is not opening a dialog: the step is still there.
  await page.goBack();
  await expectList(page);
});
