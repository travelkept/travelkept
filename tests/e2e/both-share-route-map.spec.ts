import { expect, test, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { goOffline } from "./map-helpers";
import { serverError, stubNetwork, type Seen } from "./openfreemap-helpers";
import { chinaCities, cityFromStart, groupBlock, logBox, next, openChina, openShare, openStops, settledModel, shareModel, shareShot, stepTwo, textsOfRole, type ShareBox, type ShareModel } from "./share-helpers";

// A real map behind the shared trip route (spec/features/sharing.md, "Trip route", "Reading it on
// a phone", "Privacy"; spec/features/map.md, "What is sent"; the route-map plan and its revisions 1
// and 2), at phone and desktop sizes. The development server's e2e mode draws the trip's map and
// the image's map from OpenFreeMap when the page sets `window.e2eBaseMap = "openfreemap"` before it
// loads; every request to tiles.openfreemap.org is answered from tests/fixtures/map and every other
// one off the app's origin refused (openfreemap-helpers.ts). The fixture tiles hold roads, water and
// parks in Beijing and Shanghai, and in Beijing one small red square (the `park` of class "check",
// scripts/make-map-fixtures.mjs) at a place no dot, line or tile covers: finding it at the point the
// model's map view puts it shows the map lies where the dots say.
//
// Where a dot stands and how the map is fitted, with every case, is in src/domain/share-route.test.ts.
// The fallback's words, and its error when online, are checked here.
test.use({ timezoneId: "Asia/Shanghai" });

const credit = "OpenFreeMap © OpenMapTiles Data from OpenStreetMap";
const loading = "Loading map…";
const offlineNote = "Map not available offline: a drawn background is used";
const noWebGLNote = "This browser can't draw the map: a drawn background is used";
const failedNote = "Map couldn't load: a drawn background is used";
/** The error notice of a map that could not load, not of its data ("Couldn't load the map's data"). */
const mapError = /Couldn't load the map(?!'s data)/;
const dataError = /Couldn't load the map's data/;

// Kept in step with scripts/make-map-fixtures.mjs: the red square's centre.
const check = { lat: 39.935, lng: 116.397 };

/** Six stops in Beijing from chinaTrip(), days 1 and 2, spread over a few km, and where they are. */
const beijingStops: Record<string, { lat: number; lng: number }> = {
  "Tiananmen Square": { lat: 39.9055, lng: 116.3976 },
  "Jingshan Park": { lat: 39.9255, lng: 116.3966 },
  "Temple of Heaven": { lat: 39.8822, lng: 116.4066 },
  "Lama Temple": { lat: 39.947, lng: 116.417 },
  Nanluoguxiang: { lat: 39.937, lng: 116.403 },
  "Peking duck": { lat: 39.899, lng: 116.397 },
};
const shanghaiStops = ["The Bund", "Yu Garden", "Nanjing Road", "Shanghai Tower"];

const cors = { "access-control-allow-origin": "*" };

/** Before the page loads: the app draws its maps from OpenFreeMap, as outside the tests. */
async function onOpenFreeMap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.assign(window, { e2eBaseMap: "openfreemap" });
  });
}

/** Waits until nothing more is asked of OpenFreeMap for a while, so what follows is asked by what the test does next. */
async function quiet(seen: Seen): Promise<number> {
  let last = -1;
  await expect
    .poll(
      () => {
        const now = seen.openFreeMap.length;
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [700], timeout: 20_000, message: "the trip's map has stopped asking OpenFreeMap" },
    )
    .toBe(true);
  return seen.openFreeMap.length;
}

/** Sets the app up on OpenFreeMap's fixtures, opens the China trip and waits until its map is settled. */
async function openOnMap(page: Page, context: BrowserContext): Promise<Seen> {
  await cityFromStart(page, { split: chinaCities });
  await onOpenFreeMap(page);
  const seen = await stubNetwork(context);
  await openChina(page);
  await quiet(seen);
  return seen;
}

/** Opens the share dialog, ticks the logs titled, and goes on to step 2. */
async function shareOf(page: Page, titles: readonly string[]): Promise<Locator> {
  const one = await openShare(page);
  for (const title of titles) await logBox(one, title).click();
  return next(page);
}

const actions = (two: Locator) => two.getByRole("button", { name: /^(Share|Download|Copy image)$/ });

