import { expect, test } from "@playwright/test";
import {
  anotherDevice, aTitle, card, changeCover, closePicker, closeSheet, copyEnd, coverTrip, expectNotPressed, expectPressed, expectScene, exportZip, hall, hallPin, holdCopies, openCoverTrip,
  openLogPicker, openLogSurface, picker, pickCover, pickerTiles, releaseCopies, savedCovers, sceneOf, tile,
} from "./cover-shared";
import { removePhoto } from "./delete-helpers";
import { cancelButton, moveButton, moveDialog, openEdit, openTodo, photoToggle, save, saved, todoHeading } from "./edit-helpers";
import { importTrip } from "./export-shared";
import { choose, installSaveControl, openConfirm } from "./merge-helpers";
import { gatePhotoReads } from "./photos-fill-in-shared";
import { settledModel, shareLogs } from "./share-helpers";
import { showButton } from "./todo-show-log-shared";
import { rowAt } from "./todo-viewer-shared";

// A log's own cover, the behaviour the same at either size: spec/features/timeline.md, "A log's
// own cover" ("Change cover": not shown while the log's edit form is open, waits while the trip has
// work running, the to-do list leads to a log showing its button as usual; "One tap chooses": saved
// at once as an edit of the log, the rule's photo's own tile records a choice, one photo gives
// Automatic and that photo; a chosen cover whose copy did not load; it stays chosen only while its
// photo is in the log), "Editing a log"
// (removing it, moving it out, a new log made by "Move to…" has no chosen cover), "The merged log"
// (the kept log's chosen cover); spec/features/photo-import.md, "Marks in the timeline" (a chosen
// cover still loading keeps its place; one whose copy fails gives way to the rule and stays
// chosen); spec/features/sharing.md, "Step 2" (the postcard); spec/trip-format.md (`cover`, "A
// cover is read from its photos"); spec/features/trips.md, "Exporting a trip". The look at each size
// is in both-log-cover.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// "Choosing a cover ... is saved at once"; trip-format.md, `cover` "written only when set";
// trips.md, "Exporting a trip": the zip holds the trip's folder as it is.
test("a cover chosen is written to the trip file, and comes with the trip exported and imported on another device", async ({ page, browser }) => {
  await openCoverTrip(page, coverTrip());
  await openLogPicker(page, "hall", hall);
  await pickCover(page, 3);
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h3" });
  await closeSheet(page);

  const zip = await exportZip(page);
  const other = await anotherDevice(browser);
  await other.goto("/");
  await importTrip(other, zip);
  await expect(other.getByRole("heading", { name: "Beijing walk" })).toBeVisible();
  await expectScene(card(other, "hall"), "hill");
  expect((await savedCovers(other)).logs).toEqual({ hall: "h3" });
  await other.context().close();
});

// trip-format.md, "A cover is read from its photos": one naming no photo of that log "is ignored,
// so the cover follows the automatic rule, and it is dropped at the next save".
test("a cover in the file naming a photo of another log shows the rule's photo, and the next save drops it", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "a1" }));
  await expectScene(card(page, "hall"), "sea");
  await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, "Automatic"));
  await expectNotPressed(tile(page, 1));
  await closePicker(page).click();
  await closeSheet(page);

  // Any save: here, a's own cover.
  await openLogPicker(page, "a", aTitle);
  await pickCover(page, 2);
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ a: "a2" });
});

// "Editing a log", "Removing photos": "When a removed photo was the log's chosen cover, the log's
// cover follows the rule again".
test("removing the chosen cover in the edit form returns the log to the rule", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  await expectScene(hallPin(page), "hill");
  const form = await openEdit(page, "hall", hall);
  await removePhoto(form, 3).click();
  await save(form);
  await expectScene(hallPin(page), "sea");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({});
});

// "A log whose chosen cover Save moves out, to another log or to a new one, follows the rule again,
// and the log the photo joins keeps its own cover".
test("moving the chosen cover to another log returns its log to the rule, and the log it joins keeps its own cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3", a: "a2" }));
  const form = await openEdit(page, "hall", hall);
  await photoToggle(form, "11:55").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button").filter({ hasText: aTitle }).first().click();
  await save(form);
  await expectScene(hallPin(page), "sea");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ a: "a2" });
  expect((await saved(page)).photos.find((p) => p.id === "h3")?.logId).toBe("a");
});

// "Moving photos": a new log "has no title of its own and no chosen cover, even when a moved photo
// was the log's chosen cover".
test("moving the chosen cover into a new log leaves neither log a chosen cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  const form = await openEdit(page, "hall", hall);
  await photoToggle(form, "11:55").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log(?! at another place)/ }).click();
  await save(form);
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "h3")?.logId).not.toBe("hall");
  expect((await savedCovers(page)).logs).toEqual({});
  await expectScene(hallPin(page), "sea");
});

// "The merged log": "Its cover is the kept log's chosen cover ... Any other chosen log's chosen
// cover is dropped".
test("merging keeps the kept log's chosen cover and drops the other's", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { a: "a2", hall: "h3" }));
  await choose(page, "a", "hall");
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, "hall")).toHaveCount(0);
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ a: "a2" });
  await expectScene(card(page, "a"), "mountain");
});

test("merging into a log without a chosen cover follows the rule, the other's cover dropped", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  await choose(page, "a", "hall");
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "hall")).toBe(false);
  expect((await savedCovers(page)).logs).toEqual({});
  await expectScene(card(page, "a"), "skyline");
});

