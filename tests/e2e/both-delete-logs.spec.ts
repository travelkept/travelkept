import { expect, test, type Page } from "@playwright/test";
import { logById, mainPhoto, thumbnails, viewer } from "./card-helpers";
import { cancelDelete, confirmDelete, contextMenus, deleteButton, deleteDialog, deletedNote, gestureHere, gesturesHere, longPress, mouseHold, openDelete, photosLine, press, redParts, startChoosingAt, watchContextMenus, type Gesture } from "./delete-helpers";
import { openEdit } from "./edit-helpers";
import { mapArea, pin, zoomOutToSee } from "./map-helpers";
import { allCheckboxes, barCancel, cards, checkbox, choose, expectNotChoosing, installSaveControl, mergeButton, mergeTrip, onPhone, openMergeTrip, photoFiles, reason, selectLogsItem, shot, startHeldExport, startMerging, tick, tripMenu, type MergeTrip } from "./merge-helpers";
import { tripHeading, listHeading, yuPin, filesOf, expectUnchanged, savedWithout, openFromList } from "./delete-logs-shared";

// Choosing logs from the cards and deleting them: spec/features/timeline.md, "Choosing logs"
// ("Starting", "Choosing"), "Deleting logs" ("What can be deleted", "Confirming", "What goes",
// "After"), "Layout" (the back button's layers: a delete's confirmation, then choosing), "Read-only
// view"; spec/trip-format.md, "Deleting photos"; spec/features/photo-import.md, "Duplicates" (a
// deleted photo imported again is new); spec/concepts.md, "Invariants". The trip is
// merge-helpers.ts's mergeTrip, a day in Shanghai; what the screens offer is in delete-helpers.ts.
// The rule's many cases are in src/domain/delete.test.ts, the words in src/ui/delete-words.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

/** The log is current and its card in view: on a phone in the middle of the row. */
async function expectCurrentInView(page: Page, logId: string, marker: ReturnType<typeof pin>): Promise<void> {
  const card = logById(page, logId);
  await expect(marker).toHaveAttribute("aria-current", "location");
  if (!onPhone()) await expect(card).toHaveAttribute("aria-current", "true");
  await expect(card).toBeInViewport();
  if (onPhone()) {
    const shown = await card.boundingBox();
    if (!shown) throw new Error("the card is not on screen");
    const width = page.viewportSize()?.width ?? 0;
    expect(Math.abs(shown.x + shown.width / 2 - width / 2), "in the middle of the row").toBeLessThan(shown.width / 2);
  }
}

/** The gesture starts choosing here, before a test checks that it waits: then Cancel. */
async function expectGestureWorks(page: Page, gesture: Gesture): Promise<void> {
  await press(page, logById(page, "y10"), gesture);
  await expect(checkbox(page, "y10")).toBeChecked();
  await barCancel(page).click();
  await expectNotChoosing(page);
}

// ---- The whole flow, with the screenshots.