async function expectActions(two: Locator, enabled: boolean): Promise<void> {
  const buttons = actions(two);
  await expect(buttons.first()).toBeVisible();
  for (const button of await buttons.all()) {
    if (enabled) await expect(button).toBeEnabled();
    else await expect(button).toBeDisabled();
  }
}

/** Once the image is built on the map: the model shows the map, every part with its view. */
async function mapModel(page: Page): Promise<ShareModel> {
  await expect.poll(async () => (await shareModel(page))?.route?.decoration, { message: "the route lies on the map", timeout: 15_000 }).toBe(false);
  const model = await settledModel(page);
  expect(model.route?.parts.every((p) => p.map !== undefined)).toBe(true);
  return model;
}

// ---- Where a place falls on a part's map: Web Mercator, a world 512 px wide at zoom 0, drawn at
// 2.5 times, the view's centre at the middle of the part's box.

const worldX = (lng: number) => (lng + 180) / 360;
const worldY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
function onMap(part: { box: ShareBox; map?: { center: { lat: number; lng: number }; zoom: number } }, at: { lat: number; lng: number }) {
  if (!part.map) throw new Error("the part has no map");
  const scale = 512 * 2.5 * 2 ** part.map.zoom;
  let dx = worldX(at.lng) - worldX(part.map.center.lng);
  dx -= Math.round(dx);
  return { x: part.box.x + part.box.width / 2 + dx * scale, y: part.box.y + part.box.height / 2 + (worldY(at.lat) - worldY(part.map.center.lat)) * scale };
}

/** The space between a part's tile columns, shrunk by a dot's width: where every dot's centre lies. */
function fitArea(model: ShareModel, part: number): ShareBox {
  const route = model.route;
  const box = route?.parts[part]?.box;
  if (!route || !box) throw new Error("no such part");
  const centre = box.x + box.width / 2;
  const tiles = route.tiles.filter((t) => t.part === part).map((t) => t.box);
  const left = Math.max(box.x, ...tiles.filter((t) => t.x + t.width / 2 < centre).map((t) => t.x + t.width));
  const right = Math.min(box.x + box.width, ...tiles.filter((t) => t.x + t.width / 2 >= centre).map((t) => t.x));
  const margin = 2 * (route.dots[0]?.radius ?? 22);
  return { x: left + margin, y: box.y + margin, width: right - left - 2 * margin, height: box.height - 2 * margin };
}

// ---- The preview's pixels, read from its canvas in the image's own pixels.

interface Pixels {
  width: number;
  height: number;
  data: number[];
}

/** The preview's pixels in `box` (image pixels), scaled to the canvas's size. */
async function previewPixels(page: Page, imageWidth: number, box: ShareBox): Promise<Pixels> {
  return page.evaluate(
    ({ imageWidth, box }) => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Preview"]');
      if (!canvas) throw new Error("no preview canvas");
      const context = canvas.getContext("2d");
      if (!context) throw new Error("the preview is not a 2D canvas");
      const k = canvas.width / imageWidth;
      const [x, y] = [Math.round(box.x * k), Math.round(box.y * k)];
      const [width, height] = [Math.max(1, Math.round(box.width * k)), Math.max(1, Math.round(box.height * k))];
      return { width, height, data: [...context.getImageData(x, y, width, height).data] };
    },
    { imageWidth, box },
  );
}

/** Whether the preview is empty: no size, or every pixel alike. */
async function previewEmpty(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Preview"]');
    if (!canvas || canvas.width === 0 || canvas.height === 0) return true;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("the preview is not a 2D canvas");
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 4; i < data.length; i += 4) {
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2] || data[i + 3] !== data[3]) return false;
    }
    return true;
  });
}

/** How many pixels are the check square's red, muted by the light theme's wash: red well above green and blue. */
function reddish(p: Pixels): number {
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const [r, g, b] = [p.data[i] ?? 0, p.data[i + 1] ?? 0, p.data[i + 2] ?? 0];
    if (r - g > 60 && r - b > 60) n += 1;
  }
  return n;
}

const square = (at: { x: number; y: number }, half: number): ShareBox => ({ x: at.x - half, y: at.y - half, width: 2 * half, height: 2 * half });

