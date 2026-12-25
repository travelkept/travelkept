import { expect, test, type Locator, type Page } from "@playwright/test";
import { onPhone, openEditTrip, openTodo, shot, type EditTrip } from "./edit-helpers";
import { fixturePaths, importFiles, spots } from "./import-helpers";
import { namePlaces, placeRows } from "./poi-helpers";
import { openShanghai, photosButton, rowAt, laneRow, alleyRow, timeRow, estimatedRow, findRow, anyViewer, count, closeButton, nextButton, swipeStage, nextPhoto, openFrom, expectListAlone } from "./todo-viewer-shared";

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
const cornerRow = (page: Page) => rowAt(page, "16:43");
const previousButton = (page: Page) => anyViewer(page).getByRole("button", { name: /^Previous( photo)?$/ });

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

// "Escape ... work as on a desktop": it closes the viewer, and only the viewer.
test("Escape closes only the viewer, leaving the list open with focus on the row's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(cornerRow(page));

  await page.keyboard.press("Escape");
  await expectListAlone(page);
  await expect(photosButton(cornerRow(page))).toBeFocused();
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
