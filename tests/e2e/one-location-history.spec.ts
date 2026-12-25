import { expect, test } from "@playwright/test";
import { backToTrip, editTrip, noPlace, openEditTrip, openTodo, saved, todoButton, todoHeading, utc, type EditTrip } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { spotE, spotF, gpx, importSummary, result, historyButton, menuItem, openTripMenu, openListButton, gpxFile, chooseHistory, importFromMenu, type FakeWindow } from "./location-history-shared";

// Importing location history to place photos still without a place: spec/features/location-history.md,
// "What the user does" (the three entry points, none in the demo, waiting while work runs, a
// picker showing every file), "What the app does" (neighbours first, then the history; which
// photos; new places, from stays and from points while moving alike, looked up for names;
// nothing of the history in trip.json),
// "The result", "Marks" and "Files read"; spec/features/photo-import.md, "After import" (the
// summary offering it, the "No place" group offering it, the "Estimated place" row's wording and
// its naming, "Naming from the row"; "Looking up names").
// The rules with many cases are in src/domain/location-history.test.ts and
// src/providers/location-history.test.ts. What is kept on the device for later photo imports
// ("What is kept") is in tests/e2e/both-kept-history.spec.ts.
//
// The trip is the fixture set (tests/fixtures/photos/manifest.json) imported on Thursday
// 1 October 2026 in Taipei: of its photos without coordinates, the burst at 15:00 and 15:04
// (no-gps-moved.jpg, no-gps-burst.jpg) and the one whose coordinates were zeroed at 20:00
// (gps-zeroed.jpg) are left with no place; no-metadata.jpg, with a time from the file, can never
// be placed from history. The history files are synthetic and written here, with made-up points.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip menu ("Trip menu") has "Import location history…", which opens the device's file
//   picker for one file, with no `accept` filter; it is not in the demo's menu;
// - a photo import's summary that left photos without a place has a button "Import location
//   history", as has the to-do list's "No place" group; both open the same picker;
// - while the file is read and the photos placed, "Reading location history…" shows where an
//   import shows its progress, and adding to the trip and the to-do list wait;
// - the result is a dialog named "Location history", holding "N placed from location history"
//   with "Placed where your history says you were", "N estimated" with "Placed where the adjacent
//   photos were", "N still without a place" with "Please check the to-do list for more details",
//   each only when not zero; the naming lines of an import's summary ("1 place to name · 1
//   photo"), counting every new place, from a stay or a point while moving; "No photo in this
//   trip is waiting for a place."; "Your location
//   history has nothing between 1 Oct and 2 Oct."; and the buttons "Open to-do list (N)", when
//   the list has anything on it, and "Close";
// - a file it cannot read shows an error with a "View details" button;
// - the "Estimated" tag of a photo placed from history explains "This photo had no location. It
//   was placed from your location history, which says you were here when it was taken."; the
//   "Estimated place" row says "2 of 2 photos placed at <place> from your location history.".
test.use({ timezoneId: "Asia/Taipei" });

// ---- The other entry points ----

// photo-import.md, "After import": "When photos are left to place, it offers importing location history."
test("is offered in the summary of a photo import that left photos without a place, and not otherwise", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await expect(historyButton(importSummary(page))).toHaveCount(0);
  await importSummary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths(["no-gps-moved.jpg", "no-gps-burst.jpg", "large.jpg"]));
  await expect(historyButton(importSummary(page))).toBeVisible();
  await chooseHistory(page, () => historyButton(importSummary(page)).click(), gpxFile());

  await expect(result(page)).toBeVisible({ timeout: 30_000 });
  await expect(importSummary(page)).toHaveCount(0);
  await expect(result(page)).toContainText("2 placed from location history");
});

// "None of them is offered in the read-only view or the demo."
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTripMenu(page);
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  await expect(menuItem(page)).toHaveCount(0);
  await expect(historyButton(page)).toHaveCount(0);
  await openTripMenu(page);

  // The demo has no log without a place, so its to-do list has no "No place" group to offer it in;
  // nothing on its list offers it either.
  await openTodo(page);
  await expect(todoHeading(page)).toBeVisible();
  await expect(noPlace(page)).toHaveCount(0);
  await expect(historyButton(page)).toHaveCount(0);
});

