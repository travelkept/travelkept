import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { editTrip, openEdit, openEditTrip, openTodo, saved, shot, type EditTrip } from "./edit-helpers";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { chooseImport, expectAddingWaits, fixturePaths, holdReads, installReadGate, releaseReads, savedTrip } from "./import-helpers";
import { busyFailure, expectAsks, poiFromStart, setPoi } from "./poi-helpers";
import { choose, expectMenuItemOffered, expectMenuItemWaits, installSaveControl, menuItem, openMergeTrip, startHeldExport, tripMenu } from "./merge-helpers";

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

const oldName = editTrip.trip.name;
const newName = "Taipei in autumn";

const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const renameItem = (page: Page) => menuItem(page, "Rename trip");
const dialog = (page: Page) => page.getByRole("dialog", { name: "Rename trip", exact: true });
const nameField = (page: Page) => dialog(page).getByLabel("Name", { exact: true });
const saveButton = (page: Page) => dialog(page).getByRole("button", { name: "Save", exact: true });
const cancelButton = (page: Page) => dialog(page).getByRole("button", { name: "Cancel", exact: true });

/** The menu's items that rename or export, as they come in it, only those on screen. */
const renameAndExport = (page: Page) =>
  page
    .getByRole("button", { name: /^(Rename trip|Export trip)$/ })
    .or(page.getByRole("menuitem", { name: /^(Rename trip|Export trip)$/ }))
    .filter({ visible: true });

/** Opens "Rename trip" from the trip menu and gives its dialog. */
async function openRename(page: Page): Promise<Locator> {
  await tripMenu(page).click();
  await renameItem(page).click();
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}

/** The field's text is all selected and the field has focus, so typing replaces it. */
const selection = (field: Locator) =>
  field.evaluate((el) => {
    const input = el as HTMLInputElement;
    return { focused: document.activeElement === input, start: input.selectionStart, end: input.selectionEnd, length: input.value.length };
  });

/** Nothing was saved: the trip on the device is the one written. */
async function expectUnchanged(page: Page, trip: EditTrip = editTrip): Promise<void> {
  expect(await saved(page)).toEqual(trip);
}

// ---- Inside a trip.

test("the trip menu offers Rename trip before Export trip", async ({ page }) => {
  await openEditTrip(page);
  await tripMenu(page).click();

  await expect(renameItem(page)).toBeEnabled();
  await expect(renameAndExport(page)).toHaveText(["Rename trip", "Export trip"]);
});

test("Rename trip opens a dialog with the trip's name prefilled and selected, so typing replaces it", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);

  await expect(nameField(page)).toHaveValue(oldName);
  expect(await selection(nameField(page))).toEqual({ focused: true, start: 0, end: oldName.length, length: oldName.length });
  await expect(saveButton(page)).toBeEnabled();
  await expect(cancelButton(page)).toBeEnabled();
  await shot(page, "rename-trip-dialog.png");

  await page.keyboard.type("Tainan");
  await expect(nameField(page)).toHaveValue("Tainan");
});

test("Save shows the new name as the title and saves only the name, kept after a reload", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(newName);
  await shot(page, "rename-trip-typed.png");
  await saveButton(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(title(page, newName)).toBeVisible();
  await expect.poll(async () => (await saved(page)).trip.name).toBe(newName);
  // The identifier, logs, places and photos stay as they were.
  expect(await saved(page)).toEqual({ ...editTrip, trip: { ...editTrip.trip, name: newName } });
  await shot(page, "rename-trip-saved.png");

  await page.reload();
  await expect(title(page, newName)).toBeVisible();
});

test("Enter saves the name", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(newName);
  await nameField(page).press("Enter");

  await expect(dialog(page)).toHaveCount(0);
  await expect(title(page, newName)).toBeVisible();
  await expect.poll(async () => (await saved(page)).trip.name).toBe(newName);
});

