import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { addControl, chooseImport, expectAddingWaits, expectedLogs, fixturePaths, holdReads, imported, installReadGate, releaseReads, storedTripIds } from "./import-helpers";
import { isPhone } from "./map-helpers";
import { kyotoJson, kyoto, lisbon, seed, filesUnder, storedJson, listHeading, rows, row, tripHeading, backToTrips, unreadText, openFromList, openTripMenu, askToDelete, importFromList, writeZip, kyotoLater, four, rowMenu, menuItem, openRowMenu, broken, choice, installStorageGate, holdStorage, releaseStorage } from "./trip-list-shared";

// Several trips on one device: spec/features/trips.md, "Several trips", "Deleting a trip" and
// "Exporting a trip" (importing a trip the device already holds); spec/trip-format.md, "Where the
// folders live"; spec/platform.md, "Installing" and "Working offline". The rules behind the list
// (span, order, copy name) are in src/domain/trip-summary.test.ts, and what each step writes in
// src/storage; here is what a user meets.
test.use({ timezoneId: "Asia/Taipei" });

test("lists every trip with its name, span and photo count, trips with no logs first, then newest first", async ({ page }) => {
  await seed(page, four);

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  for (const [i, name] of ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await expect(row(page, "Kyoto weekend")).toContainText("20 – 24 Oct 2026");
  await expect(row(page, "Kyoto weekend")).toContainText("2 photos");
  await expect(row(page, "Lisbon")).toContainText("No logs yet");
  await expect(row(page, "Lisbon")).toContainText("0 photos");
  await expect(row(page, "Taipei day")).toContainText(/5 Mar 2026/);
  await expect(row(page, "Taipei day")).toContainText("1 photo");
  await expect(row(page, "Oslo")).toContainText(/10 Jun 2025/);
  // The cover is the first photo of the first log; a trip with none has a plain tile.
  await expect(row(page, "Kyoto weekend").locator('img[src^="blob:"], [style*="blob:"]').first()).toBeVisible();
  await expect(row(page, "Lisbon").locator('img[src^="blob:"], [style*="blob:"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import a trip" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("trip-list.png"), animations: "disabled" });
});

// "An address naming a trip the device does not hold opens the list, with a notice."
test("opens the list with a notice when the address names a trip the device does not hold", async ({ page }) => {
  await seed(page, four);

  await page.goto("/?trip=nowhere");

  await expect(listHeading(page)).toBeVisible();
  await expect(page.getByText(/isn't on this device/)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath("list-missing-notice.png"), animations: "disabled" });
});

// "... or the new-trip form when there is no trip, with a notice that the trip is not on this device."
test("opens the new-trip form with a notice when the address names a trip and the device holds none", async ({ page }) => {
  await page.goto("/?trip=nowhere");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(page.getByText(/isn't on this device/)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("new-trip-missing-notice.png"), animations: "disabled" });
});

// "An address naming a trip that cannot be read opens the list, where its row says why, and the address loses the trip."
test("opens the list when the address names a trip that cannot be read, the address losing it", async ({ page }) => {
  await seed(page, { broken, kyoto });

  await page.goto("/?trip=broken");

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page).filter({ hasText: unreadText })).toHaveCount(1);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("unreadable-row.png"), animations: "disabled" });
});

// spec/platform.md, "Installing": "the new-trip form and the trip list say how, above the form or the list".
test.describe("in a browser on an iPhone", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" });

  test("shows the home-screen steps above the trip list", async ({ page }) => {
    await seed(page, four);

    const steps = page.getByText(/Share[\s\S]*Add to Home Screen/);
    await expect(steps).toBeVisible();
    const [stepsBox, listBox] = [await steps.boundingBox(), await rows(page).first().boundingBox()];
    if (!stepsBox || !listBox) throw new Error("not on screen");
    expect(stepsBox.y).toBeLessThan(listBox.y);
    await page.screenshot({ path: test.info().outputPath("install-above-list.png"), animations: "disabled" });
  });
});

// ---- Creating a trip from the list (spec/features/trips.md, "Creating a trip").

test("opens the new-trip form from the list, with a way back to it", async ({ page }) => {
  await seed(page, four);

  await page.getByRole("button", { name: "New trip" }).click();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("new-trip-from-list.png"), animations: "disabled" });
  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
});

