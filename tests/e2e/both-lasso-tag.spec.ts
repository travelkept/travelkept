import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { inBetweenTag, loopOnDay, openLassoTrip, site, startChoosing } from "./lasso-helpers";

// "Their cards carry a small 'in between' tag beside the checkbox" (spec/features/timeline.md,
// "Drawing around places"): small and beside it, inside the card, not a box of its own that pushes
// the card's title out.
test.use({ timezoneId: "Asia/Shanghai" });

test("the 'in between' tag is small, beside the checkbox and leaves the title in the card", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  const card = logById(page, "lunch");
  await card.scrollIntoViewIfNeeded();
  const [outer, box, tag, title] = [
    await card.boundingBox(),
    await card.getByRole("checkbox").boundingBox(),
    await inBetweenTag(page, "lunch").boundingBox(),
    await card.getByText("Wangfujing Snack Street", { exact: true }).boundingBox(),
  ];
  if (!outer || !box || !tag || !title) throw new Error("not rendered");
  expect(tag.x, "to the checkbox's right").toBeGreaterThanOrEqual(box.x + box.width);
  expect(tag.x - (box.x + box.width), "close to it").toBeLessThan(24);
  expect(Math.abs(tag.y + tag.height / 2 - (box.y + box.height / 2)), "on its line").toBeLessThan(6);
  expect(tag.height, "small").toBeLessThan(30);
  expect(title.x + title.width, "the title stays in the card").toBeLessThanOrEqual(outer.x + outer.width);
});