test("deletes two logs chosen from their cards, after asking, and says so", async ({ page }) => {
  await openMergeTrip(page);
  const filesBefore = await photoFiles(page);
  await startChoosingAt(page, "y11");
  await tick(page, "y12");
  // "A bar shows Cancel, 'Delete' (outlined in red) and 'Merge N logs'".
  await expect(barCancel(page)).toBeVisible();
  await expect(mergeButton(page)).toHaveText("Merge 2 logs");
  await expect(deleteButton(page)).toBeEnabled();
  // "Delete" (outlined in red): a red border on a clear background.
  expect(await redParts(deleteButton(page)), "Delete is outlined in red").toMatchObject({ border: true, background: false, clearBackground: true });
  await shot(page, "delete-choose.png");

  // "counting the chosen logs and the photos they hold".
  const dialog = await openDelete(page, "Delete 2 logs and 3 photos?");
  await expect(dialog.getByText(photosLine, { exact: true })).toBeVisible();
  await expect(cancelDelete(dialog)).toBeVisible();
  // "Delete in red": filled.
  expect(await redParts(confirmDelete(dialog)), "the dialog's Delete is red").toMatchObject({ background: true });
  await shot(page, "delete-confirm.png");

  await confirmDelete(dialog).click();
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(deletedNote(page, "2 logs deleted")).toBeVisible();
  // The note is over the map, clear of the cards: on a phone above the row, on a desktop not over the list.
  const note = await deletedNote(page, "2 logs deleted").boundingBox();
  const map = await mapArea(page).boundingBox();
  const firstCard = await cards(page).first().boundingBox();
  if (!note || !map || !firstCard) throw new Error("the note, the map and a card are on screen");
  expect(note.x).toBeGreaterThanOrEqual(map.x);
  expect(note.x + note.width).toBeLessThanOrEqual(map.x + map.width);
  expect(note.y + note.height).toBeLessThanOrEqual(onPhone() ? firstCard.y : map.y + map.height);
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length - 2);
  await expect(logById(page, "y11")).toHaveCount(0);
  await expect(logById(page, "y12")).toHaveCount(0);
  await shot(page, "delete-done.png");

  // One save: the logs and their photos are gone; Yu Garden, where other logs still are, stays.
  const trip = await savedWithout(page, "y11", "y12");
  expect(trip.logs.map((l) => l.id).sort()).toEqual(["find", "lost", "lost2", "note", "tea", "y10", "y14", "y15", "y2"]);
  expect(trip.photos.map((p) => p.id).sort()).toEqual(["a1", "a2", "d1", "e1", "f1", "g1", "m1", "m2", "m3", "t1"]);
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund", "tea", "yu"]);
  // "The photos' reduced copies are removed from the trip's folder once the trip is saved."
  await expect.poll(async () => filesOf(await photoFiles(page), "b1", "b2", "c1")).toEqual([]);
  expect(await photoFiles(page)).toEqual(filesBefore.filter((f) => !filesOf(filesBefore, "b1", "b2", "c1").includes(f)));

  // "a note shows for a few seconds".
  await expect(deletedNote(page, "2 logs deleted")).toHaveCount(0, { timeout: 15_000 });
});

// ---- Starting from a card.

for (const gesture of ["long press", "right-click"] as const) {
  test(`a ${gesture} on a card starts choosing with that log ticked, and letting go does not untick it`, async ({ page }) => {
    test.skip(!gesturesHere().includes(gesture), "a right click is a desktop's");
    await openMergeTrip(page);
    await watchContextMenus(page);
    await expect(allCheckboxes(page)).toHaveCount(0);

    await press(page, logById(page, "y12"), gesture);
    await expect(checkbox(page, "y12")).toBeChecked();
    // "every log gets a checkbox", only the pressed one ticked.
    await expect(allCheckboxes(page)).toHaveCount(mergeTrip.logs.length);
    for (const { id } of mergeTrip.logs.filter((l) => l.id !== "y12")) await expect(checkbox(page, id)).not.toBeChecked();
    await expect(deleteButton(page)).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Yu Garden", exact: true })).toHaveCount(0);
    // "lifting the finger after one that started choosing does not untick the log".
    await page.waitForTimeout(600);
    await expect(checkbox(page, "y12")).toBeChecked();
    if (gesture === "right-click") expect(await contextMenus(page), "the app's own right click").toEqual([true]);
  });
}

// "a right click or a long press on a desktop card (a held mouse button included)": held, it
// starts choosing; letting go does not untick; a short click starts nothing.
test("holding the mouse button on a desktop card starts choosing with it ticked, and a short click does not", async ({ page }) => {
  test.skip(onPhone(), "a mouse is a desktop's");
  await openMergeTrip(page);
  await watchContextMenus(page);
  // A short click makes the card current, as usual.
  await logById(page, "y12").getByText("Lunch nearby").click();
  await page.waitForTimeout(800);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await expect(logById(page, "y12")).toHaveAttribute("aria-current", "true");

  // Held: ticked before the button is let go, and still after.
  await mouseHold(page, logById(page, "y11").getByText("Zigzag bridge"), { holdMs: 700, whileHeld: () => expect(checkbox(page, "y11")).toBeChecked({ timeout: 1000 }) });
  await page.waitForTimeout(600);
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(allCheckboxes(page)).toHaveCount(mergeTrip.logs.length);
  for (const { id } of mergeTrip.logs.filter((l) => l.id !== "y11")) await expect(checkbox(page, id)).not.toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // No right click was involved.
  expect(await contextMenus(page)).toEqual([]);
});

