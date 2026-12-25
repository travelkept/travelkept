import { expect, test } from "@playwright/test";
import { allowDecodes, chooseImport, createTrip, emptyImport, emptyPanel, fixturePaths, holdDecodes, importProgress, installDecodeGate, progressCount, progressStates, releaseDecodes, watchProgress } from "./import-helpers";
import { summary, twoVisits, countsOf, installSaveFailure, failSaving } from "./import-progress-shared";

// An import's progress: spec/features/timeline.md, "Layout" and "Adding to a trip" ("While photos
// import"); spec/features/photo-import.md, "Choosing photos" (the count) and "After import" (the
// to-do list is not offered while photos import). While photos import, the progress takes the
// place of the empty panel, or of the cards: "Importing photos", "3 of 12" and a bar, then
// "Placing photos…" while the photos are placed and saved, until the summary opens.
//
// The steps can be quick, so the browser's decoding of pictures and its writes are held, as a slow
// device would hold them, to look at each step; every state shown is also recorded as it appears.
test.use({ timezoneId: "Asia/Taipei" });

// photo-import.md, "Choosing photos": "The count counts every file chosen or dropped, skipped ones
// too", "how many files are done".
test("counts every file chosen, skipped ones too, and only files that are done", async ({ page }) => {
  await installDecodeGate(page);
  await createTrip(page);
  const paths = [...fixturePaths(), ...fixturePaths(["notes.txt", "clip.mp4"])];
  const total = paths.length;
  await watchProgress(page);

  await holdDecodes(page);
  await chooseImport(page, paths);
  // No picture is decoded yet, so no file is done.
  await expect(progressCount(page)).toHaveText(`0 of ${String(total)}`);
  await allowDecodes(page, 1);
  await expect(progressCount(page)).toHaveText(`1 of ${String(total)}`);
  await releaseDecodes(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(summary(page)).toContainText("2 files skipped: not photos");

  const counts = countsOf(await progressStates(page), total);
  expect(counts.length, "the import showed its progress").toBeGreaterThan(1);
  for (let i = 1; i < counts.length; i++) expect(counts[i], `count ${String(i)} never goes back`).toBeGreaterThanOrEqual(counts[i - 1] ?? 0);
  expect(Math.max(...counts)).toBeLessThanOrEqual(total);
});

test("shows the error and the empty trip again when saving fails while photos are placed", async ({ page }) => {
  await installSaveFailure(page);
  await createTrip(page);
  await failSaving(page);
  await watchProgress(page);

  await chooseImport(page, fixturePaths(twoVisits));

  await expect(page.getByRole("alert")).toContainText("Couldn't save the imported photos", { timeout: 30_000 });
  expect(await progressStates(page)).toContain("Placing photos…");
  await expect(importProgress(page)).toHaveCount(0);
  await expect(emptyPanel(page)).toBeVisible();
  await expect(emptyImport(page)).toBeEnabled();
  await expect(summary(page)).toHaveCount(0);
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
});
