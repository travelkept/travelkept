import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { dragEvent, dragOver, dropOverlay, filesToDrop } from "./drop-helpers";
import { descriptionField, openEdit, saveButton } from "./edit-helpers";
import { mapArea, pin } from "./map-helpers";
import { allCheckboxes, barCancel, cards, checkbox, choose, chooseTwoOrMore, expectNotChoosing, installSaveControl, isDimmed, menuItem, mergeButton, mergeMenuItem, mergeTrip, mergeWith, openConfirm, openMergeTrip, reason, saveOrCancelFirst, saved, savedLog, startHeldExport, startMerging, tick, tripMenu } from "./merge-helpers";
import { mergeable, tripHeading, listHeading, expectUnchanged, openFromList } from "./merge-logs-shared";

// Merging logs by hand: spec/features/timeline.md, "Merging logs" (starting, choosing, what can be
// merged, confirming, the merged log), "Layout" (the back button's layers; the phone's "+" hidden
// while choosing), "Read-only view"; spec/concepts.md, "Invariants". The trip and what the screens
// offer are in merge-helpers.ts. The rule's many cases are in src/domain/merge.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- Starting.

// "Choosing": "every log gets a checkbox".
test("'Merge logs…' gives every log a checkbox named for its title and time, none ticked", async ({ page }) => {
  await openMergeTrip(page);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await startMerging(page);

  await expect(allCheckboxes(page)).toHaveCount(mergeTrip.logs.length);
  for (const { id } of mergeTrip.logs) await expect(checkbox(page, id)).not.toBeChecked();
  await expect(checkbox(page, "y10")).toHaveAccessibleName(/Yu Garden.*10:00/s);
  await expect(checkbox(page, "tea")).toHaveAccessibleName(/Teahouse.*13:00/s);
});

// "Choosing": a log written by hand and a log with a place to find get a checkbox too, as any
// log can be deleted; they are not dimmed.
test("a log written by hand and a place to find have a checkbox and can be ticked", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);

  for (const id of ["note", "find"]) {
    await tick(page, id);
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
});

// "What can be merged": "a chosen log that cannot be merged: '<title> at 15:10 has no photos' for
// one written by hand, '<title> at 15:10 has no place' for one without a place (a place to find
// included)", after "fewer than two chosen" and before "another log between them".
test("with a log written by hand chosen, 'Merge N logs' waits and says it has no photos", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await tick(page, "note");
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  // The place to find lies between them too, but the log that cannot be merged is named first.
  await tick(page, "y10");
  await expect(reason(page, "The Bund at 08:00 has no photos")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
  await expect(page.getByText(/between them/)).toHaveCount(0);
});

test("with a place to find chosen, 'Merge N logs' waits and says it has no point on the map", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "find", "y10");
  await expect(reason(page, "Dumpling shop at 08:30 has no point on the map")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();

  await checkbox(page, "find").click();
  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
});

// "naming the first such log ... (with its day, 'on Day 3 at 15:10', when the chosen logs are not
// all on one day), and adding 'and 2 more can't be merged' when there are more".
test("names the first log that cannot be merged with its day, and counts the rest", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y2", "find", "note");
  await expect(reason(page, "The Bund on Day 1 at 08:00 has no photos and 1 more can't be merged")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

test("with fewer than two chosen, 'Merge N logs' waits and says to choose two or more", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  await tick(page, "y10");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(reason(page, chooseTwoOrMore)).toHaveCount(0);
});

test("ticking a log again unticks it", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  await checkbox(page, "y11").click();
  await expect(checkbox(page, "y11")).not.toBeChecked();
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();
});

// ---- Logs without a place: "A log can be merged when it has at least one photo and does not have
// a place to find: one with a place, or one without a place, such as a log the to-do list holds
// for photos with no place".

// Every log gets a checkbox ("Choosing"); a note and a place to find can be ticked to delete them,
// and Merge then says why it waits ("What can be merged").
test("a log with photos and no place gets a checkbox and is not dimmed, as do a note and a place to find", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);

  for (const id of ["lost", "lost2"]) {
    await expect(checkbox(page, id)).toHaveCount(1);
    await expect(checkbox(page, id)).not.toBeChecked();
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
  await expect(checkbox(page, "lost")).toHaveAccessibleName(/Note.*09:30/s);
  for (const id of ["note", "find"]) {
    await expect(checkbox(page, id)).toHaveCount(1);
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
});

// ---- What can be merged: the line that says why "Merge N logs" waits.

// "Their places may differ": logs one after another at different places can be merged. The
// choice of place is in both-merge-places.spec.ts.
test("logs at different places one after another can be merged, with no line saying why not", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "tea");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(page.getByText(/are between them|is between them|different places/)).toHaveCount(0);
});

// "A log between them blocks whatever its place."
test("logs at different places with others between them name the first log in the way", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "tea");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, "Yu Garden at 11:00 and 1 more are between them")).toBeVisible();
});

test("a log at another place between them names it by title and time", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "y14");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, "Teahouse at 13:00 is between them")).toBeVisible();
});

