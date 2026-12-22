import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { dropFiles, dropOverlay } from "./drop-helpers";
import { estimatedPlace, onPhone, openEditTrip, openTodo, shot, timeMayBeWrong, todoButton, todoHeading, type EditTrip } from "./edit-helpers";
import { fixturePaths, importFiles, spots } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { busyFailure, expectAsks, namePlaces, placeRows, poiFromStart, setPoi, type Candidate } from "./poi-helpers";
import { swipe } from "./touch-helpers";

// A to-do row's photos open the photo viewer, and what a "Name places" row says of its visits:
// - spec/features/photo-import.md, "After import" ("Tapping a row's photos opens the photo viewer
//   on them, the ones its tiles stand for, in time order, from the first"; a "Name places" row
//   covering several logs at its place shows all their photos as one run; a row without photos
//   has nothing to open) and "Dealing with the to-do list", "Name places" (first paragraph: "3
//   visits · 13 photos" and the visits' start times; neither line for one visit; the rule with
//   many cases is in src/ui/visit-lines.test.ts);
// - spec/features/timeline.md, "Layout": the phone's viewer bullet for the to-do list (the head's
//   time and position, the gestures, closing returns to the list with focus on the row's photos;
//   a row that leaves the list while the viewer is open: closing focuses the list's heading); the
//   desktop's (titled as the row is, the row's day and date under it, previous and next, focus
//   back on the row's photos); the back-layer paragraph (the viewer opened from a row's photos
//   closes back to the list);
// - spec/features/photo-import.md, "Choosing photos": a drop does nothing while the viewer is open.
//
// What the screens are expected to offer, by role and name: a row's photo mosaic is a button
// named "Show the N photos" ("Show the photo" for one). The viewer is the app's photo viewer (a
// dialog, `.viewer`, named by its title, its head's `.viewer-count` reading "14:20 · 1 / 3").
test.use({ timezoneId: "Asia/Shanghai" });

// ---- The trip: two days in Shanghai, December 2026

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const dec3 = "2026-12-03";
const dec4 = "2026-12-04";
const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}
const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };
const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
const yu: SavedPlace = { id: "yu", lat: 31.2272, lng: 121.4921, name: "Yu Garden", source: "search" };

let hashes = 0;
const photo = (id: string, logId: string, date: string, hhmm: string, fields: Record<string, unknown> = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "8").padEnd(64, "f"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
};
const present = (p: SavedPlace) => ({ coords: { kind: "present", lat: p.lat, lng: p.lng } });

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - the lane, unnamed, no candidates, owed no lookup: Thu 3 Dec 14:20 (photos 14:20, 14:25), Fri 4
 *   Dec 15:00 (one photo), and "Noodles on the lane", titled, Fri 12:00 (one photo), which does
 *   not count for its row. Its row: 2 visits, 3 photos;
 * - the corner, unnamed, with candidates: Thu 16:43 (one photo), Thu 18:10 (one photo), Fri 10:02
 *   (two photos). Its row: 3 visits, 4 photos;
 * - the alley, a point picked by hand and never named: Fri 11:10, one photo. One visit;
 * - The Bund: Thu 18:30, two photos whose times came from the file ("Time may be wrong");
 * - Yu Garden: Fri 13:00, three photos, the 13:05 and 13:10 ones estimated ("Estimated place");
 * - "Dumpling shop", a place to find, Fri 17:00, one photo; "Tea house", a place to find written
 *   by hand, Fri 19:00, no photos.
 */
