import { readFileSync, readdirSync, statSync } from "node:fs";
import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";
import { attributionText, kyotoDay, lineDrawnBetween, mapArea, openStoredTrip, pin } from "./map-helpers";

// The built app's real base map, OpenFreeMap (spec/features/map.md, "Map provider"), with every
// request to tiles.openfreemap.org answered from tests/fixtures/map and every other request off
// the app's own origin refused, so nothing reaches the network. The fixture TileJSON carries no
// attribution, so the credit read here comes from the app. Tiles, glyphs and sprites are answered
// with empty or tiny bodies: an empty vector tile is a valid tile with no layers.

const fixtures = new URL("../fixtures/map/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, fixtures));
// A 1×1 transparent PNG for the sprite sheet.
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const cors = { "access-control-allow-origin": "*" };

const kyotoPlaces = kyotoDay.places.map((p) => p.name);

/** What a stubbed network saw: requests refused off the app's origin, and those to OpenFreeMap. */
interface Seen {
  refused: string[];
  openFreeMap: string[];
}

const serverError = (route: Route) => route.fulfill({ status: 500, headers: cors, body: "Internal Server Error" });

/**
 * Answers OpenFreeMap's addresses from the fixtures; `style` may answer the style differently, and
 * paths matching `failing` get a server error.
 */
function answerOpenFreeMap(seen: Seen, style?: (route: Route) => Promise<void>, failing?: RegExp) {
  return async (route: Route) => {
    seen.openFreeMap.push(route.request().url());
    const { pathname } = new URL(route.request().url());
    const send = (body: Buffer | string, contentType: string) => route.fulfill({ status: 200, headers: cors, contentType, body });
    if (failing?.test(pathname)) return serverError(route);
    if (pathname.startsWith("/styles/")) return style ? style(route) : send(fixture("style.json"), "application/json");
    if (pathname === "/planet" || pathname === "/planet/") return send(fixture("tilejson.json"), "application/json");
    if (pathname.startsWith("/fonts/")) return send(Buffer.alloc(0), "application/x-protobuf");
    if (pathname.startsWith("/sprites/")) return pathname.endsWith(".png") ? send(pixel, "image/png") : send("{}", "application/json");
    if (pathname.endsWith(".pbf")) return send(Buffer.alloc(0), "application/x-protobuf");
    return route.fulfill({ status: 404, headers: cors, body: "" });
  };
}

/** Refuses every request that leaves the app's origin, then answers OpenFreeMap's from fixtures. */
async function stubNetwork(context: BrowserContext, style?: (route: Route) => Promise<void>, failing?: RegExp): Promise<Seen> {
  const app = new URL(test.info().project.use.baseURL ?? "").origin;
  const seen: Seen = { refused: [], openFreeMap: [] };
  // Registered first, so the OpenFreeMap route below, registered later, takes precedence.
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("data:") || url.startsWith("blob:") || new URL(url).origin === app) return route.fallback();
    seen.refused.push(url);
    return route.abort();
  });
  await context.route("https://tiles.openfreemap.org/**", answerOpenFreeMap(seen, style, failing));
  return seen;
}

/** Opens the app and waits until a service worker controls the page. */
async function openControlled(page: Page) {
  await page.goto("./");
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? "none"), { timeout: 20_000 })
    .toBe("activated");
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

/** Addresses the service worker keeps from OpenFreeMap. */
const keptFromOpenFreeMap = (page: Page) =>
  page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) if (request.url.startsWith("https://tiles.openfreemap.org/")) urls.push(request.url);
    }
    return urls;
  });

/** Fetches `url` from the page, so through the service worker. */
const fetchInPage = (page: Page, url: string) =>
  page.evaluate(async (u) => {
    try {
      return { ok: (await fetch(u)).ok };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }, url);

async function expectEveryPin(page: Page) {
  for (const name of kyotoPlaces) await expect(pin(page, name)).toBeVisible();
}

/** spec/features/map.md, "Map provider": markers and lines never need the network. */
async function expectLines(page: Page) {
  // The Kyoto day is all Day 1, drawn in its blue.
  await expect.poll(() => lineDrawnBetween(page, "Temple", "Garden", "rgb(37, 99, 235)"), { message: "the line from Temple to Garden is drawn" }).toBe(true);
}

test("draws the trip on OpenFreeMap's map, credited to OpenFreeMap and OpenStreetMap", async ({ page, context }) => {
  const seen = await stubNetwork(context);
  await openStoredTrip(page, kyotoDay, "./");

  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  await expectEveryPin(page);
  const credit = await attributionText(page);
  expect(credit).toMatch(/OpenFreeMap/);
  expect(credit).toMatch(/OpenStreetMap/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("built-map.png"), animations: "disabled" });

  // spec/features/map.md, "Map provider", "What is sent": the map asks OpenFreeMap for its style,
  // tile list, tiles, fonts and icons, and nothing else leaves the device.
  expect(seen.refused).toEqual([]);
  expect(seen.openFreeMap).not.toEqual([]);
  const mapPath = /^\/(styles\/[\w-]+|planet\/?|planet\/[\w-]+\/\d+\/\d+\/\d+\.pbf|fonts\/[^/]+\/\d+-\d+\.pbf|sprites\/[\w/-]+?(@2x)?\.(json|png))$/;
  for (const url of seen.openFreeMap) {
    const { pathname, search } = new URL(url);
    expect(decodeURIComponent(pathname), url).toMatch(mapPath);
    expect(search, url).toBe("");
    for (const told of [kyotoDay.trip.id, kyotoDay.trip.name, ...kyotoPlaces]) expect(decodeURIComponent(url), url).not.toContain(told);
  }
});

