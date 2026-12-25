import { expect, test, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { editTrip, openEditTrip, saved } from "./edit-helpers";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { savedTrip } from "./import-helpers";
import { busyFailure, expectAsks, poiFromStart, setPoi } from "./poi-helpers";
import { installSaveControl, menuItem, tripMenu } from "./merge-helpers";
import { oldName, newName, title, renameItem, dialog, nameField, saveButton, openRename, expectUnchanged, lisbon, porto, kyoto, listHeading, rows, row, rowMenu, seedList, openRowMenu, storedJson } from "./rename-trip-shared";

// Renaming a trip: spec/features/trips.md, "Renaming a trip" (in the trip menu and the row menu,
// before "Export trip"; a dialog as a place's rename, the name prefilled and selected; Enter saves,
// Escape cancels; surrounding spaces dropped, no Save for a name that leaves nothing; only the name
// saved; the title, the row, the list's order and later exports follow; a failed save says so; not
// offered while work runs, while the trip is busy as for "Merge logs…", for a trip that cannot be
// read, or in the demo) and "Several trips" ("A menu on each row"); spec/features/timeline.md,
// "Merging logs", "Choosing"; spec/platform.md, "Working offline", "Never cutting off work". What
// the trip stores is checked in src/storage/trip-store.test.ts, the rule in
// src/domain/rename-trip.test.ts.
//
// What the screens are expected to offer, by role and name:
// - "Rename trip" in the trip menu ("Trip menu") and in a row's menu ("Menu for <name>");
// - it opens a dialog "Rename trip" with a text field "Name" and the buttons "Cancel" and "Save";
// - a save that fails shows an error "Couldn't rename the trip".
test.use({ timezoneId: "Asia/Taipei" });

/** The menu's items that rename or export, as they come in it, only those on screen. */
const renameAndExport = (page: Page) =>
  page
    .getByRole("button", { name: /^(Rename trip|Export trip)$/ })
    .or(page.getByRole("menuitem", { name: /^(Rename trip|Export trip)$/ }))
    .filter({ visible: true });

// ---- Inside a trip.

test("the trip menu offers Rename trip before Export trip", async ({ page }) => {
  await openEditTrip(page);
  await tripMenu(page).click();

  await expect(renameItem(page)).toBeEnabled();
  await expect(renameAndExport(page)).toHaveText(["Rename trip", "Export trip"]);
});

test("drops the spaces around the name", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(`   ${newName}  `);
  await saveButton(page).click();

  await expect(title(page, newName)).toBeVisible();
  await expect.poll(async () => (await saved(page)).trip.name).toBe(newName);
});

// "The file name of later exports follows the new name": spec/features/trips.md, "Exporting a trip".
test("a later export is named by the new name", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(newName);
  await saveButton(page).click();
  await expect(title(page, newName)).toBeVisible();

  await tripMenu(page).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();

  expect((await download).suggestedFilename()).toBe(`${newName} 2026-10-01.zip`);
});

// "A save that fails says so and leaves the trip as it was saved."
test("a save that fails says so and leaves the trip as it was saved", async ({ page }) => {
  await installSaveControl(page);
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(newName);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await saveButton(page).click();

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't rename the trip");
  await expect(dialog(page)).toBeVisible();
  await expect(title(page, oldName)).toBeVisible();
  await expect(title(page, newName)).toHaveCount(0);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await expectUnchanged(page);
  await page.reload();
  await expect(title(page, oldName)).toBeVisible();
});

// "Save waits while such work runs, so a save never overwrites the work's": here the work is a
// background name lookup (spec/features/photo-import.md, "Name places", "When it looks") whose
// retry comes and is saved while the dialog is open. The staging follows both-lookup-names.spec.ts.
const lane = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred", lookUp: true };
const laneTime = { instant: "2026-12-03T01:00:00Z", zone: "+08:00", zoneSource: "metadata" };
const laneTrip: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "shanghai-rename", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
  places: [lane],
  logs: [{ id: "lane-log", time: laneTime, createdAt: "2026-12-05T01:00:00Z", placeId: "lane" }],
  photos: [{ id: "lane-photo", logId: "lane-log", contentHash: "7".repeat(12).padEnd(64, "d"), time: laneTime, timeSource: "metadata", coords: { kind: "present", lat: lane.lat, lng: lane.lng } }],
};
const tianzifang = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

