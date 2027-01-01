import { expect, test } from "@playwright/test";
import { mainPhoto } from "./card-helpers";
import { card, changeCover, coverTrip, openCoverTrip } from "./cover-shared";
import { barCancel, expectNotChoosing, startMerging } from "./merge-helpers";

// A log's own cover while logs are being chosen: spec/features/timeline.md, "A log's own cover"
// ("Change cover": "It is not shown ... while logs are being chosen ("Choosing logs")"). Only a
// desktop's cards keep their photos in view while logs are chosen; a phone's sheet closes when
// choosing starts.
test.use({ timezoneId: "Asia/Shanghai" });

test("the cards offer no Change cover while logs are being chosen, and offer it again after", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await expect(changeCover(card(page, "hall"))).toBeVisible();

  await startMerging(page);
  await expect(mainPhoto(card(page, "hall"))).toBeVisible();
  await expect(changeCover(card(page, "hall"))).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change cover", exact: true })).toHaveCount(0);

  await barCancel(page).click();
  await expectNotChoosing(page);
  await expect(changeCover(card(page, "hall"))).toBeVisible();
});