// "'Your location history has nothing between 20 Oct and 24 Oct.' when the file holds no position
// within the trip's span (the span's dates without the margin)."
test("says when the history has nothing within the trip's dates, and changes nothing", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "no-gps-moved.jpg", "no-gps-burst.jpg", "kaohsiung-day-2.jpg"]));
  await importSummary(page).getByRole("button", { name: "Close" }).click();
  const before = (await savedTrip(page)).tripJson;

  // A walk in September, long before the trip.
  await importFromMenu(page, gpxFile(gpx([
    { at: "10:00", spot: spotE, date: "2026-09-12" },
    { at: "10:30", spot: spotF, date: "2026-09-12" },
  ])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("Your location history has nothing between 1 Oct and 2 Oct.");
  await expect(dialog).not.toContainText("placed from location history");
  // "Nothing new is kept when the file holds no position within the trip's span ... so the result
  // never says that and 'kept' of the same file" (location-history.md, "What is kept").
  await expect(dialog).not.toContainText("kept on this device");
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  expect((await savedTrip(page)).tripJson).toEqual(before);
});

test("says when no photo in the trip is waiting for a place", async ({ page }) => {
  await createTrip(page);
  // The one point of interest offered is tapped to name the place, so nothing is left on the to-do list.
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.answer([{ name: "Ximen Station", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }]);
  });
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await importSummary(page).getByRole("button", { name: /^Open to-do list/ }).click();
  await page.getByRole("button", { name: "Ximen Station · Station · 5 m", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(todoButton(page)).toHaveCount(0);

  await importFromMenu(page, gpxFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("No photo in this trip is waiting for a place.");
  await expect(dialog).not.toContainText("placed from location history");
  // Nothing on the to-do list: only "Close".
  await expect(openListButton(dialog)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

// "'No photo in this trip is waiting for a place.' when there was nothing to place, whatever the
// file holds": not also that the history has nothing within the trip's dates.
test("says only that no photo is waiting for a place when there is nothing to place and the history is from other dates", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await importSummary(page).getByRole("button", { name: "Close" }).click();

  await importFromMenu(page, gpxFile(gpx([
    { at: "10:00", spot: spotE, date: "2026-09-12" },
    { at: "10:30", spot: spotF, date: "2026-09-12" },
  ])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("No photo in this trip is waiting for a place.");
  await expect(dialog).not.toContainText("Your location history has nothing");
  await expect(dialog).not.toContainText("placed from location history");
});

// "First it places what the photos around them now agree on, as an import does, since the user may
// have placed rows since." The result then says "N estimated", in an import summary's words.
test("first places the photos that the photos around them now agree on, and says so", async ({ page }) => {
  // editTrip's rows with no place, 15:00 – 15:20, now sit between a photo at the temple at 14:40 and
  // a log the user has since placed at the temple at 15:30.
  const trip: EditTrip = {
    ...editTrip,
    logs: [
      ...editTrip.logs,
      { id: "tea", time: { instant: utc("14:40"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("09:00"), placeId: "temple" },
      { id: "back", time: { instant: utc("15:30"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("09:00"), placeId: "temple", placeSetByUser: true },
    ],
    photos: [
      ...editTrip.photos,
      { id: "t1", logId: "tea", contentHash: "c".repeat(64), time: { instant: utc("14:40"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: 25.0333, lng: 121.5 } },
      { id: "k1", logId: "back", contentHash: "d".repeat(64), time: { instant: utc("15:30"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "absent" } },
    ],
  };
  await openEditTrip(page, trip);

  // The history says nothing about 15:00 – 15:20, only where the user was at lunch.
  await importFromMenu(page, gpxFile(gpx([{ at: "12:00", spot: spotE }])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 estimated");
  await expect(dialog).toContainText("Placed where the adjacent photos were");
  await expect(dialog).not.toContainText("placed from location history");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const after = await saved(page);
  for (const id of ["b1", "b2", "z1"]) expect(after.photos.find((p) => p.id === id)?.estimated, id).toBe("neighbours");
});
