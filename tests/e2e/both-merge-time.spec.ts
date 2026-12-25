import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { utc } from "./edit-helpers";
import { beijingTrip, choose, dec15, expectNotChoosing, openConfirm, openMergeTrip, placeChoices, placeGroup, previewText, shot, timeChoice, timeChoices, timeGroup } from "./merge-helpers";
import { firstPhoto, setByYou, merge, savedAfter, before, expectChoices } from "./merge-time-shared";

// Choosing the time a merged log keeps: spec/features/timeline.md, "Merging logs", "Confirming" (the
// paragraph "When more than one time is offered": the times offered, their words, time order, where
// the choice starts, the preview following it, a failed save leaving the choice) and "The merged log"
// (its time: the first photo's keeps following the photos, any other is the user's). The trip,
// beijingTrip, and what the screens offer are in merge-helpers.ts; the rule's many cases are in
// src/domain/merge.test.ts and the words' in src/ui/merge-words.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- The Beijing case: a log of photos, then a log whose time the user set, at different places.

test("asks which time to keep, starting on the time set by you, and keeps the first photo's time when chosen", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await choose(page, "wfj", "duck");
  const dialog = await openConfirm(page, 2);

  // Both choices: the place first, then the time.
  await expect(placeChoices(dialog)).toHaveCount(2);
  await expect(timeGroup(dialog)).toBeVisible();
  expect(await before(placeGroup(dialog), timeGroup(dialog)), "the place is asked before the time").toBe(true);
  // In time order, each by its time and where it comes from.
  await expectChoices(timeChoices(dialog), [firstPhoto, setByYou]);
  // "the choice starts where the merged log's time would be without asking": the time set by you.
  await expect(timeChoice(dialog, setByYou)).toBeChecked();
  await expect(timeChoice(dialog, firstPhoto)).not.toBeChecked();
  await expect.poll(() => previewText(dialog)).toContain("18:00");
  await expect.poll(() => previewText(dialog)).toContain("set by you");
  await shot(page, "merge-time-choose.png");

  // "The preview follows the choice": the first photo's time is not set by you.
  await timeChoice(dialog, firstPhoto).check();
  await expect(timeChoice(dialog, firstPhoto)).toBeChecked();
  await expect(timeChoice(dialog, setByYou)).not.toBeChecked();
  await expect.poll(() => previewText(dialog)).toContain("15:10");
  await expect.poll(() => previewText(dialog)).not.toContain("set by you");

  await merge(dialog);
  await expectNotChoosing(page);
  await expect(logById(page, "duck")).toHaveCount(0);
  await expect(logById(page, "wfj")).toContainText("15:10");
  await expect(logById(page, "wfj")).not.toContainText("set by you");
  await expect(logById(page, "wfj")).toContainText("2 photos");

  const trip = await savedAfter(page, "duck");
  const made = trip.logs.find((l) => l.id === "wfj");
  expect(made?.time.instant).toBe(utc("15:10", dec15));
  expect(made?.timeSetByUser).toBeUndefined();
  expect(made?.photosSetByUser).toBe(true);
});
