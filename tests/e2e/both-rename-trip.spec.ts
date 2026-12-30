import { expect, test, type Locator, type Page } from "@playwright/test";
import { editTrip, openEdit, openEditTrip, openTodo, saved, shot } from "./edit-helpers";
import { chooseImport, expectAddingWaits, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { choose, expectMenuItemOffered, expectMenuItemWaits, installSaveControl, openMergeTrip, startHeldExport, tripMenu } from "./merge-helpers";
import { oldName, newName, title, renameItem, dialog, nameField, saveButton, openRename, expectUnchanged, lisbon, porto, kyoto, listHeading, rows, row, seedList, openRowMenu, storedJson } from "./rename-trip-shared";
import { unstamped } from "../unstamped";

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
const cancelButton = (page: Page) => dialog(page).getByRole("button", { name: "Cancel", exact: true });

/** The field's text is all selected and the field has focus, so typing replaces it. */
const selection = (field: Locator) =>
  field.evaluate((el) => {
    const input = el as HTMLInputElement;
    return { focused: document.activeElement === input, start: input.selectionStart, end: input.selectionEnd, length: input.value.length };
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
  // The identifier, logs, places and photos stay as they were. Every save writes the current
  // format version (spec/trip-format.md, "Changing the format").
  expect(await saved(page)).toEqual({ ...editTrip, schemaVersion: 2, trip: { ...editTrip.trip, name: newName } });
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
  await expectMenuItemWaits(page, renameItem(page), { behind: true });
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
  await expect.poll(async () => unstamped(await storedJson(page, "porto"))).toEqual({ ...porto, schemaVersion: 2, trip: { ...porto.trip, name: "Algarve" } });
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
