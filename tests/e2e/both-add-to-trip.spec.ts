import { expect, test, type Locator, type Page } from "@playwright/test";
import { addButton, answerSearches, kiyomizu, kyotoAndTokyo, panel, searchAndPick, type Stored } from "./add-place-helpers";
import {
  addControl, chooseImport, createTrip, emptyAddPlace, emptyImport, emptyPanel, expectAddingWaits, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, spots,
} from "./import-helpers";
import { bareMapPoint, expectInView, isPhone, mapArea, openStoredTrip, pin } from "./map-helpers";
import { gestures, mapMenuItem, openMapMenuAt, shot, type Point } from "./pick-helpers";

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

const duringTrip = new Date("2026-10-22T05:30:00Z");
/** A trip with no logs, in Kyoto, saved before the app opens it. */
const emptyKyoto: Stored = { trip: { id: "empty-kyoto", name: "Kyoto later", homeZone: "Asia/Tokyo" }, places: [], logs: [] };

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
}

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const mapHint = (page: Page) => mapArea(page).getByText("Your places will appear here", { exact: true });
/** "25.033, 121.500": an unnamed place shows its coordinates. */
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
/** Fixtures placed from their own coordinates: log A at 10:00 and 10:10, log B at 16:00 and 16:10. */
const twoVisits = ["gps-and-zone.jpg", "visit-a-second.jpg", "large.jpg", "rotated.jpg"];

/** Whether the focus is on `within` or inside it. */
const focusInside = (within: Locator) => within.evaluate((el) => el.contains(document.activeElement));

/** Something that waits is disabled, or is not on screen at all. */
async function expectWaitingOrGone(control: Locator, what: string): Promise<void> {
  await expect
    .poll(async () => (await control.count()) === 0 || !(await control.isVisible()) || (await control.isDisabled()), { message: `${what} waits` })
    .toBe(true);
}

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

// "While the trip is empty nothing else on screen offers adding, so there is one place to start."
test("offers no add control while the trip is empty: the panel is the one place to start", async ({ page }) => {
  await createTrip(page);
  await expect(emptyPanel(page)).toBeVisible();

  await expect(addControl(page)).toBeHidden();
  await expect(page.getByText("Import photos", { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Add a place", exact: true })).toHaveCount(0);
});

// photo-import.md, "Choosing photos": "'Import photos' opens the device's picker for photos, several at once."
test("opens a picker for photos only, several at once, from the empty trip's Import photos", async ({ page }) => {
  await createTrip(page);
  await expect(emptyImport(page)).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await emptyImport(page).click();
  const picker = await chooser;

  expect(picker.isMultiple()).toBe(true);
  const input = picker.element();
  // Photos only: every type it accepts is an image, and it is not a folder picker.
  const accept = (await input.getAttribute("accept")) ?? "";
  expect(accept, "the picker accepts only images").not.toBe("");
  for (const type of accept.split(",").map((t) => t.trim())) expect(type, `accepted type ${type}`).toMatch(/^(image\/|\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?)$)/i);
  expect(await input.evaluate((el) => (el as HTMLInputElement).webkitdirectory)).toBe(false);
});

test("opens the same picker, for photos only, from Import photos in the add menu", async ({ page }) => {
  await openTrip(page);
  await addControl(page).click();

  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  const picker = await chooser;

  expect(picker.isMultiple()).toBe(true);
  const accept = (await picker.element().getAttribute("accept")) ?? "";
  expect(accept).not.toBe("");
  for (const type of accept.split(",").map((t) => t.trim())) expect(type).toMatch(/^(image\/|\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?)$)/i);
  expect(await picker.element().evaluate((el) => (el as HTMLInputElement).webkitdirectory)).toBe(false);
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

test("replaces the empty panel with the add control once a place is added by hand", async ({ page }) => {
  await openTrip(page, emptyKyoto);
  await expect(emptyPanel(page)).toBeVisible();

  await emptyAddPlace(page).click();
  await expect(panel(page)).toBeVisible();
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect(pin(page, "清水寺")).toBeVisible();
  await expect(emptyPanel(page)).toHaveCount(0);
  await expect(mapHint(page)).toHaveCount(0);
  await expect(addControl(page)).toBeVisible();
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

// "Choosing from the menu moves focus to what the choice opened: the 'Add a place' panel ..."
test("moves the focus into the Add a place panel when it is chosen from the add menu", async ({ page }) => {
  await openTrip(page);

  await addControl(page).click();
  await page.getByRole("button", { name: "Add a place", exact: true }).click();

  await expect(panel(page)).toBeVisible();
  await expect.poll(() => focusInside(panel(page)), { message: "the focus is in the panel" }).toBe(true);
});

// "... or the import's summary once the import ends, since the button it was opened from is hidden or waits."
test("moves the focus to the import's summary when an import chosen from the add menu ends", async ({ page }) => {
  await openTrip(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusInside(summary(page)), { message: "the focus is in the summary" }).toBe(true);
});

test("moves the focus to the import's summary when an import from the empty trip's Import photos ends", async ({ page }) => {
  await createTrip(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusInside(summary(page)), { message: "the focus is in the summary" }).toBe(true);
});

// ---- Waiting: "While the trip has work running or 'Add a place' is open, the empty trip's button
// and link wait too."

test("keeps the empty trip's Import photos and Add a place by hand waiting while an import runs", async ({ page }) => {
  await installReadGate(page);
  await createTrip(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(emptyImport(page)).toBeDisabled();
  await expect(emptyAddPlace(page)).toBeDisabled();
  await shot(page, "empty-trip-importing.png");
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});

test("keeps the empty trip's Import photos and Add a place by hand waiting while Add a place is open", async ({ page }) => {
  await openTrip(page, emptyKyoto);
  await expect(emptyAddPlace(page)).toBeVisible();

  await emptyAddPlace(page).click();
  await expect(panel(page)).toBeVisible();

  await expectWaitingOrGone(emptyImport(page), "Import photos");
  await expectWaitingOrGone(emptyAddPlace(page), "Add a place by hand");
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(emptyImport(page)).toBeEnabled();
  await expect(emptyAddPlace(page)).toBeEnabled();
});

// The phone hides its "+" and the desktop's Add waits (the size-specific specs check each in turn);
// this is the same wait seen from either size, so it holds wherever the trip is shown.
test("keeps adding waiting while an import into a trip with logs runs", async ({ page }) => {
  await installReadGate(page);
  await openTrip(page);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expectAddingWaits(page);
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});
