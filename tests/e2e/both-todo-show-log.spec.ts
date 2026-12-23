import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, openAddPlace, panel, releaseWrites } from "./add-place-helpers";
import { logById, mainPhoto, storeTrip, type StoredTripJson } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { editButton, estimatedPlace, nameInBox, noPlace, onPhone, openEdit, openTodo, pickBar, pickPoint, chooser, renameStep, save, saveButton, shot, timeMayBeWrong, todoButton, todoHeading, utc } from "./edit-helpers";
import { addControl, fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";
import { expectInView, inView, makeCurrent, mapArea, pin, pinCard, settledCentre, zoomInAt } from "./map-helpers";
import { menuItem, mergeButton, tripMenu } from "./merge-helpers";
import { placeRows } from "./poi-helpers";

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

// ---- The trip: a day in Taipei, Thursday 1 October 2026, with a row in every group and a list
// long enough to scroll at both sizes.

const temple = { id: "temple", lat: 25.0333, lng: 121.5, name: "Temple", source: "search" };
const garden = { id: "garden", lat: 25.0667, lng: 121.5, name: "Garden", source: "search" };
const harbour = { id: "harbour", lat: 25.13, lng: 121.74, name: "Harbour", source: "search" };
const lane = { id: "lane", lat: 25.04, lng: 121.51, source: "inferred" };
const laneName = "25.040, 121.510";

const at = (hhmm: string) => ({ instant: utc(hhmm), zone: "+08:00", zoneSource: "metadata" });
const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng });
const absent = { kind: "absent" };
let hashes = 0;
const photo = (id: string, logId: string, hhmm: string, coords: object, fields: object = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "5").padEnd(64, "c"), time: at(hhmm), timeSource: "metadata", coords, ...fields };
};
const log = (id: string, hhmm: string, fields: object = {}) => ({ id, time: at(hhmm), createdAt: utc("07:00"), ...fields });
const noPlaceTimes = ["14:00", "14:10", "14:20", "14:30", "14:40", "14:50", "15:00", "15:10"];

/**
 * - first, Temple, 08:00: the trip's first log, one photo estimated ("Estimated place");
 * - lane-1 09:00 and lane-2 13:00 at an unnamed point ("Name places", two visits);
 * - noon, Garden, 12:00: nothing to do;
 * - np-1 … np-8, 14:00 – 15:10, no place ("No place");
 * - both, 16:00, no place and a time from the file: on the list for two reasons;
 * - newer, Garden, 17:00, a reason a newer app wrote (the plain "To do" group);
 * - dumplings-1 18:00 and dumplings-2 18:30, "Dumpling shop" to find ("Places to find");
 * - last, Harbour, 20:00, about 25 km north-east, a time from the file ("Time may be wrong"):
 *   the trip's last log.
 */
const showTrip: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "taipei-show", name: "Taipei rows", homeZone: "Asia/Taipei" },
  places: [temple, garden, harbour, lane],
  logs: [
    log("first", "08:00", { placeId: "temple" }),
    log("lane-1", "09:00", { placeId: "lane" }),
    log("noon", "12:00", { placeId: "garden" }),
    log("lane-2", "13:00", { placeId: "lane" }),
    ...noPlaceTimes.map((t, i) => log(`np-${String(i + 1)}`, t, { todo: ["no-place"] })),
    log("both", "16:00", { todo: ["no-place", "time-from-file"] }),
    log("newer", "17:00", { placeId: "garden", todo: ["checked-by-a-newer-app"] }),
    log("dumplings-1", "18:00", { toFind: { name: "Dumpling shop" } }),
    log("dumplings-2", "18:30", { toFind: { name: "Dumpling shop" } }),
    log("last", "20:00", { placeId: "harbour", todo: ["time-from-file"] }),
  ],
  photos: [
    photo("f1", "first", "08:00", present(temple)),
    photo("f2", "first", "08:05", absent, { estimated: "neighbours" }),
    photo("a1", "lane-1", "09:00", present(lane)),
    photo("g1", "noon", "12:00", present(garden)),
    photo("a2", "lane-2", "13:00", present(lane)),
    ...noPlaceTimes.map((t, i) => photo(`n${String(i + 1)}`, `np-${String(i + 1)}`, t, absent)),
    photo("b1", "both", "16:00", absent, { timeSource: "file" }),
    photo("w1", "newer", "17:00", present(garden)),
    photo("d1", "dumplings-1", "18:00", absent),
    photo("h1", "last", "20:00", present(harbour), { timeSource: "file" }),
  ],
};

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

const tripHeading = (page: Page, trip: StoredTripJson = showTrip) => page.getByRole("heading", { name: trip.trip.name, exact: true });
const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });
const sheet = (page: Page) => page.locator(".sheet");
const copiesOf = (trip: StoredTripJson) => Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"]));