/** The mean colour of the pixels. */
function mean(p: Pixels): [number, number, number] {
  const sum = [0, 0, 0];
  const n = p.data.length / 4;
  for (let i = 0; i < p.data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (p.data[i + c] ?? 0);
  return [(sum[0] ?? 0) / n, (sum[1] ?? 0) / n, (sum[2] ?? 0) / n];
}

/** How many pixels are the fixture's magenta place label, muted: red and blue well above green. */
function magenta(p: Pixels): number {
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const [r, g, b] = [p.data[i] ?? 0, p.data[i + 1] ?? 0, p.data[i + 2] ?? 0];
    if (r - g > 50 && b - g > 50) n += 1;
  }
  return n;
}

/** The lightest and darkest pixel round the middle of the longest leader, over the map between the tile columns. */
async function leaderPixels(page: Page, model: ShareModel): Promise<{ lightest: number; darkest: number }> {
  const leaders = model.route?.leaders ?? [];
  const longest = leaders.reduce<(typeof leaders)[number] | undefined>((a, l) => (!a || Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y) > Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y) ? l : a), undefined);
  if (!longest) throw new Error("no leader");
  const mid = { x: (longest.from.x + longest.to.x) / 2, y: (longest.from.y + longest.to.y) / 2 };
  const p = await previewPixels(page, model.width, square(mid, 4));
  const lum: number[] = [];
  for (let i = 0; i < p.data.length; i += 4) lum.push(0.299 * (p.data[i] ?? 0) + 0.587 * (p.data[i + 1] ?? 0) + 0.114 * (p.data[i + 2] ?? 0));
  return { lightest: Math.max(...lum), darkest: Math.min(...lum) };
}

/** Whether a frame is drawn round the part: a line 8 px outside its box's left edge, darker than the paper beyond it. */
async function framed(page: Page, model: ShareModel, part: number): Promise<boolean> {
  const box = model.route?.parts[part]?.box;
  if (!box) throw new Error("no such part");
  const y = box.y + box.height / 2;
  const line = mean(await previewPixels(page, model.width, { x: box.x - 10, y, width: 4, height: 40 }));
  const paper = mean(await previewPixels(page, model.width, { x: box.x - 20, y, width: 4, height: 40 }));
  return Math.abs(line[0] - paper[0]) > 12;
}

// ---- Answers held back or refused, for what the image's map asks once the trip's map is settled.

const openFreeMapStyle = "https://tiles.openfreemap.org/styles/**";
const openFreeMapTiles = /^https:\/\/tiles\.openfreemap\.org\/planet\/.*\.pbf$/;
const wait = (ms: number) => new Promise((go) => setTimeout(go, ms));

