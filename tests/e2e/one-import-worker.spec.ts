import { expect, test } from "@playwright/test";
import { imported } from "./import-helpers";
import { decodeCounts, watchPhotoWork } from "./worker-helpers";
import { summary, importedNames, once, importWholeSet } from "./import-worker-shared";

// spec/features/photo-import.md, "Choosing photos": photos are read, and their stored copies
// written, a few at once in the background, away from the screen, so the map, panel and progress
// keep responding during a large import. spec/platform.md, "Work in the background": where the
// worker exists but fails to start, the import still completes on the page, with the same result,
// and its summary says the background photo reader could not start, with the error a click away
// ("When something fails"; implementation-guidelines.md, "Errors"). A browser with no background
// workers at all cannot draw the map either, so that silent case is tested in
// tests/photo-workers.test.ts only.
//
// Where the work ran is seen through stand-ins for the browser's decoder, on the page and in the
// photo worker (worker-helpers.ts): a photo decoded in the worker was read there.

// The fixtures' zone, so their times read as the spec says.
test.use({ timezoneId: "Asia/Taipei" });
test.setTimeout(120_000);
const never = Object.fromEntries(importedNames.map((n) => [n, 0]));

test("imports the whole fixture set with each photo read in the background, not on the page", async ({ page }) => {
  await watchPhotoWork(page);
  const run = await importWholeSet(page);

  // Each photo the trip keeps was decoded once, in the worker; none on the page.
  expect(decodeCounts(run.work.worker, importedNames)).toEqual(once);
  expect(decodeCounts(run.work.page, importedNames)).toEqual(never);
  expect(run.work.page.filter((d) => d.name !== undefined), "no chosen file decoded on the page").toEqual([]);
  // The stored copies were not encoded on the page either.
  expect(run.work.pageEncodes).toEqual([]);

  // The trip as saved is the fixture set's.
  expect(run.saved.tripIds).toHaveLength(1);
  expect(run.saved.tripJson.photos).toHaveLength(imported.length);
  expect(new Set(run.saved.tripJson.photos.map((p) => p.contentHash)).size).toBe(imported.length);
  expect(Object.keys(run.saved.photos)).toHaveLength(imported.length);
  await expect(summary(page)).not.toContainText("background photo reader");
});