// spec/features/trips.md, "Exporting a trip": a failed import shows its error, the device as it was.
test("shows an import's error above the list, leaving the list as it was", async ({ page }) => {
  await seed(page, four);
  const path = test.info().outputPath("not-a-trip.zip");
  writeFileSync(path, "not a zip");

  await importFromList(page, path);

  // "A file that cannot be imported says why in plain words".
  const error = page.getByRole("alert").filter({ hasText: "This isn't a TravelKept trip file." });
  await expect(error).toBeVisible();
  const [errorBox, listBox] = [await error.boundingBox(), await rows(page).first().boundingBox()];
  if (!errorBox || !listBox) throw new Error("not on screen");
  expect(errorBox.y).toBeLessThan(listBox.y);
  await expect(rows(page)).toHaveCount(4);
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon", "oslo", "taipei"]);
});

// ---- Deleting a trip (spec/features/trips.md, "Deleting a trip").

test("asks before deleting, naming the trip, and Cancel keeps it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  const confirm = await askToDelete(page);

  await expect(confirm).toContainText("Kyoto weekend");
  await expect(confirm).toContainText("It moves to Recently deleted on this device, where you can restore it for 30 days.");
  await expect(confirm.getByRole("button", { name: "Export first" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("delete-confirm.png"), animations: "disabled" });

  await confirm.getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

// "Delete is not offered while the trip has photos, an export or an import being processed."
test("does not offer Delete while photos are being imported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { lisbon });
  await openFromList(page, "Lisbon");

  await holdReads(page);
  await chooseImport(page, fixturePaths());
  await expectAddingWaits(page);
  await openTripMenu(page);

  const item = page.getByRole("button", { name: "Delete trip" });
  await expect(item).toBeVisible();
  await expect(item).toBeDisabled();

  await releaseReads(page);
  // "Menus": the summary opened over the open trip menu, so one tap on its Close acts and closes the menu.
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await summary.getByRole("button", { name: "Close" }).click({ timeout: 30_000 });
  await expect(summary).toBeHidden();
  await expect(page.getByRole("button", { name: "Trip menu" })).toHaveAttribute("aria-expanded", "false");
  await openTripMenu(page);
  await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
});

// "... even when that work was started and the trip left and opened again: work belongs to the
// trip, not to the screen. A second photo import into a trip waits the same way." Writes are held
// rather than reads, so the list and the trip can still be read while the import waits.
for (const way of ["the back control", "the browser's back"] as const) {
  test(`keeps Delete and a second photo import waiting after leaving with ${way} and opening the trip again`, async ({ page }) => {
    await installStorageGate(page);
    await seed(page, { lisbon, kyoto });
    await openFromList(page, "Lisbon");

    await holdStorage(page, "writes");
    await chooseImport(page, fixturePaths());
    await expectAddingWaits(page);
    if (way === "the back control") await backToTrips(page).click();
    else await page.goBack();
    await expect(listHeading(page)).toBeVisible();
    await openFromList(page, "Lisbon");

    await expectAddingWaits(page);
    await openTripMenu(page);
    const item = page.getByRole("button", { name: "Delete trip" });
    await expect(item).toBeVisible();
    await expect(item).toBeDisabled();

    await releaseStorage(page);
    await expect(addControl(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator("[data-log-id]")).toHaveCount(expectedLogs().length);
    expect((await storedJson(page, "lisbon")).photos).toHaveLength(imported.length);
    if (await page.getByRole("button", { name: "Trip menu" }).getAttribute("aria-expanded") !== "true") await openTripMenu(page);
    await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
  });
}

/**
 * Taps the middle of `target` where it is on screen, as a finger or a mouse would, so whatever
 * lies there (the target, or anything the app put over it) gets the tap. `menu` is what is open,
 * and the spot must lie outside it.
 */
async function tapOutside(page: Page, target: Locator, menu: Locator[]) {
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  for (const item of menu) {
    const b = await item.boundingBox();
    if (b) expect(x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height, "the tap lands outside the menu").toBe(false);
  }
  if (isPhone()) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test("offers Export trip and Delete trip in a row's menu, without opening the trip", async ({ page }) => {
  await seed(page, four);
  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");

  await openRowMenu(page, "Kyoto weekend");

  await expect(menuItem(page, "Export trip")).toBeVisible();
  await expect(menuItem(page, "Delete trip")).toBeVisible();
  // The menu's items are not rows of the list.
  await expect(rows(page)).toHaveCount(4);
  await expect(listHeading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("trip-row-menu.png"), animations: "disabled" });
});

// "Delete is not offered while the trip has photos ... being processed, even when that work was
// started and the trip left": work belongs to the trip, so its row's menu waits too. Writes are
// held so the list can still be read.
test("does not offer Delete in a row's menu while the trip's photos are being imported", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { lisbon, kyoto });
  await openFromList(page, "Lisbon");
  await holdStorage(page, "writes");
  await chooseImport(page, fixturePaths());
  await expectAddingWaits(page);
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();

  await openRowMenu(page, "Lisbon");

  await expect(menuItem(page, "Delete trip")).toBeVisible();
  await expect(menuItem(page, "Delete trip")).toBeDisabled();
  await releaseStorage(page);
});