// "A log between them blocks whatever its place, until it is chosen"; "and 2 more".
test("several logs in the way name the first and count the rest, a log at the same place included", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y14");
  await expect(reason(page, "Yu Garden at 11:00 and 2 more are between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

test("a log at the same place between them blocks until it is chosen", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y12");
  await expect(reason(page, "Yu Garden at 11:00 is between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(mergeButton(page)).toHaveText("Merge 3 logs");
});

// "with its day, 'on Day 3 at 15:10', when the chosen logs are not all on one day".
test("a log in the way is named with its day when the chosen logs are on different days", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "y2");
  await expect(reason(page, "Teahouse on Day 1 at 13:00 and 2 more are between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

// "Logs on different days can be merged."
test("merges logs on different days with nothing between them", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y15", "y2");
  await expect(mergeButton(page)).toBeEnabled();
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("15:00");
  await expect(dialog).toContainText("2 photos");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  await expect(logById(page, "y2")).toHaveCount(0);
  await expect(logById(page, "y15")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "y2")).toBe(false);
  const trip = await saved(page);
  expect(trip.photos.find((p) => p.id === "g1")?.logId).toBe("y15");
  expect(trip.logs.find((l) => l.id === "y15")).toMatchObject({ timeSetByUser: true, photosSetByUser: true });
});

// ---- The merged log's time.

// "When any chosen log has a time the user set, the earliest of those is kept instead and is the user's."
test("keeps a later log's time the user set, shown 'set by you' before and after merging", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y14", "y15");
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("15:00");
  await expect(dialog).toContainText("set by you");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  await expect(logById(page, "y15")).toHaveCount(0);
  await expect(logById(page, "y14")).toContainText("15:00");
  await expect(logById(page, "y14")).toContainText("set by you");
  await expect(logById(page, "y14")).toContainText("2 photos");
  await expect.poll(async () => (await savedLog(page, "y14"))?.timeSetByUser).toBe(true);
  const kept = await savedLog(page, "y14");
  expect(kept?.time.instant).toBe(mergeTrip.logs.find((l) => l.id === "y15")?.time.instant);
  expect(kept?.photosSetByUser).toBe(true);
});

// ---- Confirming.

test("Cancel in the confirmation goes back to choosing with the choice kept", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(mergeButton(page)).toBeEnabled();
  await expectUnchanged(page);
});

// "A save that fails shows the error and leaves the trip and the choice as they were."
test("a failed save shows the error and leaves the trip and the choice as they were", async ({ page }) => {
  await installSaveControl(page);
  await openMergeTrip(page);
  await choose(page, "y10", "y11", "y12");
  const dialog = await openConfirm(page, 3);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
  for (const id of ["y10", "y11", "y12"]) await expect(checkbox(page, id)).toBeChecked();
  await expect(logById(page, "y10")).toContainText("2 photos");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await expectUnchanged(page);
});

// "Layout": choosing is a layer of its own; back closes it, then leaves the trip.
test("back ends choosing, then leaves the trip", async ({ page }) => {
  await openFromList(page);
  await startMerging(page);
  await page.goBack();
  await expectNotChoosing(page);
  await expect(tripHeading(page)).toBeVisible();
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

test("after Cancel ends choosing, one back leaves the trip", async ({ page }) => {
  await openFromList(page);
  await choose(page, "y10");
  await barCancel(page).click();
  await expectNotChoosing(page);
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// ---- "Merge with…" from the edit form.

test("'Merge with…' closes the form and starts choosing with that log chosen", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await mergeWith(form).click();

  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(mergeButton(page)).toBeVisible();
  await expect(checkbox(page, "y11")).toBeChecked();
  for (const id of mergeable.filter((x) => x !== "y11")) await expect(checkbox(page, id)).not.toBeChecked();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();
  await tick(page, "y12");
  await expect(mergeButton(page)).toBeEnabled();
});

test("'Merge with…' waits while the form has changes, saying to save or cancel first", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await expect(mergeWith(form)).toBeEnabled();
  await expect(form.getByText(saveOrCancelFirst)).toHaveCount(0);

  await descriptionField(form).fill("Changed");
  await expect(mergeWith(form)).toBeDisabled();
  await expect(form.getByText(saveOrCancelFirst)).toBeVisible();
});

// "Layout": "Merge with…" closes the form (a layer) and starts choosing (another), leaving no step behind.
test("after 'Merge with…', back ends choosing and back again leaves the trip", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await mergeWith(form).click();
  await expect(checkbox(page, "y11")).toBeChecked();

  await page.goBack();
  await expectNotChoosing(page);
  await expect(tripHeading(page)).toBeVisible();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// "Read-only view": no merging logs.
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(cards(page).first()).toBeVisible();
  await tripMenu(page).click();
  await expect(menuItem(page, "Camera clocks").first()).toBeVisible();
  await expect(mergeMenuItem(page)).toHaveCount(0);
});

test("while choosing, no log can be edited and a log's sheet does not open", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await expect(page.locator("button:enabled").filter({ hasText: /^Edit$/ }).filter({ visible: true })).toHaveCount(0);
  // A card that cannot be merged opens nothing either: it is ticked, as any card is.
  await logById(page, "note").click();
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog", { name: "The Bund", exact: true })).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeChecked();
});

test("while choosing, dropped photos are not taken", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  const transfer = await filesToDrop(page, ["gps-and-zone.jpg"]);
  await dragOver(mapArea(page), transfer);
  await expect(dropOverlay(page)).toHaveCount(0);
  await dragEvent(mapArea(page), "drop", transfer);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toHaveCount(0);
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
  expect((await saved(page)).photos).toHaveLength(mergeTrip.photos.length);
});

test("while choosing, the pin card offers no Rename", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await pin(page, "Yu Garden, 6 visits").click();
  await expect(mapArea(page).getByRole("list", { name: "Yu Garden", exact: true })).toBeVisible();
  await expect(mapArea(page).getByRole("button", { name: "Rename", exact: true })).toHaveCount(0);
});

// "Confirming": "'Merge N logs' and the dialog's Merge wait while the trip has work running".
test("'Merge N logs' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await startHeldExport(page);
  await expect(mergeButton(page)).toBeDisabled();
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
});