test.describe("a trip route on OpenFreeMap's map", () => {
  test("lies on the map of its city, the dots at their places, credited, the map asked for its area", async ({ page, context }) => {
    const seen = await openOnMap(page, context);
    const before = seen.openFreeMap.length;
    const two = await shareOf(page, Object.keys(beijingStops));

    const model = await mapModel(page);
    const route = model.route;
    const part = route?.parts[0];
    if (!route || !part) throw new Error("no route");
    expect(route.parts).toHaveLength(1);
    expect(await textsOfRole(page, "credit")).toEqual([credit]);

    // Every dot at its place on the map (they are far enough apart that none moved).
    const titles = Object.keys(beijingStops);
    for (const dot of route.dots) {
      const place = beijingStops[titles[dot.number - 1] ?? ""];
      if (!place) throw new Error(`no stop for dot ${String(dot.number)}`);
      const spot = onMap(part, place);
      expect(Math.hypot(dot.x - spot.x, dot.y - spot.y), `dot ${String(dot.number)}`).toBeLessThanOrEqual(1);
    }

    // The red square is drawn where the map's view puts it, inside the space the dots keep to.
    const at = onMap(part, check);
    const fit = fitArea(model, 0);
    expect(at.x > fit.x && at.x < fit.x + fit.width && at.y > fit.y && at.y < fit.y + fit.height, "the check square lies between the columns").toBe(true);
    for (const d of route.dots) expect(Math.hypot(d.x - at.x, d.y - at.y), `dot ${String(d.number)} clear of the check square`).toBeGreaterThan(d.radius + 20);
    await expectActions(two, true);
    await expect.poll(async () => reddish(await previewPixels(page, model.width, square(at, 3))), { message: "the check square is drawn at its point" }).toBeGreaterThanOrEqual(30);
    for (const [dx, dy] of [[-24, 0], [24, 0], [0, -24], [0, 24]] as const) {
      expect(reddish(await previewPixels(page, model.width, square({ x: at.x + dx, y: at.y + dy }, 3))), `no red ${String(dx)}, ${String(dy)} px off`).toBe(0);
    }
    // Muted: the square's pure red is paler, under less colour and a wash, yet still red.
    const [r, g] = mean(await previewPixels(page, model.width, square(at, 2)));
    expect(r, "the red is muted").toBeLessThan(235);
    expect(g, "the red is washed").toBeGreaterThan(40);
    expect(r - g, "still red").toBeGreaterThan(60);
    // The place's label reads its own name, 北京市, in the fixture style's magenta (built-local-labels.spec.ts).
    const label = onMap(part, { lat: 39.925, lng: 116.387 });
    expect(magenta(await previewPixels(page, model.width, { x: label.x - 50, y: label.y - 25, width: 100, height: 50 })), "北京市 is on the map").toBeGreaterThan(10);
    expect(await framed(page, model, 0), "a lone part with a map is framed").toBe(true);

    await expect(two.getByText(loading)).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(seen.refused).toEqual([]);
    expect(seen.openFreeMap.length, "the image's map asked OpenFreeMap").toBeGreaterThan(before);
  });

  test("draws eight stops in one city on one map", async ({ page, context }) => {
    const seen = await openOnMap(page, context);
    const one = await openShare(page);
    await openStops(groupBlock(one, "palace")).click();
    for (const title of [...Object.keys(beijingStops), "Meridian Gate", "Gate of Divine Prowess"]) await logBox(one, title).click();
    const two = await next(page);

    const route = (await mapModel(page)).route;
    expect(route?.parts).toHaveLength(1);
    expect(route?.dots).toHaveLength(8);
    await expectActions(two, true);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(seen.refused).toEqual([]);
    await shareShot(page, "share-route-map-one-city.png");
  });

  test("gives Beijing and Shanghai a map each", async ({ page, context }) => {
    const seen = await openOnMap(page, context);
    await shareOf(page, [...Object.keys(beijingStops).slice(2), ...shanghaiStops]);

    const model = await mapModel(page);
    expect(model.route?.parts).toHaveLength(2);
    expect(model.route?.parts[0]?.map?.center.lat).toBeCloseTo(39.9, 0);
    expect(model.route?.parts[1]?.map?.center.lat).toBeCloseTo(31.2, 0);
    expect(await textsOfRole(page, "credit")).toEqual([credit]);
    expect(seen.refused).toEqual([]);
    await shareShot(page, "share-route-map-two-cities.png");
  });

  test("draws the map darker in the dark theme", async ({ page, context }) => {
    await openOnMap(page, context);
    const two = await shareOf(page, Object.keys(beijingStops));
    await mapModel(page);
    const light = await mapModel(page);
    const lightPart = light.route?.parts[0];
    if (!lightPart) throw new Error("no route");
    const [lightRed] = mean(await previewPixels(page, light.width, square(onMap(lightPart, check), 2)));
    // In the light theme a leader is a grey line, darker than the pale map round it.
    expect((await leaderPixels(page, light)).darkest, "a leader reads on the light map").toBeLessThan(175);
    await two.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect.poll(async () => (await shareModel(page))?.theme).toBe("dark");
    const model = await mapModel(page);
    const part = model.route?.parts[0];
    if (!part) throw new Error("no route");
    // Under the dark theme's darker wash the red square is darker than in the light theme, and still red.
    await expect
      .poll(async () => mean(await previewPixels(page, model.width, square(onMap(part, check), 2)))[0], { message: "the map is washed darker" })
      .toBeLessThan(lightRed - 40);
    const [r, g] = mean(await previewPixels(page, model.width, square(onMap(part, check), 2)));
    expect(r - g, "still red").toBeGreaterThan(30);
    // In the dark theme a leader is a light line, edged dark, that stands out over the darkened map.
    const leader = await leaderPixels(page, model);
    expect(leader.lightest, "a leader is light on the dark map").toBeGreaterThan(170);
    expect(leader.lightest - leader.darkest, "and edged dark").toBeGreaterThan(110);
    await expectActions(two, true);
    await shareShot(page, "share-route-map-dark.png");
  });

  test("keeps the credit with the TravelKept mark off", async ({ page, context }) => {
    await openOnMap(page, context);
    const two = await shareOf(page, Object.keys(beijingStops));
    await mapModel(page);
    await two.getByRole("checkbox", { name: "TravelKept mark", exact: true }).uncheck();
    await expect.poll(() => textsOfRole(page, "mark")).toEqual([]);
    expect(await textsOfRole(page, "credit")).toEqual([credit]);
  });

  test("says it is loading the map, with the preview empty and nothing to share, until the map is drawn", async ({ page, context }) => {
    await openOnMap(page, context);
    // Every answer from OpenFreeMap now comes 1.5 s late.
    await context.route("https://tiles.openfreemap.org/**", async (route) => {
      await wait(1500);
      await route.fallback();
    });
    const two = await shareOf(page, Object.keys(beijingStops));

    await expect(two.getByText(loading)).toBeVisible();
    expect(await previewEmpty(page)).toBe(true);
    await expectActions(two, false);
    await expect(two.getByText(loading)).toHaveCount(0, { timeout: 15_000 });
    await expectActions(two, true);
    await mapModel(page);
    expect(await previewEmpty(page)).toBe(false);

    // Another shape needs maps of other sizes: the preview empties again while they are drawn.
    await two.getByRole("radio", { name: "1:1", exact: true }).click();
    await expect(two.getByText(loading)).toBeVisible();
    expect(await previewEmpty(page)).toBe(true);
    await expectActions(two, false);
    await expect(two.getByText(loading)).toHaveCount(0, { timeout: 15_000 });
    await expectActions(two, true);
    await mapModel(page);
  });

  test("asks nothing of the map's service with the place hidden, and draws no map", async ({ page, context }) => {
    const seen = await openOnMap(page, context);
    const two = await shareOf(page, Object.keys(beijingStops));
    await mapModel(page);
    const before = await quiet(seen);

    await two.getByRole("radio", { name: "Hidden", exact: true }).click();
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    await two.getByRole("radio", { name: "1:1", exact: true }).click();
    await expect.poll(async () => (await shareModel(page))?.width === (await shareModel(page))?.height).toBe(true);
    await expectActions(two, true);
    const model = await settledModel(page);
    expect(model.route?.decoration).toBe(true);
    expect(model.route?.parts.every((p) => p.map === undefined)).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    expect(await framed(page, model, 0), "a lone part on the drawn background has no frame").toBe(false);
    await expect(two.getByText(loading)).toHaveCount(0);
    for (const note of [offlineNote, noWebGLNote, failedNote]) await expect(two.getByText(note)).toHaveCount(0);
    await wait(1000);
    expect(seen.openFreeMap.length, "nothing asked of OpenFreeMap while hidden").toBe(before);
  });
});