// "anywhere on it, its photos included": a held mouse button on a desktop card's main photo does
// not open the viewer, and starts choosing.
test("holding the mouse button on a desktop card's main photo starts choosing without opening the viewer", async ({ page }) => {
  test.skip(onPhone(), "a mouse is a desktop's");
  await openMergeTrip(page);
  await mouseHold(page, mainPhoto(logById(page, "y10")), { holdMs: 700 });
  await expect(checkbox(page, "y10")).toBeChecked();
  await page.waitForTimeout(500);
  await expect(viewer(page, "Yu Garden")).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeChecked();
});

test("a long press on a log written by hand starts choosing with it ticked", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "note", "long press");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(deleteButton(page)).toBeEnabled();
});

// "a right click or a long press on a desktop card, anywhere on it, its photos included".
test("a right click on a desktop card's thumbnail or main photo starts choosing with its log ticked", async ({ page }) => {
  test.skip(onPhone(), "a desktop card's photos");
  await openMergeTrip(page);
  await thumbnails(logById(page, "y10")).nth(1).click({ button: "right" });
  await expect(checkbox(page, "y10")).toBeChecked();
  await barCancel(page).click();
  await expectNotChoosing(page);

  await mainPhoto(logById(page, "y11")).click({ button: "right" });
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(checkbox(page, "y10")).not.toBeChecked();
});

// "A long press that moves is a scroll and starts nothing".
test("a long press that moves starts nothing", async ({ page }) => {
  await openMergeTrip(page);
  await expectGestureWorks(page, "long press");
  await longPress(page, logById(page, "y12"), { move: onPhone() ? { x: -80, y: 0 } : { x: 0, y: -80 } });
  await page.waitForTimeout(500);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await expect(deleteButton(page)).toHaveCount(0);
});

// "A long press or a right click on a card while choosing ticks or unticks it as a tap does."
for (const gesture of ["long press", "right-click"] as const) {
  test(`while choosing, a ${gesture} on a card ticks or unticks it`, async ({ page }) => {
    test.skip(!gesturesHere().includes(gesture), "a right click is a desktop's");
    await openMergeTrip(page);
    await startMerging(page);
    // The press ticks it, not the finger lifted after it (which may make a tap too).
    if (gesture === "long press") await longPress(page, logById(page, "y11"), { whileHeld: () => expect(checkbox(page, "y11")).toBeChecked({ timeout: 1000 }) });
    else await press(page, logById(page, "y11"), gesture);
    await expect(checkbox(page, "y11")).toBeChecked();
    await press(page, logById(page, "y12"), gesture);
    await expect(checkbox(page, "y12")).toBeChecked();
    await press(page, logById(page, "y11"), gesture);
    await expect(checkbox(page, "y11")).not.toBeChecked();
    await expect(checkbox(page, "y12")).toBeChecked();
  });
}

// "A long press, a right click and 'Select logs…' wait while the trip has work running ...; a right
// click that does not start choosing does what the browser does."
for (const gesture of ["long press", "right-click"] as const) {
  test(`a ${gesture} on a card starts nothing while an export runs`, async ({ page }) => {
    test.skip(!gesturesHere().includes(gesture), "a right click is a desktop's");
    await openMergeTrip(page);
    await expectGestureWorks(page, gesture);
    await watchContextMenus(page);
    await startHeldExport(page);
    await press(page, logById(page, "y12"), gesture);
    await page.waitForTimeout(500);
    await expect(allCheckboxes(page)).toHaveCount(0);
    await expect(deleteButton(page)).toHaveCount(0);
    if (gesture === "right-click") expect(await contextMenus(page), "left to the browser").toEqual([false]);
  });
}

test("a right click on another card starts nothing while a form is open, and is left to the browser", async ({ page }) => {
  test.skip(onPhone(), "a phone's form covers the cards");
  await openMergeTrip(page);
  await expectGestureWorks(page, "right-click");
  await openEdit(page, "y10", "Yu Garden");
  await watchContextMenus(page);
  await logById(page, "tea").click({ button: "right" });
  await page.waitForTimeout(500);
  await expect(allCheckboxes(page)).toHaveCount(0);
  expect(await contextMenus(page)).toEqual([false]);
});

