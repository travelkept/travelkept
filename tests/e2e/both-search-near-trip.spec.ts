import { expect, test } from "@playwright/test";
import { placeField, searchCalls } from "./add-place-helpers";
import { openShanghai, options } from "./search-near-trip-shared";

// Searching by name on a trip in Shanghai: spec/features/map.md, "By name", "A near match comes
// first" and "Traditional and Simplified Chinese find the same place". The user typed 豫園
// (Traditional) and was shown only shops of that name in Japan; the map data knows Yu Garden as
// 豫园 (Simplified). The fake search answers each text as Photon would (the ordering rules with
// many cases are in src/providers/ranked-search.test.ts).
test.use({ timezoneId: "Asia/Shanghai" });

test("豫園 typed in Traditional finds Yu Garden in Shanghai first", async ({ page }) => {
  await openShanghai(page);
  await placeField(page).fill("豫園");

  await expect(options(page).first()).toContainText("黄浦区");
  // The other script was searched too; the shops elsewhere are still listed, after it.
  expect((await searchCalls(page)).map((c) => c.text)).toEqual(expect.arrayContaining(["豫園", "豫园"]));
  await expect(options(page)).toHaveCount(6);
  await expect(options(page).nth(1)).toContainText("目黒区");
  await page.screenshot({ path: test.info().outputPath("search-near-trip.png"), animations: "disabled" });
});

// The field's text was clipped on a phone with the keyboard up: the sheet, at half a short
// window, squeezed the field below the height of its own text.
test("the field keeps its text whole on a short screen with suggestions", async ({ page }) => {
  const size = page.viewportSize();
  await page.setViewportSize({ width: size?.width ?? 412, height: 480 });
  await openShanghai(page);
  await placeField(page).fill("豫園");
  await expect(options(page).first()).toBeVisible();

  const fits = await placeField(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.clientHeight >= 40);
  expect(fits, "the field is tall enough for its text").toBe(true);
  await page.screenshot({ path: test.info().outputPath("search-short-screen.png"), animations: "disabled" });
});