test("drops the spaces around the name", async ({ page }) => {
  await openEditTrip(page);
  await openRename(page);
  await nameField(page).fill(`   ${newName}  `);
  await saveButton(page).click();

  await expect(title(page, newName)).toBeVisible();
  await expect.poll(async () => (await saved(page)).trip.name).toBe(newName);
});

for (const [what, text] of [["an empty name", ""], ["a name of only spaces", "    "]] as const) {
  test(`offers no Save for ${what}, and Enter then saves nothing`, async ({ page }) => {
    await openEditTrip(page);
    await openRename(page);
    await nameField(page).fill(text);

    await expect(saveButton(page)).toBeDisabled();
    await nameField(page).press("Enter");
    await expect(dialog(page)).toBeVisible();
    if (text !== "") await shot(page, "rename-trip-blank.png");

    await cancelButton(page).click();
    await expect(title(page, oldName)).toBeVisible();
    await expectUnchanged(page);
  });
}

for (const way of ["Cancel", "Escape"] as const) {
  test(`${way} closes the dialog with nothing changed`, async ({ page }) => {
    await openEditTrip(page);
    await openRename(page);
    await nameField(page).fill(newName);

    if (way === "Cancel") await cancelButton(page).click();
    else await page.keyboard.press("Escape");

    await expect(dialog(page)).toHaveCount(0);
    await expect(title(page, oldName)).toBeVisible();
    await expect(title(page, newName)).toHaveCount(0);
    await expectUnchanged(page);
  });
}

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

// ---- When Rename trip is not offered inside a trip.

// "Rename is not offered while the trip has photos, an export or an import being processed."
test("Rename trip waits while photos are being imported", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  await expectMenuItemOffered(page, renameItem(page));

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expectAddingWaits(page);
  await tripMenu(page).click();
  await expect(renameItem(page)).toBeVisible();
  await expect(renameItem(page)).toBeDisabled();

  await releaseReads(page);
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await summary.getByRole("button", { name: "Close" }).click({ timeout: 30_000 });
  await expect(summary).toBeHidden();
  await expectMenuItemOffered(page, renameItem(page));
});

test("Rename trip waits while the trip is being exported", async ({ page }) => {
  await openEditTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await startHeldExport(page);
  await expectMenuItemWaits(page, renameItem(page));
});

// "Inside a trip it also waits, as 'Merge logs…' does, while a log's edit form ... or the to-do
// list is open, or logs are being chosen to merge." "Add a place" and an assistant's sheet are in
// desktop-rename-trip.spec.ts, where the trip menu stays in reach while they are open.
test("Rename trip waits while a log's edit form is open", async ({ page }) => {
  await openEditTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await openEdit(page, "morning", "Temple");
  await expectMenuItemWaits(page, renameItem(page));
});

test("Rename trip waits while the to-do list is open", async ({ page }) => {
  await openEditTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await openTodo(page);
  // A phone's to-do list lies over the trip page, menu included.
  await expectMenuItemWaits(page, renameItem(page), { covered: test.info().project.name === "phone" });
});

test("Rename trip waits while logs are being chosen to merge", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, renameItem(page));
  await choose(page, "y10");
  await expectMenuItemWaits(page, renameItem(page));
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

// ---- On the trip list.

const at = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
const emptyTrip = (id: string, name: string): StoredTripJson => ({ schemaVersion: 1, trip: { id, name, homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] });
const lisbon = emptyTrip("lisbon", "Lisbon");
const porto = emptyTrip("porto", "Porto");
const kyoto: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [],
  logs: [{ id: "gold", time: at("2026-10-20T03:00:00Z"), createdAt: "2026-10-20T03:00:00Z" }],
  photos: [],
};

const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });
const rows = (page: Page) => page.getByRole("listitem");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const rowMenu = (page: Page, name: string) => page.getByRole("button", { name: `Menu for ${name}`, exact: true });