function shanghaiTrip(overrides: { lane?: SavedPlace } = {}): StoredTripJson {
  const theLane = overrides.lane ?? lane;
  return {
    schemaVersion: 1,
    trip: { id: "shanghai-viewer", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
    places: [theLane, corner, alley, bund, yu],
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "corner-1", time: at(dec3, "16:43"), createdAt: stamp, placeId: "corner" },
      { id: "corner-2", time: at(dec3, "18:10"), createdAt: stamp, placeId: "corner" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund", todo: ["time-from-file"] },
      { id: "corner-3", time: at(dec4, "10:02"), createdAt: stamp, placeId: "corner" },
      { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
      { id: "lane-titled", time: at(dec4, "12:00"), createdAt: stamp, placeId: "lane", title: "Noodles on the lane" },
      { id: "yu-1", time: at(dec4, "13:00"), createdAt: stamp, placeId: "yu" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
      { id: "dumplings", time: at(dec4, "17:00"), createdAt: stamp, toFind: { name: "Dumpling shop", area: "Huangpu" } },
      { id: "tea", time: at(dec4, "19:00"), createdAt: stamp, toFind: { name: "Tea house" } },
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", present(lane)),
      photo("l2", "lane-1", dec3, "14:25", present(lane)),
      photo("c1", "corner-1", dec3, "16:43", present(corner)),
      photo("c2", "corner-2", dec3, "18:10", present(corner)),
      photo("b1", "bund-1", dec3, "18:30", { ...present(bund), timeSource: "file" }),
      photo("b2", "bund-1", dec3, "18:34", { ...present(bund), timeSource: "file" }),
      photo("c3", "corner-3", dec4, "10:02", present(corner)),
      photo("c4", "corner-3", dec4, "10:06", present(corner)),
      photo("a1", "alley-1", dec4, "11:10", present(alley)),
      photo("t1", "lane-titled", dec4, "12:00", present(lane)),
      photo("y1", "yu-1", dec4, "13:00", present(yu)),
      photo("y2", "yu-1", dec4, "13:05", { estimated: "neighbours" }),
      photo("y3", "yu-1", dec4, "13:10", { estimated: "neighbours" }),
      photo("l3", "lane-2", dec4, "15:00", present(lane)),
      photo("d1", "dumplings", dec4, "17:00"),
    ],
  };
}

async function openShanghai(page: Page, trip: StoredTripJson = shanghaiTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

// ---- What the screens offer

const photosButton = (row: Locator) => row.getByRole("button", { name: /^Show the (\d+ photos|photo)$/ });
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const laneRow = (page: Page) => rowAt(page, "14:20");
const cornerRow = (page: Page) => rowAt(page, "16:43");
const alleyRow = (page: Page) => rowAt(page, "11:10");
const timeRow = (page: Page) => timeMayBeWrong(page).getByRole("listitem").filter({ hasText: "18:30" });
const estimatedRow = (page: Page) => estimatedPlace(page).getByRole("listitem").filter({ hasText: "13:00" });
const findGroup = (page: Page) => page.getByRole("heading", { name: /^Places to find · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const findRow = (page: Page, name: string) => findGroup(page).getByRole("listitem").filter({ hasText: name });

const anyViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));
const count = (page: Page) => anyViewer(page).locator(".viewer-count");
const closeButton = (page: Page) => anyViewer(page).getByRole("button", { name: "Close", exact: true });
const previousButton = (page: Page) => anyViewer(page).getByRole("button", { name: /^Previous( photo)?$/ });
const nextButton = (page: Page) => anyViewer(page).getByRole("button", { name: /^Next( photo)?$/ });

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** A swipe across the middle of the viewer's stage by `dx`, `dy`. */
async function swipeStage(page: Page, dx: number, dy: number): Promise<void> {
  const b = await box(anyViewer(page).locator(".viewer-stage"));
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await swipe(page, { x: c.x - dx / 2, y: c.y - dy / 2 }, { x: c.x + dx / 2, y: c.y + dy / 2 }, { steps: 12, ms: 200 });
}

/** Moves to the next photo as each size does: a swipe left on a phone, Next on a desktop. */
async function nextPhoto(page: Page): Promise<void> {
  if (onPhone()) await swipeStage(page, -240, 0);
  else await nextButton(page).click();
}

/** Opens the viewer from a row's photos, and waits for its photo. */
async function openFrom(row: Locator): Promise<void> {
  const page = row.page();
  await expect(row).toBeVisible();
  await photosButton(row).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyViewer(page).locator(".viewer-stage .large-photo")).toBeVisible();
}

/** The list is showing, with no viewer over it. */
async function expectListAlone(page: Page): Promise<void> {
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
}

// ---- A "Name places" row's photos

test("a 'Name places' row's photos open the viewer on every counting visit's photos, in time order, from the first", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(laneRow(page)).toBeVisible();
  await expect(photosButton(laneRow(page))).toHaveAccessibleName("Show the 3 photos");

  await openFrom(laneRow(page));
  await expect(count(page)).toHaveText("14:20 · 1 / 3");
  await expect(anyViewer(page)).toHaveAttribute("aria-modal", "true");
  await shot(page, "todo-viewer-over-list.png");

  await nextPhoto(page);
  await expect(count(page)).toHaveText("14:25 · 2 / 3");
  await nextPhoto(page);
  // The next day's visit follows; the titled log at the lane, at 12:00, is not on the row.
  await expect(count(page)).toHaveText("15:00 · 3 / 3");
});

// timeline.md, "Layout": "closing it returns to the list, with focus on the row's photos".
test("closing the viewer returns to the list with focus on the row's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));

  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(laneRow(page))).toBeFocused();
});

