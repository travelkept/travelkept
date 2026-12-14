import { expect, test, type Page } from "@playwright/test";
import { answerSearchFor, openAddPlace, panel, placeField, searchCalls, type FakeResult, type Stored } from "./add-place-helpers";
import { openStoredTrip } from "./map-helpers";

// Searching by name on a trip in Shanghai: spec/features/map.md, "By name", "A near match comes
// first" and "Traditional and Simplified Chinese find the same place". The user typed 豫園
// (Traditional) and was shown only shops of that name in Japan; the map data knows Yu Garden as
// 豫园 (Simplified). The fake search answers each text as Photon would (the ordering rules with
// many cases are in src/providers/ranked-search.test.ts).
test.use({ timezoneId: "Asia/Shanghai" });

const storedLog = (id: string, instant: string, placeId: string) => ({
  id, time: { instant, zone: "+08:00", zoneSource: "metadata" }, createdAt: instant, placeId,
});

/** A day in Shanghai: the Bund, Xintiandi, Jing'an Temple. */
const shanghai: Stored = {
  trip: { id: "shanghai", name: "Shanghai", homeZone: "Asia/Shanghai" },
  places: [
    { id: "bund", lat: 31.24, lng: 121.49, name: "外滩", source: "manual" },
    { id: "xintiandi", lat: 31.2195, lng: 121.475, name: "新天地", source: "manual" },
    { id: "jingan", lat: 31.2235, lng: 121.4456, name: "静安寺", source: "manual" },
  ],
  logs: [
    storedLog("bund", "2026-10-22T01:00:00Z", "bund"),
    storedLog("xintiandi", "2026-10-22T04:00:00Z", "xintiandi"),
    storedLog("jingan", "2026-10-22T07:00:00Z", "jingan"),
  ],
};

/** What the search finds for 豫園: shops of that name in Japan, as the user saw. */
const japanShops: FakeResult[] = [
  { id: "osm:N9000000001", name: "豫園", line: "目黒区, 日本", lat: 35.6339, lng: 139.7157 },
  { id: "osm:N9000000002", name: "豫園", line: "名古屋市, 日本", lat: 35.1709, lng: 136.8815 },
  { id: "osm:N9000000003", name: "豫園", line: "高松市, 日本", lat: 34.3428, lng: 134.0466 },
  { id: "osm:N9000000004", name: "豫園", line: "千代田区, 日本", lat: 35.6938, lng: 139.7034 },
];
/** What it finds for 豫园: a shop in Japan first, as an exact name far away can outrank, then Yu Garden. */
const yuGarden: FakeResult = { id: "osm:W9000000010", name: "豫园", line: "安仁街, 黄浦区, 中国", lat: 31.2272, lng: 121.4921 };
const simplifiedAnswer: FakeResult[] = [
  { id: "osm:N9000000011", name: "豫园", line: "中央区, 日本", lat: 35.6717, lng: 139.765 },
  yuGarden,
];

async function openShanghai(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date("2026-10-22T08:00:00Z"));
  await openStoredTrip(page, shanghai);
  await openAddPlace(page);
  await answerSearchFor(page, "豫園", japanShops, 0);
  await answerSearchFor(page, "豫园", simplifiedAnswer, 0);
}

const options = (page: Page) => panel(page).getByRole("option");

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

test("豫园 typed in Simplified also puts Yu Garden first", async ({ page }) => {
  await openShanghai(page);
  await placeField(page).fill("豫园");

  await expect(options(page).first()).toContainText("黄浦区");
  await expect(options(page).nth(1)).toContainText("中央区");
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