/** Writes the trips into the browser's file storage and opens the list. */
async function seedList(page: Page, trips: StoredTripJson[]): Promise<void> {
  for (const trip of trips) await storeTrip(page, trip, {});
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
}

async function openRowMenu(page: Page, name: string): Promise<void> {
  await rowMenu(page, name).click();
  await expect(rowMenu(page, name)).toHaveAttribute("aria-expanded", "true");
}

/** A trip's trip.json, parsed, read straight from the browser's file storage. */
function storedJson(page: Page, id: string): Promise<unknown> {
  return page.evaluate(async (id) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(id);
    for (let attempt = 0; ; attempt++) {
      try {
        return JSON.parse(await (await (await dir.getFileHandle("trip.json")).getFile()).text()) as unknown;
      } catch (e) {
        if (attempt >= 20) throw e;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  }, id);
}

test("a row's menu offers Rename trip before Export trip, without opening the trip", async ({ page }) => {
  await seedList(page, [lisbon, porto, kyoto]);
  await openRowMenu(page, "Porto");

  await expect(renameItem(page)).toBeEnabled();
  await expect(renameAndExport(page)).toHaveText(["Rename trip", "Export trip"]);
  await expect(listHeading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

// Trips with no logs come first, ordered by name: renaming Porto to Algarve puts it before Lisbon.
test("renaming from a row shows the new name in its row, in its new place in the order, staying on the list", async ({ page }) => {
  await seedList(page, [lisbon, porto, kyoto]);
  for (const [i, name] of ["Lisbon", "Porto", "Kyoto weekend"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await openRowMenu(page, "Porto");
  await renameItem(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(nameField(page)).toHaveValue("Porto");
  expect(await selection(nameField(page))).toEqual({ focused: true, start: 0, end: 5, length: 5 });
  await shot(page, "rename-trip-from-list.png");

  await page.keyboard.type("Algarve");
  await saveButton(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "Algarve")).toBeVisible();
  await expect(row(page, "Porto")).toHaveCount(0);
  for (const [i, name] of ["Algarve", "Lisbon", "Kyoto weekend"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await expect(listHeading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await expect.poll(() => storedJson(page, "porto")).toEqual({ ...porto, trip: { ...porto.trip, name: "Algarve" } });
  await shot(page, "rename-trip-list-saved.png");

  await page.reload();
  await expect(rows(page).first()).toContainText("Algarve");
});

test("Escape on a row's rename closes it with nothing changed", async ({ page }) => {
  await seedList(page, [lisbon, porto, kyoto]);
  await openRowMenu(page, "Porto");
  await renameItem(page).click();
  await nameField(page).fill("Algarve");
  await page.keyboard.press("Escape");

  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "Porto")).toBeVisible();
  expect(await storedJson(page, "porto")).toEqual(porto);
});

// "Rename is not offered while the trip has photos ... being processed, as Delete is not": work
// belongs to the trip, so its row's menu waits too. Saving trip.json is held so the list can still
// be read while the import waits.
test("a row's Rename trip waits while the trip's photos are being imported", async ({ page }) => {
  await installSaveControl(page);
  await seedList(page, [lisbon, kyoto]);
  await row(page, "Lisbon").getByText("Lisbon", { exact: true }).click();
  await expect(title(page, "Lisbon")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expectAddingWaits(page);
  await page.getByRole("button", { name: "Back to trips" }).or(page.getByRole("link", { name: "Back to trips" })).click();
  await expect(listHeading(page)).toBeVisible();

  await openRowMenu(page, "Lisbon");
  await expect(renameItem(page)).toBeVisible();
  await expect(renameItem(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  // Another trip's row is not held by Lisbon's work.
  await openRowMenu(page, "Kyoto weekend");
  await expect(renameItem(page)).toBeEnabled();
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving?: () => void };
    w.holdSaving = false;
    w.releaseSaving?.();
  });
  await openRowMenu(page, "Lisbon");
  await expect(renameItem(page)).toBeEnabled({ timeout: 30_000 });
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
