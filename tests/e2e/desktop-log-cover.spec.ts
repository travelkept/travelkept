import { expect, test } from "@playwright/test";
import { mainPhoto } from "./card-helpers";
import { anyCoverControl, card, coverTrip, hall, openCoverTrip, openLogViewer, setAsCover } from "./cover-shared";
import { anyViewer, closeViewer } from "./group-helpers";
import { barCancel, expectNotChoosing, startMerging } from "./merge-helpers";

// A log's own cover while logs are being chosen: spec/features/timeline.md, "A log's own cover"
// ("The control is not shown while that log's edit form is open or while logs are being chosen").
// Only a desktop's cards keep their photos to open while logs are chosen.
test.use({ timezoneId: "Asia/Shanghai" });

test("the viewer opened while logs are being chosen has no cover control, and has it again after", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await startMerging(page);
  await mainPhoto(card(page, "hall")).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyCoverControl(page)).toHaveCount(0);
  await closeViewer(page).click();
  await expect(anyViewer(page)).toHaveCount(0);

  await barCancel(page).click();
  await expectNotChoosing(page);
  await openLogViewer(page, "hall", hall, 2);
  await expect(setAsCover(page)).toBeVisible();
});