// "A desktop card's photo controls (the main photo, previous and next, the thumbnails) work as
// usual, and the photo viewer opens."
test("while choosing, a desktop card's photo controls and the viewer work, ticking nothing", async ({ page }) => {
  test.skip(onPhone(), "a desktop card's photos");
  await openMergeTrip(page);
  await startChoosingAt(page, "y11");
  const y10 = logById(page, "y10");
  await expect(y10).toContainText("1 / 2");

  await y10.getByRole("button", { name: /^Next( photo)?$/ }).click();
  await expect(y10).toContainText("10:20 · 2 / 2");
  await expect(checkbox(page, "y10")).not.toBeChecked();

  await thumbnails(y10).first().click();
  await expect(y10).toContainText("10:00 · 1 / 2");
  await expect(checkbox(page, "y10")).not.toBeChecked();

  await mainPhoto(y10).click();
  const shown = viewer(page, "Yu Garden");
  await expect(shown).toBeVisible();
  await expect(shown).toContainText("1 / 2");
  await shown.getByRole("button", { name: "Close", exact: true }).click();
  await expect(shown).toHaveCount(0);
  await expect(checkbox(page, "y10")).not.toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(deleteButton(page)).toBeEnabled();
});

// "Any one or more chosen logs, whatever they are: logs written by hand, logs without a place and
// logs with a place to find included." Merge waits with its reason; Delete does not.
test("deletes a log written by hand and a place to find, which cannot be merged, and the place left with no log", async ({ page }) => {
  await openMergeTrip(page);
  await expect(pin(page, "The Bund")).toHaveCount(1);
  await startChoosingAt(page, "note");
  await tick(page, "find");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, "The Bund at 08:00 has no photos and 1 more can't be merged")).toBeVisible();
  await shot(page, "merge-cannot.png");

  const dialog = await openDelete(page, "Delete 2 logs and 1 photo?");
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "2 logs deleted")).toBeVisible();
  await expect(logById(page, "note")).toHaveCount(0);
  await expect(logById(page, "find")).toHaveCount(0);
  // "each place one of them was at that no log is at any more is removed".
  await expect(pin(page, "The Bund")).toHaveCount(0);

  const trip = await savedWithout(page, "note", "find");
  expect(trip.places.map((p) => p.id).sort()).toEqual(["tea", "yu"]);
  expect(trip.photos.some((p) => p.id === "f1")).toBe(false);
});

// ---- Confirming.

for (const way of ["Cancel", "Escape", "back"] as const) {
  test(`${way} in the confirmation goes back to choosing with the choice kept`, async ({ page }) => {
    await openFromList(page);
    await choose(page, "y10", "note");
    const dialog = await openDelete(page, "Delete 2 logs and 2 photos?");

    if (way === "Cancel") await cancelDelete(dialog).click();
    else if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(tripHeading(page)).toBeVisible();
    await expect(checkbox(page, "y10")).toBeChecked();
    await expect(checkbox(page, "note")).toBeChecked();
    await expect(deleteButton(page)).toBeEnabled();
    await expectUnchanged(page);

    // Then back ends choosing, and the next back leaves the trip.
    if (way === "back") {
      await page.goBack();
      await expectNotChoosing(page);
      await expect(tripHeading(page)).toBeVisible();
      await page.goBack();
      await expect(listHeading(page)).toBeVisible();
    }
  });
}

// "Cancel, Escape and back ... do nothing while the save runs."
test("while the delete saves, the confirmation stays and Cancel, Escape and back do nothing", async ({ page }) => {
  await installSaveControl(page);
  await openFromList(page);
  await choose(page, "y10", "y11");
  const dialog = await openDelete(page, "Delete 2 logs and 4 photos?");
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await confirmDelete(dialog).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(cancelDelete(dialog)).toBeDisabled();
  await page.goBack();
  await page.waitForTimeout(300);
  await expect(tripHeading(page)).toBeVisible();
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(logById(page, "y11")).toHaveCount(0);
  await savedWithout(page, "y10", "y11");
});

// ---- After.

// "The current log stays current when it was not deleted".
test("the current log stays current when it was not deleted", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y14", "y15");
  // A marker makes its log current while choosing, ticking nothing.
  await zoomOutToSee(page, "Teahouse");
  await pin(page, "Teahouse").click();
  await expect(pin(page, "Teahouse")).toHaveAttribute("aria-current", "location");
  const dialog = await openDelete(page, "Delete 2 logs and 2 photos?");
  await confirmDelete(dialog).click();
  await expect(logById(page, "y15")).toHaveCount(0);
  await expectCurrentInView(page, "tea", pin(page, "Teahouse"));
});