test("Save waits while a name lookup that came after the dialog opened is being saved", async ({ page }) => {
  await page.clock.install();
  await installWriteGate(page);
  await poiFromStart(page, { fail: busyFailure });
  await storeTrip(page, laneTrip, { "lane-photo": "gps-and-zone.jpg" });
  await expectAsks(page, 1);

  await openRename(page);
  await nameField(page).fill(newName);
  await expect(saveButton(page)).toBeEnabled();

  await setPoi(page, { byPoint: [{ at: lane, found: [tianzifang] }] });
  await holdWrites(page);
  await page.clock.fastForward(61_000);
  await expectAsks(page, 2);
  await expect(saveButton(page)).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(saveButton(page), "still waiting while the lookup's save is held").toBeDisabled();

  await releaseWrites(page);
  await expect(saveButton(page)).toBeEnabled();
  await saveButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(title(page, newName)).toBeVisible();
  await expect.poll(async () => (await savedTrip(page)).tripJson.trip.name).toBe(newName);
  expect((await savedTrip(page)).tripJson.places.find((p) => p.id === "lane")).toMatchObject({ candidates: [tianzifang] });
});

// "Never cutting off work": Reload waits while a trip is being renamed.
test("disables Reload while the new name is being saved", async ({ page }) => {
  await installSaveControl(page);
  await openEditTrip(page);
  await page.goto(`/?update-ready&trip=${editTrip.trip.id}`);
  await expect(title(page, oldName)).toBeVisible();
  const reload = page.getByRole("button", { name: "Reload", exact: true });
  await expect(reload).toBeEnabled();
  await openRename(page);
  await nameField(page).fill(newName);
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await saveButton(page).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await expect(reload).toBeDisabled();
  await expect(page.getByText("A new version is ready").locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]")).toContainText(/finish/i);

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(title(page, newName)).toBeVisible();
  await expect(reload).toBeEnabled();
});

// "Nor in the read-only view or the demo, where nothing is saved."
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await tripMenu(page).click();
  await expect(menuItem(page, "Camera clocks").first()).toBeVisible();
  await expect(renameItem(page)).toHaveCount(0);
});

test("a row's menu offers Rename trip before Export trip, without opening the trip", async ({ page }) => {
  await seedList(page, [lisbon, porto, kyoto]);
  await openRowMenu(page, "Porto");

  await expect(renameItem(page)).toBeEnabled();
  await expect(renameAndExport(page)).toHaveText(["Rename trip", "Export trip"]);
  await expect(listHeading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

// "A save that fails says so and leaves the trip as it was saved", from a row too.
test("a save that fails from a row says so and leaves the trip as it was saved", async ({ page }) => {
  await installSaveControl(page);
  await seedList(page, [lisbon, porto, kyoto]);
  await openRowMenu(page, "Porto");
  await renameItem(page).click();
  await nameField(page).fill("Algarve");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await saveButton(page).click();

  await expect(page.getByRole("alert")).toContainText("Couldn't rename the trip");
  await expect(dialog(page)).toBeVisible();
  await expect(row(page, "Porto")).toBeVisible();
  await expect(row(page, "Algarve")).toHaveCount(0);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  expect(await storedJson(page, "porto")).toEqual(porto);
});

// "It is not offered for a trip that cannot be read, since the app never rewrites a file it cannot read."
test("a trip that cannot be read offers no rename", async ({ page }) => {
  await seedList(page, [lisbon]);
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("broken", { create: true });
    const stream = await (await dir.getFileHandle("trip.json", { create: true })).createWritable();
    await stream.write("{ half a file");
    await stream.close();
  });
  await page.reload();
  const unreadable = rows(page).filter({ hasText: "Couldn't read this trip" });
  await expect(unreadable).toBeVisible();

  await expect(unreadable.getByRole("button", { name: /^Menu for/ })).toHaveCount(0);
  await expect(unreadable.getByRole("button", { name: /Rename/ })).toHaveCount(0);
  await expect(rowMenu(page, "Lisbon")).toBeVisible();
});