// "Menus": "Escape or choosing an item returns focus to the menu's button."
test("closes a row's menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await page.keyboard.press("Escape");

  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(rowMenu(page, "Kyoto weekend")).toBeFocused();
});

// "... a tap outside only closes it, so a tap meant to dismiss never opens a trip."
test("closes a row's menu on a tap outside it, without opening the trip tapped", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Oslo");

  await tapOutside(page, row(page, "Lisbon").getByText("Lisbon", { exact: true }), [menuItem(page, "Export trip"), menuItem(page, "Delete trip")]);

  await expect(rowMenu(page, "Oslo")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page, "Lisbon")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

// "One is open at a time": opened by keyboard, so no tap outside closes the first.
test("keeps one row menu open at a time, opening another by keyboard", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await rowMenu(page, "Taipei day").focus();
  await page.keyboard.press("Enter");

  await expect(rowMenu(page, "Taipei day")).toHaveAttribute("aria-expanded", "true");
  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(1);
});

// ---- The trip page's menus follow the same rules (spec/features/trips.md, "Menus"). The add menu
// is on a trip with a log: an empty trip has none (spec/features/timeline.md, "Adding to a trip").

const tripMenuButton = (page: Page) => page.getByRole("button", { name: "Trip menu" });
const addButton = (page: Page) => page.getByRole("button", { name: "Add to this trip" });
const importPhotosItem = (page: Page) => page.getByText("Import photos", { exact: true });

async function openAddMenu(page: Page) {
  await addButton(page).click();
  await expect(addButton(page)).toHaveAttribute("aria-expanded", "true");
}

test("closes the trip menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await openTripMenu(page);

  await page.keyboard.press("Escape");

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(tripMenuButton(page)).toBeFocused();
});

test("closes the trip menu on a tap outside it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await openTripMenu(page);

  await tapOutside(page, tripHeading(page, "Kyoto weekend"), [menuItem(page, "Export trip"), menuItem(page, "Delete trip")]);

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
});

