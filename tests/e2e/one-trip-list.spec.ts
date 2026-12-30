import { expect, test, type Locator, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { fixtureBytes, holdReads, installReadGate, releaseReads, storedTripIds } from "./import-helpers";
import { binLink, binRow } from "./recently-deleted-shared";
import { type StoredTrip, kyotoJson, kyotoPhotos, kyoto, taipei, lisbon, seed, filesUnder, storedJson, listHeading, rows, row, tripHeading, backToTrips, unreadText, openFromList, openTripMenu, askToDelete, importFromList, writeZip, kyotoLater, four, rowMenu, menuItem, openRowMenu, broken, choice, installStorageGate, holdStorage, releaseStorage } from "./trip-list-shared";
import { closeSheetIfOpen, confirmPreview, openExportSheet, preview, saveFromSheet, sheetButton } from "./share-helpers";

// Several trips on one device: spec/features/trips.md, "Several trips", "Deleting a trip" and
// "Exporting a trip" (importing a trip the device already holds); spec/trip-format.md, "Where the
// folders live"; spec/platform.md, "Installing" and "Working offline". The rules behind the list
// (span, order, copy name) are in src/domain/trip-summary.test.ts, and what each step writes in
// src/storage; here is what a user meets.
test.use({ timezoneId: "Asia/Taipei" });
const addressNames = (id: string) => new RegExp(`[?&]trip=${id}(&|$)`);

// ---- Opening the app.

test("opens to the new-trip form when the device holds no trip", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(listHeading(page)).toHaveCount(0);
});

