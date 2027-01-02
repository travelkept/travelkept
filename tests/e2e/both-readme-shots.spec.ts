import { fileURLToPath } from "node:url";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { demoTrip } from "../demo-trip";
import { createTrip, fixturePaths, importFiles } from "./import-helpers";
import { gpxFile, importFromMenu, importSummary, result } from "./location-history-shared";
import { apart, openStoredTrip, pin, untilStill, zoomInAt, type StoredTrip } from "./map-helpers";
import { stubNetwork } from "./openfreemap-helpers";
import { openSettings } from "./settings-helpers";

// The README's pictures (README.md, "Features"), from made-up trips on the map's fixture tiles, so
// anyone can make them again after the screens change: `npm run readme-shots` writes them to
// docs/images, where the README finds them. Run as part of the suite, they go to test-results
// instead, so a screen the README shows that can no longer be reached fails here. One picture per
// feature: the trip at desktop size, the rest at phone size. The phone's are taken at 390 px wide
// and the desktop's at 1280, at one pixel to the CSS pixel, to keep them small.

const shotsFolder = fileURLToPath(new URL("../../docs/images/", import.meta.url));
const out = (name: string) => (process.env.README_SHOTS ? `${shotsFolder}${name}` : test.info().outputPath(name));
const onPhone = () => test.info().project.name === "phone";
const shoot = (page: Page, name: string, clip?: { height: number }) =>
  page.screenshot({ path: out(name), scale: "css", animations: "disabled", ...(clip && { clip: { x: 0, y: 0, width: page.viewportSize()?.width ?? 0, height: clip.height } }) });

test.setTimeout(120_000);
test.beforeEach(async ({ page, context }) => {
  await page.setViewportSize(onPhone() ? { width: 390, height: 844 } : { width: 1280, height: 800 });
  await drawTheMap(page, context);
});

/** The map drawn from the fixture tiles, which hold Nara's roads, river and park, as OpenFreeMap would. */
async function drawTheMap(page: Page, context: BrowserContext): Promise<void> {
  await stubNetwork(context);
  await page.addInitScript(() => { Object.assign(window, { e2eBaseMap: "openfreemap" }); });
}

/**
 * The map zoomed in by hand on the trip's first day, in Nara, until two of its places are `far`
 * apart at phone size, the whole day in view.
 */
async function zoomOnNara(page: Page, [a, b]: [string, string], far: number): Promise<void> {
  await expect(pin(page, "Nara Park")).toBeVisible();
  await zoomInAt(page, "Nara Park", async () => (await apart(page, a, b)) > (onPhone() ? far : far * 1.7));
  await untilStill(page);
}

async function openDemo(page: Page): Promise<void> {
  await page.goto("/?demo");
  await zoomOnNara(page, ["Kasuga-taisha", "34.684, 135.830"], 185);
}

test("the trip page: its photos on a map and a timeline, day by day", async ({ page }) => {
  test.skip(onPhone(), "the README shows the trip at desktop size");
  await openDemo(page);
  await expect(page.getByRole("heading", { name: demoTrip.name })).toBeVisible();
  await shoot(page, "trip-desktop.png");
});

test.describe("at phone size", () => {
  test.beforeEach(() => { test.skip(!onPhone(), "the README's smaller pictures are a phone's"); });

  test("a group's pin opens its stops and photos", async ({ page }) => {
    await openDemo(page);
    await pin(page, "Tōdai-ji, 2 stops").click();
    await expect(page.getByRole("dialog").getByText("2 stops · 5 photos")).toBeVisible();
    await untilStill(page);
    await shoot(page, "group-phone.png");
  });

  test("the to-do list: a place to name, a place to find, an estimate to check", async ({ page }) => {
    await openDemo(page);
    await page.getByRole("button", { name: /^To do · \d+$/ }).click();
    await expect(page.getByRole("heading", { name: "To do", exact: true })).toBeVisible();
    await shoot(page, "todo-phone.png");
  });

  test("the Settings sheet: language and card size, for this device", async ({ page }) => {
    await openDemo(page);
    const sheet = await openSettings(page, "trip");
    await expect(sheet.getByRole("radio", { name: "繁體中文" })).toBeVisible();
    await untilStill(page);
    await shoot(page, "settings-phone.png");
  });

  test("location history: what an import placed, and what is left", async ({ page }) => {
    // The photo fixtures, some without a location, then a GPX track that places two of them.
    await createTrip(page, "Taipei day");
    await importFiles(page, fixturePaths());
    await importSummary(page).getByRole("button", { name: "Close" }).click();
    await importFromMenu(page, gpxFile());
    await expect(result(page)).toContainText("placed from location history", { timeout: 30_000 });
    await untilStill(page);
    await shoot(page, "history-phone.png");
  });

  test("the trip menu, with Export trip under the finger", async ({ page }) => {
    // The demo changes nothing, so its trip is saved as the user's own, without its photos.
    await openStoredTrip(page, demoAsStored());
    await zoomOnNara(page, ["Kasuga-taisha", "Tōdai-ji Great Buddha Hall"], 130);
    await page.getByRole("button", { name: "Trip menu" }).click();
    const exportTrip = page.getByRole("button", { name: "Export trip", exact: true });
    await exportTrip.hover();
    await expect(exportTrip).toBeVisible();
    // Only the top of the screen, where the menu is: the timeline below has no photos.
    await shoot(page, "export-phone.png", { height: 420 });
  });
});

// The interface in Traditional Chinese, as on a device set to it (spec/platform.md, "The interface language").
test.describe("in Traditional Chinese", () => {
  test.use({ locale: "zh-TW" });

  test("the trip page in 繁體中文", async ({ page }) => {
    test.skip(!onPhone(), "the README's smaller pictures are a phone's");
    await openDemo(page);
    await expect(page.getByRole("button", { name: /^待辦/ })).toBeVisible();
    await shoot(page, "chinese-phone.png");
  });
});

/** The demo's named places and their logs, as a trip saved on the device. */
function demoAsStored(): StoredTrip {
  const named = demoTrip.places.flatMap((p) => (p.name === undefined ? [] : [{ id: p.id, lat: p.lat, lng: p.lng, name: p.name, source: "search" }]));
  const offset = (zone: (typeof demoTrip.logs)[number]["time"]["zone"]) => (zone.kind === "iana" && zone.name === "Pacific/Honolulu" ? "-10:00" : "+09:00");
  return {
    trip: { id: "japan-hawaii", name: demoTrip.name, homeZone: "Asia/Tokyo" },
    places: named,
    logs: demoTrip.logs.flatMap((l) =>
      l.placeId && named.some((p) => p.id === l.placeId)
        ? [{ id: l.id, time: { instant: new Date(l.time.instant).toISOString(), zone: offset(l.time.zone), zoneSource: "metadata" }, createdAt: new Date(l.createdAt).toISOString(), placeId: l.placeId }]
        : [],
    ),
  };
}