async function openShowTrip(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await storeTrip(page, trip, copiesOf(trip));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
async function openFromList(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await openShowTrip(page, trip);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: trip.trip.name }).getByText(trip.trip.name, { exact: true }).click();
  await expect(tripHeading(page, trip)).toBeVisible();
}

// ---- The list and its rows

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The button over a row's words: "Show Temple on the map", "Show Note in the trip". */
const showButton = (row: Locator) => row.getByRole("button", { name: /^Show .+ (on the map|in the trip)$/ });
/** The row is on the list, then the button over its words. */
async function wordsOf(row: Locator): Promise<Locator> {
  await expect(row, "the row is on the list").toHaveCount(1);
  return showButton(row);
}
const groupOf = (page: Page, heading: RegExp) => page.getByRole("heading", { name: heading }).locator("xpath=ancestor::*[.//li][1]");
const plainTodo = (page: Page) => groupOf(page, /^To do · \d+$/);
const placesToFind = (page: Page) => groupOf(page, /^Places to find · \d+$/);
const cameraGroup = (page: Page) => groupOf(page, /^Camera clock may be wrong( · \d+)?$/);
const rowIn = (group: Locator, text: string) => group.getByRole("listitem").filter({ hasText: text });
const noPlaceRow = (page: Page, hhmm: string) => rowIn(noPlace(page), hhmm);
const newerRow = (page: Page) => rowIn(plainTodo(page), "17:00");
const laneRow = (page: Page) => placeRows(page).filter({ hasText: laneName });
const scroller = (page: Page) => page.locator(".todo-groups");
const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);
const photosButton = (row: Locator) => row.getByRole("button", { name: /^Show the (\d+ photos|photo)$/ });
const anyViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));

/** Scrolls the list so the row is in its middle; returns the list's scroll position. */
async function scrollToRow(page: Page, row: Locator): Promise<number> {
  await row.evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await page.waitForTimeout(300);
  const top = await scrollTop(page);
  expect(top, "the list is scrolled down to the row").toBeGreaterThan(100);
  return top;
}

/** The list is showing, with nothing open in front of it. */
async function expectList(page: Page): Promise<void> {
  await expect(todoHeading(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(anyViewer(page)).toHaveCount(0);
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

// ---- The log shown

const pinNamed = (page: Page, name: string | RegExp) => (typeof name === "string" ? pin(page, name) : mapArea(page).getByRole("button", { name }));

/** Whether the card is current as a phone shows it: the middle card of the row, or at its end as near as it gets. */
async function offMiddle(page: Page, card: Locator): Promise<number> {
  const row = page.getByRole("region", { name: "Logs by day" });
  const [c, r] = [await card.boundingBox(), await row.boundingBox()];
  if (!c || !r) return Infinity;
  const offCentre = Math.abs(c.x + c.width / 2 - (r.x + r.width / 2));
  const end = await row.evaluate((el) => el.scrollLeft <= 1 || el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  return end && c.x >= r.x && c.x + c.width <= r.x + r.width ? 0 : offCentre / c.width;
}

/**
 * The list has closed and the log is current as a card chosen in the timeline would be
 * (spec/features/timeline.md, "Following the map"): its pin holds the halo (none for a log with
 * no point), its card is in view, on a desktop marked current, on a phone the middle card of the
 * row as far as it scrolls, with focus on it, and no sheet open. It still holds once the row has
 * stopped scrolling.
 */
async function expectShown(page: Page, logId: string, pinName: string | RegExp | null): Promise<void> {
  const card = logById(page, logId);
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(card).toBeInViewport();
  for (let pass = 0; pass < 2; pass++) {
    if (pinName === null) await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
    else await expect(pinNamed(page, pinName)).toHaveAttribute("aria-current", "location");
    if (onPhone()) await expect.poll(() => offMiddle(page, card), { message: `${logId}'s card is the middle one` }).toBeLessThan(0.5);
    else await expect(card).toHaveAttribute("aria-current", "true");
    // Long enough for the row's smooth scroll to end and any late scroll event to arrive.
    if (pass === 0) await page.waitForTimeout(1500);
  }
  await expect(sheet(page)).toHaveCount(0);
  await expect.poll(() => card.evaluate((el) => el.contains(document.activeElement)), { message: "focus is on the log's card" }).toBe(true);
}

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
  if (onPhone() && (await sheet(page).count()) > 0) await page.goBack();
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

// ---- More of the list's step (timeline.md, "Layout")

/** The list, shown from a row's words: "newer", the plain To do row, its log shown. */
async function showNewer(page: Page): Promise<void> {
  await openTodo(page);
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");
}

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