// sharing.md, "Step 2": "The postcard shows the chosen cover of the first ticked log instead of the
// first ticked photo".
test("sharing a log as a postcard shows its chosen cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  await shareLogs(page, hall);
  await expect.poll(async () => (await settledModel(page)).photos.map((p) => p.id)).toEqual(["h3"]);
});

// photo-import.md, "Marks in the timeline": "A chosen cover still loading keeps its place too".
test("a chosen cover still loading keeps its place, with no other photo shown there", async ({ page }) => {
  const trip = coverTrip([], { hall: "h3" });
  await holdCopies(page, [copyEnd(trip, "h3")]);
  await openCoverTrip(page, trip);
  // The other photos have loaded.
  await expectScene(card(page, "a"), "skyline");
  expect(await sceneOf(card(page, "hall")), "no other photo stands in for the chosen cover").toBe("");
  expect(await sceneOf(hallPin(page))).toBe("");
  await releaseCopies(page);
  await expectScene(card(page, "hall"), "hill");
  await expectScene(hallPin(page), "hill");
});

// "One whose copy fails to load gives way to the earliest photo as above and stays chosen: showing
// that photo writes nothing to the trip"; timeline.md, "A log's own cover": "A chosen cover whose copy
// did not load has its tile ticked and shown as a photo not loaded ..., while Automatic, the card and
// the pin show the rule's photo".
test("a chosen cover whose copy fails to load gives way to the rule's photo and stays chosen in the picker", async ({ page }) => {
  const trip = coverTrip([], { hall: "h3" });
  await gatePhotoReads(page, { held: false, failing: [copyEnd(trip, "h3")] });
  await openCoverTrip(page, trip);
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
  expect((await savedCovers(page)).logs).toEqual({ hall: "h3" });
  // The failed read is said as itself (spec/implementation-guidelines.md, "Errors"); dismissed here.
  await page.getByRole("alert").getByRole("button", { name: "Dismiss", exact: true }).click();
  const where = await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, 3));
  await expect(tile(page, 3)).toContainText("Photo not loaded");
  await expectNotPressed(tile(page, "Automatic"));
  await expectNotPressed(tile(page, 1));
  await expectScene(tile(page, "Automatic"), "sea");
  await closePicker(page).click();
  await expectScene(where, "sea");
  expect((await savedCovers(page)).logs).toEqual({ hall: "h3" });
});

// "Change cover": "It waits while the trip has work running"; "One tap chooses. A tile tapped is
// saved at once ... and closes the picker".
test("Change cover waits while a save is running", async ({ page }) => {
  await installSaveControl(page);
  await openCoverTrip(page, coverTrip());
  await page.evaluate(() => { (window as unknown as { holdSaving: boolean }).holdSaving = true; });
  const where = await openLogPicker(page, "hall", hall);
  await pickCover(page, 2);
  // The save is held: the button waits, here and on another log.
  await expect(changeCover(where)).toBeDisabled();
  await closeSheet(page);
  await expect(changeCover(await openLogSurface(page, "a", aTitle))).toBeDisabled();
  await page.evaluate(() => {
    const control = window as unknown as { holdSaving: boolean; releaseSaving?: () => void };
    control.holdSaving = false;
    control.releaseSaving?.();
  });
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h2" });
  await expect(changeCover(await openLogSurface(page, "a", aTitle))).toBeEnabled();
});

// "Change cover": "The to-do list offers no cover control; a log it leads to shows its button in its
// sheet or card as usual".
test("a log reached from a to-do row shows Change cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await openTodo(page);
  // a's "Name places" row, at 11:18.
  await showButton(rowAt(page, "11:18")).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(changeCover(await openLogSurface(page, "a", aTitle))).toBeVisible();
});

// "Tapping the tile of the photo the rule picks records a choice: that tile is ticked, not
// Automatic".
test("the rule's own photo tapped is written as the cover and ticked instead of Automatic", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  const where = await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, "Automatic"));
  await pickCover(page, 1);
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h1" });
  await expectScene(where, "sea");
  await changeCover(where).click();
  await expectPressed(tile(page, 1));
  await expectNotPressed(tile(page, "Automatic"));
});

// "With one photo its tile and Automatic look alike and differ only this way"; not shown "for a log
// without photos".
test("a log with one photo offers Change cover with Automatic and that photo, and a log without photos none", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  // The gate, Tiananmen, has one photo at 10:30.
  const where = await openLogPicker(page, "gate", "Tiananmen");
  await expect(pickerTiles(page)).toHaveCount(2);
  await expect(pickerTiles(page).nth(0)).toHaveAccessibleName("Automatic");
  await expect(pickerTiles(page).nth(1)).toHaveAccessibleName("Photo 1 of 1, 10:30");
  await expectPressed(tile(page, "Automatic"));
  await expectNotPressed(tile(page, 1));
  await pickCover(page, 1);
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ gate: "g1" });
  await changeCover(where).click();
  await expectPressed(tile(page, 1));
  await expectNotPressed(tile(page, "Automatic"));
  await closePicker(page).click();
  await closeSheet(page);

  // The tea break, written by hand, has none.
  const tea = await openLogSurface(page, "tea", "Tea break");
  await expect(tea).toContainText("Jasmine tea by the moat");
  await expect(changeCover(tea)).toHaveCount(0);
});

// "It is not shown while that log's edit form is open (the form hides the photo)".
test("Change cover is not shown while the log's edit form is open, and is back after", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  const form = await openEdit(page, "hall", hall);
  await expect(changeCover(form)).toHaveCount(0);
  await cancelButton(form).click();
  await expect(changeCover(form)).toBeVisible();
  await expect(picker(page)).toHaveCount(0);
});
