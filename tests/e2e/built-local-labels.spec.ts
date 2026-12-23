import { devices, expect, test, type Page } from "@playwright/test";
import jpeg from "jpeg-js";
import { mapArea, openStoredTrip, pin, settledCentre, type StoredTrip } from "./map-helpers";
import { stubNetwork } from "./openfreemap-helpers";

// Labels in the local language (spec/features/map.md, "Map provider", "Labels in the local
// language"): labels on the map (places, roads, points of interest, water) show each thing's own
// name, as on the signs there, whatever the device's language. The built app draws OpenFreeMap's
// map, answered from tests/fixtures/map (openfreemap-helpers.ts): a style whose label layers read
// English or Latin names first, as OpenFreeMap's own do, and tiles (`npm run map-fixtures`,
// scripts/make-map-fixtures.mjs) where each thing in Kyoto and Beijing has its own name in
// Chinese or Japanese and Latin and English ones too. The fonts are answered empty, so a label in
// Latin letters draws nothing, while one in Chinese or Japanese is drawn by the browser's own font:
// pixels in a layer's colour at a thing's point show the label there is its own name. The device
// is set to English, so labels in the device's language would draw nothing.
//
// Each label layer of the fixture style draws in its own colour, which nothing else on the map uses.
// That the label reads its own name, then Latin, then English, is in src/providers/base-map.test.ts.

const colours = { place: [255, 0, 255], poi: [255, 128, 0], water: [0, 255, 255], road: [0, 255, 0] } as const;
type Colour = readonly [number, number, number];

interface Labelled {
  /** Which layer's colour it is drawn in. */
  colour: Colour;
  lat: number;
  lng: number;
  /** Its own name, as the tiles hold it; drawn only if the label shows it. */
  name: string;
}

// The things in the fixture tiles, as scripts/make-map-fixtures.mjs places them.
const kyotoLabels: Labelled[] = [
  { colour: colours.place, lat: 34.999, lng: 135.755, name: "京都市" },
  { colour: colours.poi, lat: 34.9855, lng: 135.7585, name: "京都駅" },
  { colour: colours.poi, lat: 34.9949, lng: 135.785, name: "清水寺" },
  { colour: colours.water, lat: 34.99, lng: 135.772, name: "鴨川" },
];
const beijingLabels: Labelled[] = [
  { colour: colours.place, lat: 39.925, lng: 116.387, name: "北京市" },
  { colour: colours.poi, lat: 39.9163, lng: 116.3972, name: "故宫博物院" },
  { colour: colours.water, lat: 39.92, lng: 116.407, name: "筒子河" },
];


/** Two places at the corners of the labelled things, north-west and south-east, so the map shows them all between. */
function cornersTrip(id: string, name: string, zone: string, offset: string, nw: { lat: number; lng: number }, se: { lat: number; lng: number }): StoredTrip {
  const stamp = (instant: string) => ({ time: { instant, zone: offset, zoneSource: "metadata" }, createdAt: instant });
  return {
    trip: { id, name, homeZone: zone },
    places: [
      { id: "nw", ...nw, name: "North-west", source: "manual" },
      { id: "se", ...se, name: "South-east", source: "manual" },
    ],
    logs: [
      { id: "nw-log", ...stamp("2026-12-06T00:00:00Z"), placeId: "nw" },
      { id: "se-log", ...stamp("2026-12-06T03:00:00Z"), placeId: "se" },
    ],
  };
}
const kyoto = { trip: cornersTrip("kyoto-labels", "Kyoto labels", "Asia/Tokyo", "+09:00", { lat: 35.005, lng: 135.735 }, { lat: 34.975, lng: 135.805 }), labels: kyotoLabels, road: true };
const beijing = { trip: cornersTrip("beijing-labels", "Beijing labels", "Asia/Shanghai", "+08:00", { lat: 39.932, lng: 116.375 }, { lat: 39.9, lng: 116.42 }), labels: beijingLabels, road: true };

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * Where a point is on screen, read from the two corner pins: the map is flat and north up, so
 * longitude and Mercator northing are each linear across it.
 */
