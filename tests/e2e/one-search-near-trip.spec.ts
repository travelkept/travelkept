import { expect, test } from "@playwright/test";
import { placeField } from "./add-place-helpers";
import { openShanghai, options } from "./search-near-trip-shared";

// Searching by name on a trip in Shanghai: spec/features/map.md, "By name", "A near match comes
// first" and "Traditional and Simplified Chinese find the same place". The user typed 豫園
// (Traditional) and was shown only shops of that name in Japan; the map data knows Yu Garden as
// 豫园 (Simplified). The fake search answers each text as Photon would (the ordering rules with
// many cases are in src/providers/ranked-search.test.ts).
test.use({ timezoneId: "Asia/Shanghai" });

test("豫园 typed in Simplified also puts Yu Garden first", async ({ page }) => {
  await openShanghai(page);
  await placeField(page).fill("豫园");

  await expect(options(page).first()).toContainText("黄浦区");
  await expect(options(page).nth(1)).toContainText("中央区");
});
