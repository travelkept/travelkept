import { expect, test } from "@playwright/test";
import {
  anotherDevice, aTitle, card, closeLog, copyEnd, coverButtons, coverLabel, coverTrip, expectScene, exportZip, hall, hallPin, holdCopies, openCoverTrip, openLogViewer, releaseCopies, savedCovers, sceneOf, setAsCover, useAutomatic,
} from "./cover-shared";
import { removePhoto } from "./delete-helpers";
import { moveButton, moveDialog, openEdit, openTodo, photoToggle, save, saved } from "./edit-helpers";
import { importTrip } from "./export-shared";
import { anyViewer } from "./group-helpers";
import { choose, installSaveControl, openConfirm } from "./merge-helpers";
import { gatePhotoReads } from "./photos-fill-in-shared";
import { settledModel, shareLogs } from "./share-helpers";
import { openFrom, rowAt } from "./todo-viewer-shared";

// A log's own cover, the behaviour the same at either size: spec/features/timeline.md, "A log's
// own cover" (saved at once as an edit of the log; it waits while the trip has work running; not in
// the to-do list's viewer; it stays chosen only while its photo is in the log), "Editing a log"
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
  await openLogViewer(page, "hall", hall, 3);
  await setAsCover(page).click();
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h3" });
  await closeLog(page);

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
  await openLogViewer(page, "hall", hall, 1);
  await expect(coverLabel(page)).toBeVisible();
  await expect(useAutomatic(page)).toHaveCount(0);
  await closeLog(page);

  // Any save: here, a's own cover.
  await openLogViewer(page, "a", aTitle, 2);
  await setAsCover(page).click();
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
// that photo writes nothing to the trip"; timeline.md: "A chosen cover whose copy did not load still
// shows "Cover" and "Use automatic cover" there, while the card shows the rule's photo".
test("a chosen cover whose copy fails to load gives way to the rule's photo and stays chosen", async ({ page }) => {
  const trip = coverTrip([], { hall: "h3" });
  await gatePhotoReads(page, { held: false, failing: [copyEnd(trip, "h3")] });
  await openCoverTrip(page, trip);
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
  expect((await savedCovers(page)).logs).toEqual({ hall: "h3" });
  // The failed read is said as itself (spec/implementation-guidelines.md, "Errors"); dismissed here.
  await page.getByRole("alert").getByRole("button", { name: "Dismiss", exact: true }).click();
  await openLogViewer(page, "hall", hall, 3);
  await expect(coverLabel(page)).toBeVisible();
  await expect(useAutomatic(page)).toBeVisible();
  await closeLog(page);
  // The rule's photo stands in on the card, but the cover is still h3: h1 can be set as it.
  await openLogViewer(page, "hall", hall, 1);
  await expect(setAsCover(page)).toBeVisible();
  await expect(coverLabel(page)).toHaveCount(0);
});

// "While the trip has work running, its buttons wait, as Edit does".
test("the cover buttons wait while a save is running", async ({ page }) => {
  await installSaveControl(page);
  await openCoverTrip(page, coverTrip());
  await page.evaluate(() => { (window as unknown as { holdSaving: boolean }).holdSaving = true; });
  await openLogViewer(page, "hall", hall, 2);
  await setAsCover(page).click();
  await expect(coverButtons(page).first()).toBeVisible();
  for (const button of await coverButtons(page).all()) await expect(button).toBeDisabled();
  await page.evaluate(() => {
    const control = window as unknown as { holdSaving: boolean; releaseSaving?: () => void };
    control.holdSaving = false;
    control.releaseSaving?.();
  });
  await expect(useAutomatic(page)).toBeEnabled();
  await expect(coverLabel(page)).toBeVisible();
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h2" });
});

// "The viewer opened from the to-do list shows photos of several logs and has no cover control".
test("the to-do list's viewer has no cover control", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await openTodo(page);
  await openFrom(rowAt(page, "11:18"));
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyViewer(page).getByRole("button", { name: /^(Set as cover|Use automatic cover)/ })).toHaveCount(0);
  await expect(coverLabel(page)).toHaveCount(0);
});
