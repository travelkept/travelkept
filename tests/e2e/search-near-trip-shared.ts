import { type Page } from "@playwright/test";
import { answerSearchFor, openAddPlace, panel, type FakeResult, type Stored } from "./add-place-helpers";
import { openStoredTrip } from "./map-helpers";

// Steps shared by both-search-near-trip.spec.ts and one-search-near-trip.spec.ts.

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

export async function openShanghai(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date("2026-10-22T08:00:00Z"));
  await openStoredTrip(page, shanghai);
  await openAddPlace(page);
  await answerSearchFor(page, "豫園", japanShops, 0);
  await answerSearchFor(page, "豫园", simplifiedAnswer, 0);
}

export const options = (page: Page) => panel(page).getByRole("option");
