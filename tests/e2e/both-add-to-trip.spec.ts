import { expect, test } from "@playwright/test";
import { panel } from "./add-place-helpers";
import {
  addControl, chooseImport, createTrip, emptyAddPlace, emptyImport, emptyPanel, fixturePaths, holdReads, importFiles, importProgress, installReadGate, releaseReads, spots,
} from "./import-helpers";
import { bareMapPoint, expectInView, isPhone, mapArea, pin } from "./map-helpers";
import { gestures, mapMenuItem, openMapMenuAt, shot, type Point } from "./pick-helpers";
import { emptyKyoto, openTrip, summary, mapHint } from "./add-to-trip-shared";

// Adding to a trip: spec/features/timeline.md, "Layout", "Adding to a trip"; the pickers of
// spec/features/photo-import.md, "Choosing photos"; spec/features/map.md, "Adding a place" and
// "Adding a place on the map"; spec/features/trips.md, "Menus". What exists at one size only (the
// phone's "+" and its panel along the bottom, the desktop's Add button in the title bar) is in
// phone-add-to-trip.spec.ts and desktop-add-to-trip.spec.ts. The names the screens are expected to
// offer are listed in import-helpers.ts.
//
// As in both-add-place.spec.ts, the clock stands still at 14:30 on 22 October 2026 in Japan for the
// stored trips; the fixtures' trip is created in the device's zone, Asia/Taipei.
test.use({ timezoneId: "Asia/Taipei" });
/** "25.033, 121.500": an unnamed place shows its coordinates. */
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
/** Fixtures placed from their own coordinates: log A at 10:00 and 10:10, log B at 16:00 and 16:10. */
const twoVisits = ["gps-and-zone.jpg", "visit-a-second.jpg", "large.jpg", "rotated.jpg"];

// ---- An empty trip.

test("shows an empty trip as No photos yet, Import photos and Add a place by hand, with no other text", async ({ page }) => {
  await createTrip(page);

  await expect(emptyPanel(page)).toBeVisible();
  await expect(emptyPanel(page)).toHaveText(/^\s*No photos yet\s*Import photos\s*Add a place by hand\s*$/);
  await expect(emptyImport(page)).toBeEnabled();
  await expect(emptyAddPlace(page)).toBeEnabled();
  await expect(mapHint(page)).toBeVisible();
  await shot(page, "empty-trip.png");
});

// ---- Leaving the empty state.

test("replaces the empty panel with the add control once an import makes the first log", async ({ page }) => {
  await createTrip(page);
  await expect(emptyPanel(page)).toBeVisible();

  await importFiles(page, fixturePaths(twoVisits));
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(emptyPanel(page)).toHaveCount(0);
  await expect(page.getByText("No photos yet", { exact: true })).toHaveCount(0);
  await expect(mapHint(page)).toHaveCount(0);
  await expect(addControl(page)).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(2);
  await shot(page, "first-logs.png");
});

// "When an import ends the empty state, the first log becomes current, as when a trip opens."
test("makes the first log current, and the map follows it, when an import ends the empty state", async ({ page }) => {
  await createTrip(page);

  await importFiles(page, fixturePaths(twoVisits));
  await summary(page).getByRole("button", { name: "Close" }).click();

  const first = page.locator("[data-log-id]").first();
  await expect(first).toContainText("10:00");
  await expect(pin(page, unnamed(spots.A))).toHaveAttribute("aria-current", "location");
  if (!isPhone()) await expect(first).toHaveAttribute("aria-current", "true");
  await expect(first).toBeInViewport();
  await expectInView(page, unnamed(spots.A));
});

// map.md, "Adding a place on the map": the map's "Add a place here" still works on an empty trip,
// as it is not on screen until asked for.
test("still offers the map's Add a place here on an empty trip", async ({ page }) => {
  await openTrip(page, emptyKyoto);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  const gesture = isPhone() ? gestures[1] : gestures[0];
  if (gesture === undefined) throw new Error("no gesture");

  // The base map may still be loading; picking waits for it, so the gesture is repeated.
  let at: Point | undefined;
  await expect(async () => {
    at = await bareMapPoint(page);
    await openMapMenuAt(page, at, gesture);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await mapMenuItem(page).click();

  await expect(panel(page)).toBeVisible();
});

// ---- The add menu.

test("opens the add menu, Import photos and Add a place, from the add control", async ({ page }) => {
  await openTrip(page);

  await addControl(page).click();

  await expect(addControl(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Import photos", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a place", exact: true })).toBeVisible();
  await shot(page, "add-menu.png");
});

// ---- Waiting: "While the trip has other work running ... or 'Add a place' is open, the empty
// trip's button and link wait too." An import is not such work: "While photos import, the
// import's progress takes the place of the empty panel" (both-import-progress.spec.ts).

test("offers neither Import photos nor Add a place by hand while an import runs, the import's progress having their place", async ({ page }) => {
  await installReadGate(page);
  await createTrip(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(importProgress(page)).toBeVisible();
  await expect(emptyImport(page)).toBeHidden();
  await expect(emptyAddPlace(page)).toBeHidden();
  await expect(page.getByText("No photos yet", { exact: true })).toBeHidden();
  await shot(page, "empty-trip-importing.png");
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});