// "Escape ... work as on a desktop": it closes the viewer, and only the viewer.
test("Escape closes only the viewer, leaving the list open with focus on the row's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(cornerRow(page));

  await page.keyboard.press("Escape");
  await expectListAlone(page);
  await expect(photosButton(cornerRow(page))).toBeFocused();
});

// timeline.md, "Layout", the back layers: "the photo viewer opened from a row's photos ... closes
// back to the list"; then back on the list shows the map.
test("back closes the viewer and leaves the list open; a second back closes the list", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));

  await page.goBack();
  await expectListAlone(page);

  await page.goBack();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
  await expect(anyViewer(page)).toHaveCount(0);
});

test("closing the viewer with Close leaves no step behind: one back then closes the list", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));
  await closeButton(page).click();
  await expectListAlone(page);

  await page.goBack();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
});

// timeline.md, "Layout", "On a phone": "its gestures are as here": swipes move, past the ends do
// nothing, swiping down closes it.
test("on a phone, swipes move through the row's photos and swiping down returns to the list", async ({ page }) => {
  test.skip(!onPhone(), "touch gestures are the phone's");
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));
  await expect(anyViewer(page).getByRole("button", { name: /^(Previous|Next)( photo)?$/ })).toHaveCount(0);

  await swipeStage(page, 240, 0);
  await expect(count(page), "nothing before the first").toHaveText("14:20 · 1 / 3");
  await swipeStage(page, -240, 0);
  await expect(count(page)).toHaveText("14:25 · 2 / 3");

  await swipeStage(page, 0, 320);
  await expectListAlone(page);
  await expect(photosButton(laneRow(page))).toBeFocused();
});

// timeline.md, "Layout", "On a desktop": "The previous and next buttons move through the row's
// photos"; the arrow keys too, as on a card's viewer.
test("on a desktop, previous, next and the arrow keys move through the row's photos", async ({ page }) => {
  test.skip(onPhone(), "the buttons are the desktop's");
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));

  await nextButton(page).click();
  await expect(count(page)).toHaveText("14:25 · 2 / 3");
  await page.keyboard.press("ArrowRight");
  await expect(count(page)).toHaveText("15:00 · 3 / 3");
  await page.keyboard.press("ArrowLeft");
  await expect(count(page)).toHaveText("14:25 · 2 / 3");
  await previousButton(page).click();
  await expect(count(page)).toHaveText("14:20 · 1 / 3");
});

// "in time order, from the first": the photos' time order, not the order of the logs they are in.
// The square's first visit was set by hand to 09:00, earlier than its photos (16:00, 16:05); its
// second visit, at 12:00, has a photo at 12:10, so the run starts in the second log.
test("a row's run of photos is in the photos' time order, whatever order its logs are in", async ({ page }) => {
  const square: SavedPlace = { id: "square", lat: 31.2001, lng: 121.5001, source: "inferred" };
  await openShanghai(page, {
    schemaVersion: 1,
    trip: { id: "shanghai-run-order", name: "Shanghai square", homeZone: "Asia/Shanghai" },
    places: [square],
    logs: [
      { id: "square-1", time: at(dec3, "09:00"), createdAt: stamp, placeId: "square" },
      { id: "square-2", time: at(dec3, "12:00"), createdAt: stamp, placeId: "square" },
    ],
    photos: [
      photo("s1", "square-1", dec3, "16:00", present(square)),
      photo("s2", "square-1", dec3, "16:05", present(square)),
      photo("s3", "square-2", dec3, "12:10", present(square)),
    ],
  });
  await openTodo(page);
  await expect(placeRows(page)).toHaveCount(1);
  const row = placeRows(page).first();
  await expect(photosButton(row)).toHaveAccessibleName("Show the 3 photos");

  await openFrom(row);
  await expect(count(page)).toHaveText("12:10 · 1 / 3");
  await nextPhoto(page);
  await expect(count(page)).toHaveText("16:00 · 2 / 3");
  await nextPhoto(page);
  await expect(count(page)).toHaveText("16:05 · 3 / 3");
});