// "otherwise the first log after it that is left becomes current ... and it is in view, on a
// phone in the middle of the row".
test("when the current log is deleted, the first log after it that is left becomes current", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "tea", "y14");
  await zoomOutToSee(page, "Teahouse");
  await pin(page, "Teahouse").click();
  await expect(pin(page, "Teahouse")).toHaveAttribute("aria-current", "location");
  const dialog = await openDelete(page, "Delete 2 logs and 2 photos?");
  await confirmDelete(dialog).click();
  await expect(logById(page, "tea")).toHaveCount(0);
  await expectCurrentInView(page, "y15", yuPin(page));
});

// "or the last log left when none is after it".
test("when the current log and every log after it are deleted, the last log left becomes current", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "tea", "y14", "y15", "y2", "lost", "lost2");
  await zoomOutToSee(page, "Teahouse");
  await pin(page, "Teahouse").click();
  await expect(pin(page, "Teahouse")).toHaveAttribute("aria-current", "location");
  const dialog = await openDelete(page, "Delete 6 logs and 7 photos?");
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "6 logs deleted")).toBeVisible();
  await expectCurrentInView(page, "y12", yuPin(page));
});

// ---- While choosing.

// "When the window's width crosses between the arrangements, the choice is kept".
test("keeps a choice of logs that cannot be merged when the width crosses", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "note");
  await tick(page, "find");
  if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
  else await page.setViewportSize({ width: 412, height: 839 });

  await expect(checkbox(page, "note")).toBeChecked();
  await expect(checkbox(page, "find")).toBeChecked();
  await expect(deleteButton(page)).toBeEnabled();
  await expect(reason(page, "The Bund at 08:00 has no photos and 1 more can't be merged")).toBeVisible();
  await openDelete(page, "Delete 2 logs and 1 photo?");
});

// ---- Read-only view: "no choosing logs (a long press or a right click on a card does nothing of
// the app's own), so no merging or deleting logs".

for (const gesture of ["long press", "right-click"] as const) {
  test(`a ${gesture} on a card in the demo does nothing of the app's own`, async ({ page }) => {
    test.skip(!gesturesHere().includes(gesture), "a right click is a desktop's");
    await page.goto("/?demo");
    await expect(cards(page).first()).toBeVisible();
    await watchContextMenus(page);
    await press(page, cards(page).nth(1), gesture);
    await page.waitForTimeout(500);
    await expect(allCheckboxes(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Merge \d+ logs?$/ })).toHaveCount(0);
    if (gesture === "right-click") expect(await contextMenus(page), "left to the browser").toEqual([false]);
  });
}

// The gesture that starts choosing is the one each size offers first.
test("the bar's Cancel after starting from a card ends choosing with nothing changed", async ({ page }) => {
  await openMergeTrip(page);
  await startChoosingAt(page, "y10", gestureHere());
  await barCancel(page).click();
  await expectNotChoosing(page);
  await expect(deleteDialog(page, "Delete 1 log and 2 photos?")).toHaveCount(0);
  await expectUnchanged(page);
});

// "'Select logs…' ... is offered whenever the trip has a log, as deleting or grouping needs no pair
// that can be merged" (spec/features/timeline.md, "Choosing logs", "Starting").
test("a trip with one log offers 'Select logs…', and that log can be deleted from the bar", async ({ page }) => {
  const single: MergeTrip = {
    ...mergeTrip,
    trip: { ...mergeTrip.trip, id: "shanghai-single" },
    logs: mergeTrip.logs.filter((l) => l.id === "y10"),
    photos: mergeTrip.photos.filter((p) => p.logId === "y10"),
  };
  await openMergeTrip(page, single);
  await tripMenu(page).click();
  await expect(selectLogsItem(page)).toBeEnabled();
  await shot(page, "select-logs-menu.png");
  await selectLogsItem(page).click();
  await expect(checkbox(page, "y10")).not.toBeChecked();
  await tick(page, "y10");
  const dialog = await openDelete(page, "Delete 1 log and 2 photos?");
  await confirmDelete(dialog).click();
  await expect(deletedNote(page, "1 log deleted")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
});