test.describe("a trip route whose map cannot be drawn", () => {
  test("falls back to the drawn background when the map's style fails online, says so, shows the error, and stays so", async ({ page, context }) => {
    await openOnMap(page, context);
    let asked = 0;
    await context.route(openFreeMapStyle, (route) => {
      asked += 1;
      return serverError(route);
    });
    const two = await shareOf(page, Object.keys(beijingStops));

    await expect(two.getByText(failedNote)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(1);
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    await expectActions(two, true);
    await shareShot(page, "share-route-map-failed.png");
    // The error notice covers none of the dialog's buttons.
    const notice = await page.getByRole("alert").filter({ hasText: mapError }).boundingBox();
    for (const button of await two.getByRole("button").all()) {
      const b = await button.boundingBox();
      if (!notice || !b) continue;
      const apart = b.x + b.width <= notice.x || notice.x + notice.width <= b.x || b.y + b.height <= notice.y || notice.y + notice.height <= b.y;
      expect(apart, `the notice clears "${(await button.textContent()) ?? ""}"`).toBe(true);
    }

    // Back to step 1 and on again: still the drawn background, and the map not tried again.
    const tried = asked;
    await two.getByRole("button", { name: "Back", exact: true }).click();
    const again = await next(page);
    await expect(again.getByText(failedNote)).toBeVisible();
    await expect(again.getByText(loading)).toHaveCount(0);
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    await wait(1000);
    expect(asked, "no new style request").toBe(tried);

    // Hidden has no map to miss: the note goes.
    await again.getByRole("radio", { name: "Hidden", exact: true }).click();
    await expect(again.getByText(failedNote)).toHaveCount(0);
  });

  test("falls back when the map is not drawn in time, says so and shows the error", async ({ page, context }) => {
    await openOnMap(page, context);
    // The style is never answered.
    await context.route(openFreeMapStyle, () => new Promise<void>(() => undefined));
    const two = await shareOf(page, Object.keys(beijingStops));

    await expect(two.getByText(loading)).toBeVisible();
    await expectActions(two, false);
    // The e2e wait is 7 s.
    await expect(two.getByText(failedNote)).toBeVisible({ timeout: 10_000 });
    await expect(two.getByText(loading)).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(1);
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    await expectActions(two, true);
  });

  test("keeps the map when its tiles fail online, and shows one error for them", async ({ page, context }) => {
    await openOnMap(page, context);
    let failed = 0;
    await context.route(openFreeMapTiles, (route) => {
      failed += 1;
      return serverError(route);
    });
    const two = await shareOf(page, Object.keys(beijingStops));

    await mapModel(page);
    await expectActions(two, true);
    expect(failed).toBeGreaterThan(0);
    for (const note of [offlineNote, noWebGLNote, failedNote]) await expect(two.getByText(note)).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: dataError })).toHaveCount(1);
    await wait(1000);
    await expect(page.getByRole("alert").filter({ hasText: dataError })).toHaveCount(1);
    await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(0);
  });

  test("falls back offline, asking nothing, and says so, with no error", async ({ page, context }) => {
    const seen = await openOnMap(page, context);
    await goOffline(page, context);
    const before = seen.openFreeMap.length;
    const two = await shareOf(page, Object.keys(beijingStops));

    await expect(two.getByText(offlineNote)).toBeVisible();
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    await expect(two.getByText(loading)).toHaveCount(0);
    await expectActions(two, true);
    expect(seen.openFreeMap.length, "nothing asked of OpenFreeMap offline").toBe(before);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await shareShot(page, "share-route-map-offline.png");
  });

  test("falls back with the offline note when a piece of the map fails after going offline", async ({ page, context }) => {
    await openOnMap(page, context);
    // Tiles are held until the device is offline, then fail.
    const held: Route[] = [];
    await context.route(openFreeMapTiles, (route) => {
      held.push(route);
    });
    const two = await shareOf(page, Object.keys(beijingStops));
    await expect.poll(() => held.length, { message: "the image's map asks for its tiles" }).toBeGreaterThan(0);
    await goOffline(page, context);
    for (const route of held.splice(0)) await route.fulfill({ status: 503, headers: cors, body: "" });
    await context.unroute(openFreeMapTiles);
    await context.route(openFreeMapTiles, (route) => route.fulfill({ status: 503, headers: cors, body: "" }));

    await expect(two.getByText(offlineNote)).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("falls back in a browser that cannot draw the map, and says so", async ({ page, context }) => {
    await page.addInitScript(() => {
      // No WebGL of any version, as on a browser or device without it (both-map.spec.ts).
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
    const seen = await openOnMap(page, context);
    const before = seen.openFreeMap.length;
    const two = await shareOf(page, Object.keys(beijingStops));

    await expect(two.getByText(noWebGLNote)).toBeVisible();
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    expect(await textsOfRole(page, "credit")).toEqual([]);
    await expectActions(two, true);
    expect(seen.openFreeMap.length).toBe(before);
    await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(0);
  });

  test("shows no map on the drawn background: the check square is not between the columns", async ({ page, context }) => {
    await openOnMap(page, context);
    await goOffline(page, context);
    await shareOf(page, Object.keys(beijingStops));
    await expect.poll(async () => (await shareModel(page))?.route?.decoration).toBe(true);
    const model = await settledModel(page);
    await expectActions(stepTwo(page), true);
    // Between the tile columns, where the map would show it: the photos on the tiles may well be red.
    expect(reddish(await previewPixels(page, model.width, fitArea(model, 0)))).toBe(0);
  });
});