test("opens a trip from its row, the address naming it", async ({ page }) => {
  await seed(page, four);

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

test("goes back to the list from the trip's back control", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("goes back to the list with the browser's back", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

test("stays in the open trip on reload", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Taipei day");

  await page.reload();

  await expect(tripHeading(page, "Taipei day")).toBeVisible();
  await expect(page).toHaveURL(addressNames("taipei"));
});

// "beside any other part of the address"
test("keeps the rest of the address when opening a trip", async ({ page }) => {
  await seed(page, four);
  await page.goto("/?update-ready");

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
  await expect(page).toHaveURL(/[?&]update-ready/);
});

// "A trip opened from a link goes back to the list, never out of the app."
test("goes from a trip opened by a link back to the list, not out of the app", async ({ page, context }) => {
  await seed(page, four);
  const linked = await context.newPage();
  await linked.goto("/?trip=kyoto");
  await expect(tripHeading(linked, "Kyoto weekend")).toBeVisible();

  await backToTrips(linked).click();

  await expect(listHeading(linked)).toBeVisible();
  await expect(linked).not.toHaveURL(/[?&]trip=/);
  await linked.close();
});

// Only one of the device's trip identifiers is opened: a path in the address names no trip.
for (const id of ["../kyoto", "kyoto/..", "kyoto/photos", "."]) {
  test(`treats the address naming "${id}" as a trip the device does not hold`, async ({ page }) => {
    await seed(page, four);

    await page.goto(`/?trip=${encodeURIComponent(id)}`);

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(/isn't on this device/)).toBeVisible();
    await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
  });
}

test("opens a trip created from the list, and lists it beside the others", async ({ page }) => {
  await seed(page, four);
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Porto");

  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(tripHeading(page, "Porto")).toBeVisible();
  const created = (await storedTripIds(page)).filter((id) => !Object.keys(four).includes(id));
  expect(created).toHaveLength(1);
  await expect(page).toHaveURL(addressNames(created[0] ?? "?"));
  await backToTrips(page).click();
  await expect(rows(page)).toHaveCount(5);
  // Trips with no logs come first, by name among themselves: Lisbon, then Porto.
  await expect(rows(page).nth(0)).toContainText("Lisbon");
  await expect(rows(page).nth(1)).toContainText("Porto");
});

// "Opening, creating or importing a trip adds an entry after the list, so back returns to the list;
// the new-trip form is not an entry of its own."
test("goes back to the list with the browser's back after creating a trip from it", async ({ page }) => {
  await seed(page, four);
  const entries = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "New trip" }).click();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await page.getByLabel("Name", { exact: true }).fill("Porto");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, "Porto")).toBeVisible();

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(5);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("goes back to the list with the browser's back after importing a trip from it", async ({ page }) => {
  await seed(page, { lisbon });
  await importFromList(page, writeZip("kyoto.zip", "kyoto", kyoto));
  await confirmPreview(page);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("adds no entry when creating the first trip from the new-trip form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const entries = await page.evaluate(() => history.length);

  await page.getByLabel("Name", { exact: true }).fill("Porto");
  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(tripHeading(page, "Porto")).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("exports from the confirm with Export first, leaving the confirm open", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  const confirm = await askToDelete(page);

  const download = page.waitForEvent("download");
  await confirm.getByRole("button", { name: "Export first" }).click();

  expect((await download).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

// "Deleting a trip": it moves to Recently deleted (one-recently-deleted.spec.ts), staying in its folder.
test("deletes a trip, then shows the list without it and the Recently deleted row", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  const confirm = await askToDelete(page);

  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await expect(binRow(page, 1)).toBeVisible();
});

// "Creating, importing and deleting a trip replace the current entry, so back never leads to a trip that is gone."
test("never goes back to a deleted trip", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(listHeading(page)).toBeVisible();

  await page.goBack();

  await expect(page).not.toHaveURL(addressNames("kyoto"));
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

test("shows the new-trip form after deleting the last trip", async ({ page }) => {
  await seed(page, { lisbon });
  await openFromList(page, "Lisbon");

  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(binLink(page)).toBeVisible();
});

// concepts.md, "Trip": nothing is shared between trips, even the same picture.
test("leaves another trip's photos when deleting a trip holding the same pictures", async ({ page }) => {
  const twin: StoredTrip = { json: { ...kyotoJson, trip: { ...kyotoJson.trip, id: "kyoto-twin", name: "Kyoto twin" } }, photos: kyotoPhotos };
  await seed(page, { kyoto, "kyoto-twin": twin });
  const before = await filesUnder(page, "kyoto-twin");
  await openFromList(page, "Kyoto weekend");

  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(rows(page)).toHaveCount(1);
  expect(await filesUnder(page, "kyoto-twin")).toEqual(before);
  await openFromList(page, "Kyoto twin");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

test("does not offer Delete while the trip is being exported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { kyoto, lisbon });
  await openFromList(page, "Kyoto weekend");

  await openExportSheet(page);
  await holdReads(page);
  await sheetButton(page, "Export").click();
  // The trip menu is under the sheet: reached by an event, as work already running would find it.
  await page.getByRole("button", { name: "Trip menu" }).dispatchEvent("click");

  const item = page.getByRole("button", { name: "Delete trip" });
  await expect(item).toHaveCount(1);
  await expect(item).toBeDisabled();
  await page.getByRole("button", { name: "Trip menu" }).dispatchEvent("click");

  await releaseReads(page);
  // Building the file is the work; a sheet with its file ready holds none (trips.md, "Exporting a trip").
  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
  await closeSheetIfOpen(page);
  await openTripMenu(page);
  await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
});

/** Opens "Delete trip" from the row's menu and gives the confirm. */
async function askToDeleteFromRow(page: Page, name: string): Promise<Locator> {
  await openRowMenu(page, name);
  await menuItem(page, "Delete trip").click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

test("still opens the trip when the row, not its menu, is tapped", async ({ page }) => {
  await seed(page, four);
  await expect(rowMenu(page, "Kyoto weekend")).toBeVisible();

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
});

// "Exporting a trip": named by the trip's name and its first day.
test("exports a trip from its row, named by its name and first day", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await menuItem(page, "Export trip").click();

  expect((await saveFromSheet(page)).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(listHeading(page)).toBeVisible();
});

// "... a trip with no logs uses its name alone."
test("exports a trip with no logs from its row, named by its name alone", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Lisbon");

  await menuItem(page, "Export trip").click();

  expect((await saveFromSheet(page)).suggestedFilename()).toBe("Lisbon.zip");
});

test("asks before deleting from a row, naming the trip", async ({ page }) => {
  await seed(page, four);

  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await expect(confirm).toContainText("Kyoto weekend");
  await expect(confirm).toContainText("It moves to Recently deleted on this device, where you can restore it for 30 days.");
  await expect(confirm.getByRole("button", { name: "Export first" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeVisible();
});

// "Deleting from the list stays on the list, and adds no entry to the browser's history."
test("deletes a trip from its row, staying on the list with no new history entry", async ({ page }) => {
  await seed(page, four);
  const entries = await page.evaluate(() => history.length);
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await expect(binRow(page, 1)).toBeVisible();

  await page.reload();

  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
});

test("shows the new-trip form after deleting the only trip from its row", async ({ page }) => {
  await seed(page, { lisbon });

  await (await askToDeleteFromRow(page, "Lisbon")).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(binLink(page)).toBeVisible();
});

// "Export first" names the file as Export trip does, by the trip's name and first day.
test("exports from a row's confirm with Export first, named by the trip, leaving the confirm open", async ({ page }) => {
  await seed(page, four);
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  const download = page.waitForEvent("download");
  await confirm.getByRole("button", { name: "Export first" }).click();

  expect((await download).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

// "While a trip is being imported, the row menus wait, as 'Import a trip' and 'New trip' do."
test("disables the row menus while a trip is being imported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { kyoto, lisbon, broken });
  await expect(rowMenu(page, "Kyoto weekend")).toBeEnabled();
  const unreadDelete = rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ });
  await expect(unreadDelete).toBeEnabled();

  await importFromList(page, writeZip("taipei.zip", "taipei", taipei));
  await expect(preview(page)).toBeVisible();
  await holdReads(page);
  await preview(page).getByRole("button", { name: "Import", exact: true }).click();
  await expect(unreadDelete).toBeDisabled();

  await expect(page.getByRole("button", { name: "Import a trip" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "New trip" })).toBeDisabled();
  await expect(rowMenu(page, "Kyoto weekend")).toBeDisabled();
  await expect(rowMenu(page, "Lisbon")).toBeDisabled();

  await releaseReads(page);
  await expect(tripHeading(page, "Taipei day")).toBeVisible({ timeout: 30_000 });
  await backToTrips(page).click();
  await expect(rowMenu(page, "Kyoto weekend")).toBeEnabled();
});

test("closes a row's menu after Export trip, focus back on its button once the sheet closes", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await menuItem(page, "Export trip").click();
  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await saveFromSheet(page);
  await closeSheetIfOpen(page);

  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(rowMenu(page, "Kyoto weekend")).toBeFocused();
});

test("closes a row's menu when its button is tapped again", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await rowMenu(page, "Kyoto weekend").click();

  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
});
const newer: StoredTrip = { json: { ...kyotoJson, schemaVersion: 3, trip: { ...kyotoJson.trip, id: "newer", name: "Newer" } } };

test("lists trips that cannot be read last, as rows that say so, and the others still open", async ({ page }) => {
  // Written first and named to come early, so the order is the app's, not the folders'.
  await seed(page, { broken, newer, ...four });

  await expect(rows(page)).toHaveCount(6);
  for (const [i, name] of ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await expect(rows(page).nth(4)).toContainText(unreadText);
  await expect(rows(page).nth(5)).toContainText(unreadText);
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);

  await openFromList(page, "Taipei day");
  await expect(page.locator('[data-log-id="noodles"]')).toBeVisible();
});

test("shows a broken trip's error one tap away from its row", async ({ page }) => {
  await seed(page, { broken, kyoto });
  const unread = rows(page).filter({ hasText: unreadText });

  await unread.getByRole("button", { name: "View details" }).click();

  await expect(page.getByText(/logs\[0\]\.placeId/).first()).toBeVisible();
});

// It moves to Recently deleted as any trip does (one-recently-deleted.spec.ts).
test("deletes a trip that cannot be read from its row", async ({ page }) => {
  await seed(page, { broken, kyoto });
  const unread = rows(page).filter({ hasText: unreadText });

  await unread.getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();

  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).filter({ hasText: unreadText })).toHaveCount(0);
  await expect(binRow(page, 1)).toBeVisible();
});

test("changes nothing when the choice is cancelled", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const before = await filesUnder(page, "kyoto");
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  await choice(page).getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
  expect(await filesUnder(page, "kyoto")).toEqual(before);
});

test("keeps both, adding the zip's trip as a copy with its photos", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const before = await filesUnder(page, "kyoto");
  await importFromList(page, writeZip("kyoto-same-name.zip", "kyoto", kyotoLater("Kyoto weekend")));

  await choice(page).getByRole("button", { name: "Keep both" }).click();

  await expect.poll(async () => (await storedTripIds(page)).length).toBe(3);
  const [copyId] = (await storedTripIds(page)).filter((id) => id !== "kyoto" && id !== "lisbon");
  if (copyId === undefined) throw new Error("no copy stored");
  // The copy's folder appears with its photos, before its trip.json is written.
  await expect.poll(async () => Object.keys(await filesUnder(page, copyId))).toContain(`${copyId}/trip.json`);
  expect(await storedJson(page, copyId)).toMatchObject({ trip: { id: copyId, name: "Kyoto weekend (copy)" } });
  const copied = await filesUnder(page, copyId);
  expect(copied[`${copyId}/photos/2026-10-22_12-00-00_dddddddddddd.jpg`]).toBe(fixtureBytes("visit-a-fourth.jpg").toString("base64"));
  expect(Object.keys(copied).filter((p) => p.includes("/photos/"))).toHaveLength(3);
  expect(await filesUnder(page, "kyoto")).toEqual(before);
  await page.goto("/");
  await expect(row(page, "Kyoto weekend (copy)")).toContainText("3 photos");
  await expect(rows(page).filter({ hasText: "Kyoto weekend" }).filter({ hasText: "2 photos" })).toHaveCount(1);
});

// "When the device's version is broken, Replace is offered and says that version cannot be read."
test("offers Replace when the device's version is broken, saying it can't be read", async ({ page }) => {
  await seed(page, { kyoto: { json: "{ half a file" }, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/can't be read|cannot be read/);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeVisible();
});

// "A folder that is not a trip is replaced without asking."
test("imports over a folder left by a stopped import without asking", async ({ page }) => {
  await seed(page, { lisbon }, { "kyoto/photos/2026-10-24_12-00-00_bbbbbbbbbbbb.jpg": "half written" });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));
  // Not a trip the device holds: the preview, not the choice.
  await expect(page.getByRole("button", { name: "Keep both" })).toHaveCount(0);
  await confirmPreview(page);

  await expect(tripHeading(page, "Kyoto again")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep both" })).toHaveCount(0);
  expect(await storedJson(page, "kyoto")).toMatchObject({ trip: { name: "Kyoto again" } });
  expect(Object.keys(await filesUnder(page, "kyoto"))).not.toContain("kyoto/photos/2026-10-24_12-00-00_bbbbbbbbbbbb.jpg");
});

const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });
const updateNotice = (page: Page) => page.getByText("A new version is ready").locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]");

async function expectReloadHeld(page: Page) {
  await expect(reloadButton(page)).toBeDisabled();
  await expect(updateNotice(page)).toContainText(/finish/i);
}

test("disables Reload while a trip is being deleted", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, four);
  await page.goto("/?update-ready&trip=kyoto");
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
  const confirm = await askToDelete(page);

  // Moving to Recently deleted writes the trip's deleted.json.
  await holdStorage(page, "writes");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(listHeading(page)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
});

test("disables Reload while a trip is being replaced", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { kyoto, lisbon });
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));
  await choice(page).getByRole("button", { name: "Replace", exact: true }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: /removed/i }).last();

  await holdStorage(page, "writes");
  await confirm.getByRole("button", { name: "Replace", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect.poll(async () => (await storedJson(page, "kyoto")).trip.name).toBe("Kyoto again");
  await expect(reloadButton(page)).toBeEnabled();
});

// "Export first" on a row that cannot be read is work too.
test("disables Reload while a trip that cannot be read is exported from its row", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { broken, kyoto });
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ }).click();

  await holdReads(page);
  const download = page.waitForEvent("download");
  await page.getByRole("dialog").getByRole("button", { name: "Export first" }).click();

  await expectReloadHeld(page);
  await releaseReads(page);
  await download;
  await expect(reloadButton(page)).toBeEnabled();
});

// Deleting and exporting from a row are work as much as from the trip menu.
test("disables Reload while a trip is being deleted from its row", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, four);
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await holdStorage(page, "writes");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(reloadButton(page)).toBeEnabled();
});

test("disables Reload while a trip is being exported from its row", async ({ page }) => {
  await installReadGate(page);
  await seed(page, four);
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await openRowMenu(page, "Kyoto weekend");
  await menuItem(page, "Export trip").click();

  await holdReads(page);
  await sheetButton(page, "Export").click();

  await expectReloadHeld(page);
  await releaseReads(page);
  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
  await expect(reloadButton(page)).toBeEnabled();
});