// timeline.md, "Layout": closing the viewer opened from the to-do list returns to the list with
// focus on the row's photos at either size, so a width change while it is open changes neither its
// place in the run nor where closing it goes.
test("the row's viewer keeps its photo across a width change, and closing it focuses the row's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));
  await nextPhoto(page);
  await expect(count(page)).toHaveText("14:25 · 2 / 3");

  const startedOnPhone = onPhone();
  await page.setViewportSize(startedOnPhone ? { width: 1280, height: 800 } : { width: 412, height: 839 });
  // The viewer has taken the new width's form: a desktop's previous and next, a phone's none.
  if (startedOnPhone) await expect(nextButton(page)).toBeVisible();
  else await expect(nextButton(page)).toHaveCount(0);
  await expect(anyViewer(page)).toBeVisible();
  await expect(count(page)).toHaveText("14:25 · 2 / 3");

  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(laneRow(page))).toBeFocused();
});

// ---- Other rows

// "Estimated place": "its tiles showing those photos": the viewer opens on those, not the log's others.
test("an estimated row opens on its estimated photos only", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(estimatedRow(page)).toBeVisible();
  await expect(photosButton(estimatedRow(page))).toHaveAccessibleName("Show the 2 photos");

  await openFrom(estimatedRow(page));
  await expect(count(page)).toHaveText("13:05 · 1 / 2");
  await nextPhoto(page);
  await expect(count(page)).toHaveText("13:10 · 2 / 2");
  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(estimatedRow(page))).toBeFocused();
});

test("a 'Time may be wrong' row opens on its log's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(timeRow(page)).toBeVisible();
  await expect(photosButton(timeRow(page))).toHaveAccessibleName("Show the 2 photos");

  await openFrom(timeRow(page));
  await expect(count(page)).toHaveText("18:30 · 1 / 2");
  await nextPhoto(page);
  await expect(count(page)).toHaveText("18:34 · 2 / 2");
});

// "A row without photos has nothing to open."
test("a row with one photo offers 'Show the photo', and a row without photos has nothing to open", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(findRow(page, "Dumpling shop")).toBeVisible();
  await expect(photosButton(findRow(page, "Dumpling shop"))).toHaveAccessibleName("Show the photo");
  await expect(alleyRow(page)).toBeVisible();
  await expect(photosButton(alleyRow(page))).toHaveAccessibleName("Show the photo");
  await expect(findRow(page, "Tea house")).toBeVisible();
  await expect(photosButton(findRow(page, "Tea house"))).toHaveCount(0);

  await openFrom(findRow(page, "Dumpling shop"));
  await expect(count(page)).toHaveText("17:00 · 1 / 1");
});

// timeline.md, "Layout", "On a desktop": "titled as the row is: its place's name or coordinates for
// a place to name, the log's title for a log, the place to find's name for a place to find ...;
// under it the row's day and date". On a phone the title names the viewer for assistive technology.
test("the viewer is titled as its row is, with the row's day and date on a desktop", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  const cases: { row: (p: Page) => Locator; title: string; day: string }[] = [
    { row: laneRow, title: "31.208, 121.464", day: "Day 1 · Thu 3 Dec" },
    { row: timeRow, title: "The Bund", day: "Day 1 · Thu 3 Dec" },
    { row: estimatedRow, title: "Yu Garden", day: "Day 2 · Fri 4 Dec" },
    { row: (p) => findRow(p, "Dumpling shop"), title: "Dumpling shop", day: "Day 2 · Fri 4 Dec" },
  ];
  for (const c of cases) {
    await openFrom(c.row(page));
    await expect(anyViewer(page), c.title).toHaveAccessibleName(c.title);
    if (!onPhone()) await expect(anyViewer(page).locator(".viewer-head"), c.title).toContainText(c.day);
    await closeButton(page).click();
    await expectListAlone(page);
  }
});

// photo-import.md, "Choosing photos": a drop does nothing while the photo viewer is open.
test("a file dragged over the row's viewer shows no drop overlay and imports nothing", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));

  const cancelled = await dropFiles(page, anyViewer(page), ["gps-and-zone.jpg"]);
  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toHaveCount(0);
  await expect(count(page)).toHaveText("14:20 · 1 / 3");
});

// A lookup only offers what it finds (photo-import.md, "Placing photos"), so a row answered while
// its viewer is open stays on the list, and closing returns to its photos as at any other time.
test("when a lookup answers the row's place while the viewer is open, the viewer keeps its photos and closing it focuses the row's photos", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ lane: { ...lane, lookUp: true } }));
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(laneRow(page)).toContainText("Waiting");

  await openFrom(laneRow(page));
  await nextPhoto(page);
  await expect(count(page)).toHaveText("14:25 · 2 / 3");

  await setPoi(page, { otherwise: [tianzifang] });
  await page.clock.fastForward(61_000);
  await expectAsks(page, 2);
  await expect(laneRow(page)).toContainText("A place nearby");

  await expect(anyViewer(page)).toBeVisible();
  await expect(count(page)).toHaveText("14:25 · 2 / 3");
  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(laneRow(page))).toBeFocused();
});

