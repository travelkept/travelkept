import { expect, test } from "@playwright/test";
import { dropFiles, dropOverlay } from "./drop-helpers";
import { openTodo, todoButton, todoHeading } from "./edit-helpers";
import { busyFailure, expectAsks, placeRows, poiFromStart, setPoi, type Candidate } from "./poi-helpers";
import { at, dec3, stamp, type SavedPlace, lane, photo, present, shanghaiTrip, openShanghai, photosButton, laneRow, alleyRow, timeRow, estimatedRow, findRow, anyViewer, count, closeButton, nextPhoto, openFrom, expectListAlone } from "./todo-viewer-shared";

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
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

// timeline.md, "Layout": "closing it returns to the list, with focus on the row's photos".
test("closing the viewer returns to the list with focus on the row's photos", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await openFrom(laneRow(page));

  await closeButton(page).click();
  await expectListAlone(page);
  await expect(photosButton(laneRow(page))).toBeFocused();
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
