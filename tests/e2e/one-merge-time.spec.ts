import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { utc } from "./edit-helpers";
import { beijingTrip, choose, dec15, installSaveControl, openConfirm, openMergeTrip, placeChoice, placeChoices, placeGroup, previewText, saved, timeChoice, timeChoices, timeGroup } from "./merge-helpers";
import { firstPhoto, setByYou, merge, savedAfter, before, expectChoices } from "./merge-time-shared";

// Choosing the time a merged log keeps: spec/features/timeline.md, "Merging logs", "Confirming" (the
// paragraph "When more than one time is offered": the times offered, their words, time order, where
// the choice starts, the preview following it, a failed save leaving the choice) and "The merged log"
// (its time: the first photo's keeps following the photos, any other is the user's). The trip,
// beijingTrip, and what the screens offer are in merge-helpers.ts; the rule's many cases are in
// src/domain/merge.test.ts and the words' in src/ui/merge-words.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("changing the place keeps the time chosen, and the preview follows both", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "wfj", "duck");
  const dialog = await openConfirm(page, 2);
  await timeChoice(dialog, firstPhoto).check();

  const other = (await placeChoice(dialog, "Quanjude").isChecked()) ? "Wangfujing" : "Quanjude";
  await placeChoice(dialog, other).check();
  await expect(placeChoice(dialog, other)).toBeChecked();
  await expect(timeChoice(dialog, firstPhoto)).toBeChecked();
  await expect.poll(() => previewText(dialog)).toContain(other);
  await expect.poll(() => previewText(dialog)).toContain("15:10");
  await expect.poll(() => previewText(dialog)).not.toContain("set by you");

  await merge(dialog);
  const trip = await savedAfter(page, "duck");
  const made = trip.logs.find((l) => l.id === "wfj");
  expect(made?.placeId).toBe(other === "Quanjude" ? "quanjude" : "wangfujing");
  expect(made?.time.instant).toBe(utc("15:10", dec15));
  expect(made?.timeSetByUser).toBeUndefined();
});

// "otherwise the title of the log whose time it is"; "Any other time chosen is the user's".
test("offers a later log's time by its title, and keeping it makes the time set by you", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "palace", "wfj", "duck");
  const dialog = await openConfirm(page, 3);

  await expect(placeChoices(dialog)).toHaveCount(3);
  await expectChoices(timeChoices(dialog), ["14:02 · first photo", "15:10 · Wangfujing", setByYou]);
  await expect(timeChoice(dialog, setByYou)).toBeChecked();
  // "right below the choice of place and above the lines on names and distance".
  const apart = dialog.getByText(/^These places are \d+\.\d km apart$/);
  await expect(apart).toBeVisible();
  expect(await before(placeGroup(dialog), timeGroup(dialog)), "the place is asked before the time").toBe(true);
  expect(await before(timeGroup(dialog), apart), "the time is asked before the distance line").toBe(true);

  await timeChoice(dialog, "15:10 · Wangfujing").check();
  await expect.poll(() => previewText(dialog)).toContain("15:10");
  await expect.poll(() => previewText(dialog)).toContain("set by you");

  await merge(dialog);
  await expect(logById(page, "palace")).toContainText("15:10");
  await expect(logById(page, "palace")).toContainText("set by you");
  const trip = await savedAfter(page, "wfj");
  const made = trip.logs.find((l) => l.id === "palace");
  expect(made?.time.instant).toBe(utc("15:10", dec15));
  expect(made?.timeSetByUser).toBe(true);
});

// "with its day ('Tue 15 Dec · 18:00') when the times offered are not all on one day"; a log's own
// title names its time; the first photo's time is offered when no chosen log has it.
test("names the day of each time when they are not all on one day", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "duck", "hutong");
  const dialog = await openConfirm(page, 2);

  await expectChoices(timeChoices(dialog), [
    "Tue 15 Dec · 18:00 · set by you",
    "Tue 15 Dec · 18:05 · first photo",
    "Wed 16 Dec · 10:00 · Breakfast in the hutong",
  ]);
  await expect(timeChoice(dialog, "Tue 15 Dec · 18:00 · set by you")).toBeChecked();

  await timeChoice(dialog, "Tue 15 Dec · 18:05 · first photo").check();
  await expect.poll(() => previewText(dialog)).toContain("18:05");
  await expect.poll(() => previewText(dialog)).not.toContain("set by you");
  await merge(dialog);

  const trip = await savedAfter(page, "hutong");
  const made = trip.logs.find((l) => l.id === "duck");
  expect(made?.time.instant).toBe(utc("18:05", dec15));
  expect(made?.timeSetByUser).toBeUndefined();
});

// "so a user who does not touch it gets the same log".
test("a merge without touching the time keeps the time set by you", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "wfj", "duck");
  const dialog = await openConfirm(page, 2);
  await merge(dialog);

  await expect(logById(page, "wfj")).toContainText("18:00");
  await expect(logById(page, "wfj")).toContainText("set by you");
  const trip = await savedAfter(page, "duck");
  const made = trip.logs.find((l) => l.id === "wfj");
  expect(made?.time.instant).toBe(utc("18:00", dec15));
  expect(made?.timeSetByUser).toBe(true);
});

// "When more than one time is offered": logs at the same instant offer one, so the time is not asked.
test("logs at the same time ask only for the place", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "hutong", "drum");
  const dialog = await openConfirm(page, 2);
  await expect(placeChoices(dialog)).toHaveCount(2);
  await expect(timeGroup(dialog)).toHaveCount(0);
  await expect(timeChoices(dialog)).toHaveCount(0);
  await expect.poll(() => previewText(dialog)).toContain("10:00");
});

// "A save that fails shows the error and leaves the trip and the choice as they were."
test("a failed save keeps the time chosen", async ({ page }) => {
  await installSaveControl(page);
  await openMergeTrip(page, beijingTrip);
  await choose(page, "wfj", "duck");
  const dialog = await openConfirm(page, 2);
  await timeChoice(dialog, firstPhoto).check();
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(dialog).toBeVisible();
  await expect(timeChoice(dialog, firstPhoto)).toBeChecked();
  await expect.poll(() => previewText(dialog)).not.toContain("set by you");
  expect((await saved(page)).logs.map((l) => l.id).sort()).toEqual(beijingTrip.logs.map((l) => l.id).sort());

  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await merge(dialog);
  const trip = await savedAfter(page, "duck");
  const made = trip.logs.find((l) => l.id === "wfj");
  expect(made?.time.instant).toBe(utc("15:10", dec15));
  expect(made?.timeSetByUser).toBeUndefined();
});