test("closes the add menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Oslo");
  await openAddMenu(page);
  await expect(importPhotosItem(page)).toBeVisible();

  await page.keyboard.press("Escape");

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
  await expect(addButton(page)).toBeFocused();
});

test("closes the add menu on a tap outside it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Oslo");
  await openAddMenu(page);

  await tapOutside(page, tripHeading(page, "Oslo"), [importPhotosItem(page)]);

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
});

// "One is open at a time": opened by keyboard, so no tap outside closes the first.
test("keeps one of the trip menu and the add menu open at a time", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Oslo");
  await openTripMenu(page);

  await addButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);

  await tripMenuButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
});

test("asks what to do with a trip the device already holds, showing both versions", async ({ page }) => {
  await seed(page, { kyoto, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  for (const text of ["Kyoto weekend", "20 – 24 Oct 2026", "2 photos", "2 logs", "Kyoto again", "20 – 25 Oct 2026", "3 photos", "3 logs"]) await expect(dialog).toContainText(text);
  // Replace, Keep both, Merge and Cancel (both-share-import.spec.ts has what Merge does).
  for (const name of ["Replace", "Keep both", "Merge"]) await expect(dialog.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("same-trip-choice.png"), animations: "disabled" });
});

test("replaces the device's version after a confirm, keeping its identifier", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const later = kyotoLater();
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", later));

  await choice(page).getByRole("button", { name: "Replace", exact: true }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: /removed/i }).last();
  await expect(confirm).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("replace-confirm.png"), animations: "disabled" });
  await confirm.getByRole("button", { name: "Replace", exact: true }).click();

  await expect.poll(async () => (await storedJson(page, "kyoto")).trip.name).toBe("Kyoto again");
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
  // The new record's photos, and none it does not name.
  expect(Object.keys(await filesUnder(page, "kyoto")).sort()).toEqual(["kyoto/photos/2026-10-20_12-00-00_3f9a1c2e04d7.jpg", "kyoto/photos/2026-10-22_12-00-00_dddddddddddd.jpg", "kyoto/photos/2026-10-25_12-00-00_eeeeeeeeeeee.jpg", "kyoto/trip.json"]);
  await page.goto("/");
  await expect(row(page, "Kyoto again")).toContainText("3 photos");
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
});

// "When the device's version was saved by a newer version of the app, Replace and Merge are not
// offered ...; the choice says why."
test("offers no Replace or Merge when the device's version was saved by a newer version", async ({ page }) => {
  await seed(page, { kyoto: { json: { ...kyotoJson, schemaVersion: 3 } }, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/newer version/);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Merge", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("same-trip-newer.png"), animations: "disabled" });
});

// "Replace is not offered while the device's version has photos, an export or an import being
// processed; the choice says to wait, and Keep both stays offered."
test("offers no Replace while the device's version has photos being imported, saying to wait, and Keep both still works", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { lisbon, kyoto });
  await openFromList(page, "Lisbon");
  await holdStorage(page, "writes");
  await chooseImport(page, fixturePaths());
  await expectAddingWaits(page);
  await backToTrips(page).click();

  await importFromList(page, writeZip("lisbon.zip", "lisbon", lisbon));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/wait/i);
  const replace = dialog.getByRole("button", { name: "Replace", exact: true });
  if ((await replace.count()) > 0) await expect(replace).toBeDisabled();
  // "Replace and Merge are not offered while the device's version has photos ... being processed".
  const merge = dialog.getByRole("button", { name: "Merge", exact: true });
  if ((await merge.count()) > 0) await expect(merge).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Keep both" })).toBeEnabled();

  await page.screenshot({ path: test.info().outputPath("same-trip-wait.png"), animations: "disabled" });

  await releaseStorage(page);

  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeEnabled({ timeout: 30_000 });
  await expect(dialog).not.toContainText(/wait/i);

  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(tripHeading(page, "Lisbon (copy)")).toBeVisible();
  expect(await storedTripIds(page)).toHaveLength(3);
});