// spec/platform.md, "Working offline": the map background already seen is kept, so a trip viewed
// online shows its map offline.
test("shows a trip viewed online with its map offline, the map served from what was kept", async ({ page, context }) => {
  await stubNetwork(context);
  await openControlled(page);
  await openStoredTrip(page, kyotoDay, "./");
  await expectEveryPin(page);
  await expect.poll(async () => (await keptFromOpenFreeMap(page)).filter((u) => u.endsWith(".pbf") && !u.includes("/fonts/")), {
    message: "the service worker kept the tiles it fetched",
    timeout: 20_000,
  }).not.toEqual([]);
  const kept = await keptFromOpenFreeMap(page);

  // Nothing of OpenFreeMap answers any more, as on a plane.
  await context.unrouteAll({ behavior: "ignoreErrors" });
  await context.route("**/*", (route) => (new URL(route.request().url()).hostname === "tiles.openfreemap.org" ? route.abort() : route.fallback()));
  await context.setOffline(true);
  await page.reload();

  await expectEveryPin(page);
  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  // Offline is not a failure: nothing to show as an error.
  await expect(page.getByRole("alert")).toHaveCount(0);
  const tile = kept.find((u) => u.endsWith(".pbf") && !u.includes("/fonts/"));
  const style = kept.find((u) => u.includes("/styles/"));
  expect(style, "the style was kept").toBeDefined();
  expect(await fetchInPage(page, tile ?? ""), tile).toMatchObject({ ok: true });
  expect(await fetchInPage(page, style ?? ""), style).toMatchObject({ ok: true });
  await page.screenshot({ path: test.info().outputPath("built-map-offline.png"), animations: "disabled" });
});

// spec/features/map.md, "Map provider": markers and lines never need the network.
test("shows every pin when opened offline with no map kept", async ({ page, context }) => {
  await stubNetwork(context);
  await openControlled(page);
  expect(await keptFromOpenFreeMap(page)).toEqual([]);

  // Nothing of OpenFreeMap answers, as on a plane: routed requests would otherwise still be
  // answered from the fixtures while the browser is offline.
  await context.route("https://tiles.openfreemap.org/**", (route) => route.abort("internetdisconnected"));
  await context.setOffline(true);
  await openStoredTrip(page, kyotoDay, "./");

  await expectEveryPin(page);
  await expectLines(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// "A failure while online is an error, shown as one", and the map carries on with every marker.
test("shows an error when the map fails to load online, and still every pin", async ({ page, context }) => {
  await stubNetwork(context, serverError);
  await openStoredTrip(page, kyotoDay, "./");

  await expect(page.getByRole("alert")).toContainText(/map/i);
  await expectEveryPin(page);
  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  await expectLines(page);
  await page.screenshot({ path: test.info().outputPath("built-map-error.png"), animations: "disabled" });
});

// "A failure while online, of the style or of the map's data, is an error, shown as one."
test("shows an error when the map's tile list fails online, and still every pin", async ({ page, context }) => {
  await stubNetwork(context, undefined, /^\/planet\/?$/);
  await openStoredTrip(page, kyotoDay, "./");

  await expectEveryPin(page);
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText(/map/i);
});

test("shows one error when every tile fails online, however many fail", async ({ page, context }) => {
  const seen = await stubNetwork(context, undefined, /\.pbf$/);
  await openStoredTrip(page, kyotoDay, "./");

  await expect(page.getByRole("alert")).toContainText(/map/i);
  await expect.poll(() => seen.openFreeMap.filter((u) => u.endsWith(".pbf")).length).toBeGreaterThan(1);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expectEveryPin(page);
});

test.describe("the files of the build", () => {
  const dist = new URL("../../dist/", import.meta.url);
  const distText = () =>
    readdirSync(dist, { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(new URL(path, dist)).isFile())
      .map((path) => ({ path, text: readFileSync(new URL(path, dist)).toString("latin1") }));

  // spec/platform.md, "Working offline": the map already seen is kept "up to a bounded amount".
  test("keep OpenFreeMap's map in the service worker, with a limit", () => {
    const sw = distText().find((f) => f.path === "sw.js");
    expect(sw, "dist holds sw.js").toBeDefined();
    // Each route for OpenFreeMap carries its own limit on count and age.
    const routes = (sw?.text ?? "").split("registerRoute(").slice(1).filter((r) => /tiles\\?\.openfreemap\\?\.org/.test(r));
    expect(routes).not.toEqual([]);
    for (const r of routes) {
      const handler = r.slice(0, r.indexOf('"GET"'));
      expect(handler).toMatch(/maxEntries:/);
      expect(handler).toMatch(/maxAgeSeconds:/);
    }
  });

  // MapLibre GL JS is BSD-licensed: its notice goes with every copy of it.
  test("carry MapLibre's licence notice", () => {
    const withNotice = distText().filter((f) => /MapLibre/.test(f.text) && /BSD/.test(f.text));
    expect(withNotice.map((f) => f.path)).not.toEqual([]);
  });
});