async function projection(page: Page, trip: StoredTrip) {
  const [nw, se] = trip.places;
  if (!nw || !se) throw new Error("the trip has two corners");
  const [a, b] = [await settledCentre(pin(page, nw.name)), await settledCentre(pin(page, se.name))];
  return (lat: number, lng: number) => ({
    x: a.x + ((lng - nw.lng) * (b.x - a.x)) / (se.lng - nw.lng),
    y: a.y + ((mercator(lat) - mercator(nw.lat)) * (b.y - a.y)) / (mercator(se.lat) - mercator(nw.lat)),
  });
}

/** How many pixels inside `clip` (cut to the window) are drawn in `colour`. */
async function pixelsIn(page: Page, colour: Colour, clip: { x: number; y: number; width: number; height: number }): Promise<number> {
  const view = page.viewportSize();
  if (!view) throw new Error("no viewport");
  const x = Math.max(0, clip.x);
  const y = Math.max(0, clip.y);
  const width = Math.min(view.width, clip.x + clip.width) - x;
  const height = Math.min(view.height, clip.y + clip.height) - y;
  if (width < 1 || height < 1) return 0;
  const shot = await page.screenshot({ type: "jpeg", quality: 100, scale: "css", animations: "disabled", clip: { x, y, width, height } });
  const { data } = jpeg.decode(shot, { useTArray: true });
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.hypot((data[i] ?? 0) - colour[0], (data[i + 1] ?? 0) - colour[1], (data[i + 2] ?? 0) - colour[2]) < 80) n += 1;
  }
  return n;
}

async function openCity(page: Page, city: typeof kyoto): Promise<void> {
  await openStoredTrip(page, city.trip, "./");
  expect(await page.evaluate(() => navigator.language)).toBe("en-US");
  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  for (const p of city.trip.places) await expect(pin(page, p.name)).toBeVisible();
}

/** Each thing's label is drawn at its point, so it is in its own name: one in English would draw nothing. */
async function expectOwnNamesDrawn(page: Page, city: typeof kyoto): Promise<void> {
  const at = await projection(page, city.trip);
  for (const label of city.labels) {
    const p = at(label.lat, label.lng);
    const around = { x: p.x - 90, y: p.y - 60, width: 180, height: 120 };
    await expect.poll(() => pixelsIn(page, label.colour, around), { message: `${label.name}'s label is drawn at its point`, timeout: 15_000 }).toBeGreaterThan(15);
  }
  if (city.road) {
    const map = await mapArea(page).boundingBox();
    if (!map) throw new Error("the map is not rendered");
    await expect.poll(() => pixelsIn(page, colours.road, map), { message: "the road's label is drawn", timeout: 15_000 }).toBeGreaterThan(15);
  }
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

function labelTests() {
  test("labels Kyoto in its own names, on a device set to English: 京都駅, 清水寺, 鴨川", async ({ page, context }) => {
    const seen = await stubNetwork(context);
    await openCity(page, kyoto);
    await expectOwnNamesDrawn(page, kyoto);
    await shot(page, "built-labels-kyoto.png");
    expect(seen.refused).toEqual([]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("labels Beijing in its own names, on a device set to English: 故宫博物院, 长安街", async ({ page, context }) => {
    const seen = await stubNetwork(context);
    await openCity(page, beijing);
    await expectOwnNamesDrawn(page, beijing);
    await shot(page, "built-labels-beijing.png");
    expect(seen.refused).toEqual([]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test.describe("at desktop size", () => {
  test.use({ locale: "en-US" });
  labelTests();
});

// The built project runs at desktop size; a phone's map is smaller, its labels the same.
test.describe("at phone size", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
  test.use({ locale: "en-US", viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  labelTests();
});