// ---- What a "Name places" row says of its visits (photo-import.md, "Name places", first paragraph)

test("a row covering several visits says how many and when, and a row with one visit says neither", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 3", exact: true })).toBeVisible();

  await expect(cornerRow(page)).toContainText("3 visits · 4 photos");
  await expect(cornerRow(page)).toContainText("16:43, 18:10 · Fri 10:02");
  // The titled log at the lane does not count: two visits, not three.
  await expect(laneRow(page)).toContainText("2 visits · 3 photos");
  await expect(laneRow(page)).toContainText("14:20 · Fri 15:00");
  await expect(laneRow(page)).not.toContainText("12:00");

  await expect(alleyRow(page)).not.toContainText(/\bvisits?\b/);
  await expect(alleyRow(page)).not.toContainText(/\d+ photos?\b/);
  await cornerRow(page).scrollIntoViewIfNeeded();
  await shot(page, "todo-visit-lines.png");
});

// ---- The demo

// photo-import.md, "Dealing with the to-do list": the demo's list is for reading; opening photos
// changes nothing, so it opens there too. The demo's back street (tests/demo-trip.ts) has two
// photos at 15:50.
test("the demo's row photos open the viewer", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  const row = placeRows(page).filter({ hasText: "15:50" });
  await expect(row).toBeVisible();
  await expect(photosButton(row)).toHaveAccessibleName("Show the 2 photos");

  await openFrom(row);
  await expect(count(page)).toHaveText("15:50 · 1 / 2");
  await shot(page, "todo-viewer-demo.png");
  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(row)).toBeFocused();
  await expect(namePlaces(page)).toBeVisible();
});

// ---- A camera's row (photo-import.md, "Correcting a camera's clock"), from the clock fixtures of
// tests/e2e/both-camera-clock.spec.ts: a SONY ILCE-6000 one hour behind, its five photos saying
// 10:11 - 10:23 on Saturday 3 October 2026, beside a phone's at spots C and D.

test.describe("a camera's row", () => {
  test.use({ timezoneId: "Asia/Taipei" });
  const camera = "SONY ILCE-6000";
  const phoneFiles = ["c-0945", "c-1005", "c-1029", "c-1045", "d-1100", "d-1114", "d-1120", "d-1135"].map((f) => `clock-phone-${f}.jpg`);
  const sonyFiles = ["1011", "1014", "1017", "1020", "1023"].map((f) => `clock-sony-${f}.jpg`);
  const clockTrip: EditTrip = {
    schemaVersion: 1,
    trip: { id: "taipei-clocks", name: "Taipei clocks", homeZone: "Asia/Taipei" },
    places: [
      { id: "temple", lat: spots.C.lat, lng: spots.C.lng, name: "Longshan Temple", source: "search" },
      { id: "garden", lat: spots.D.lat, lng: spots.D.lng, name: "Botanical Garden", source: "search" },
    ],
    logs: [],
    photos: [],
  };
  const cameraRow = (page: Page) =>
    page.getByRole("heading", { name: /^Camera clock may be wrong( · \d+)?$/ }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem").filter({ hasText: camera });

  // timeline.md, "Layout", "On a desktop": titled "the camera for a camera", with no day line, as the row has none.
  test("opens on the camera's photos, titled by the camera", async ({ page }) => {
    await openEditTrip(page, clockTrip);
    await importFiles(page, fixturePaths([...phoneFiles, ...sonyFiles]));
    await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
    await openTodo(page);
    await expect(cameraRow(page)).toBeVisible();
    await expect(photosButton(cameraRow(page))).toHaveAccessibleName("Show the 5 photos");

    await openFrom(cameraRow(page));
    await expect(anyViewer(page)).toHaveAccessibleName(camera);
    await expect(count(page)).toHaveText("10:11 · 1 / 5");
    if (!onPhone()) await expect(anyViewer(page).locator(".viewer-head")).not.toContainText(/\bDay \d+/);
    await closeButton(page).click();
    await expectListAlone(page);
    await expect(photosButton(cameraRow(page))).toBeFocused();
  });
});
