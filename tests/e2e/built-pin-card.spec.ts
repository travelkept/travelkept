import { expect, test, type Page } from "@playwright/test";
import { stubNetwork } from "./openfreemap-helpers";
import { mapArea, openStoredTrip, pin, type StoredTrip } from "./map-helpers";

// The pin card of a place visited more than once, in the built app at the user's phone's size
// (390 × 844, a touch screen), where it still showed one row and half of the next whatever the
// room around its pin (January 2027), after the dev server's tests passed: spec/features/map.md,
// "Map and timeline together" ("The card shows up to four visits whole"). The map is OpenFreeMap
// answered from fixtures, as in built-map.spec.ts.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const hotel = "ANDO HOTEL 奈良若草山";
const hiei = "比叡山";

const visit = (id: string, instant: string, placeId: string) => ({ id, time: { instant, zone: "+09:00", zoneSource: "metadata" }, createdAt: instant, placeId });

/** A week of Kyoto and Nara: the hotel for three evenings, Mount Hiei twice, a sight each morning. */
const trip: StoredTrip = {
  trip: { id: "arashiyama-nara", name: "嵐山奈良", homeZone: "Asia/Tokyo" },
  places: [
    { id: "kinkakuji", lat: 35.0394, lng: 135.7292, name: "金閣寺", source: "manual" },
    { id: "hiei", lat: 35.0670, lng: 135.8342, name: hiei, source: "manual" },
    { id: "horyuji", lat: 34.6146, lng: 135.7351, name: "法隆寺", source: "manual" },
    { id: "hotel", lat: 34.6858, lng: 135.8460, name: hotel, source: "manual" },
  ],
  logs: [
    visit("a1", "2026-10-18T01:00:00Z", "kinkakuji"),
    visit("h1", "2026-10-18T05:00:00Z", "hiei"),
    visit("n1", "2026-10-18T10:47:00Z", "hotel"),
    visit("a2", "2026-10-19T01:00:00Z", "horyuji"),
    visit("n2", "2026-10-19T10:47:00Z", "hotel"),
    visit("h2", "2026-10-20T05:00:00Z", "hiei"),
    visit("n3", "2026-10-20T10:47:00Z", "hotel"),
  ],
};

const rows = (page: Page, place: string) => mapArea(page).getByRole("list", { name: place, exact: true }).getByRole("button");

/** How much of each visit row the card's list shows, from 0 to 1. */
const shown = (page: Page, place: string) =>
  mapArea(page).getByRole("list", { name: place, exact: true }).evaluate((ul) => {
    const view = ul.getBoundingClientRect();
    return [...ul.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top)) / r.height;
    });
  });

/** Whether the card overlaps anything drawn over the map: the title, the bar's buttons, the corner buttons, the row of cards. */
const overlaps = (page: Page) =>
  mapArea(page).locator(".pin-card").evaluate((card) => {
    const c = card.getBoundingClientRect();
    const over = [...(card.closest(".trip")?.querySelectorAll(".back-button, .trip-title, .trip-bar-actions > *, .todo-button, .add-fab, .strip .day, .merge-bar") ?? [])];
    return over.flatMap((el) => {
      const r = el.getBoundingClientRect();
      const hit = r.width > 0 && r.height > 0 && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top;
      return hit ? [el.className] : [];
    });
  });

/** Opens `place`'s card with its pin moved to `y` pixels below the map's top, zoomed in `zoom` steps first. */
async function openPlaceCardBuilt(page: Page, place: string, visits: number, y: number, zoom = 0): Promise<void> {
  const target = pin(page, `${place}, ${String(visits)} visits`);
  await expect(target).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < zoom; i++) {
    const box = await target.boundingBox();
    if (!box) throw new Error("the pin is on screen");
    await page.mouse.wheel(0, 0);
    await mapArea(page).dispatchEvent("wheel", { deltaY: -200, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 });
    await page.waitForTimeout(600);
  }
  const [at, map] = [await target.boundingBox(), await mapArea(page).boundingBox()];
  if (!at || !map) throw new Error("the pin and the map are on screen");
  const from = { x: map.x + map.width / 2, y: map.y + map.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + (map.y + y - (at.y + at.height / 2)), { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  await target.click();
  await expect(rows(page, place)).toHaveCount(visits);
}

const cases = [
  { name: "3 visits, the pin in the middle, the card above", place: hotel, visits: 3, y: 380 },
  { name: "3 visits, the pin in the upper third, the card below", place: hotel, visits: 3, y: 150 },
  { name: "2 visits, the card below", place: hiei, visits: 2, y: 150 },
  { name: "3 visits, zoomed in, more than 300 px above", place: hotel, visits: 3, y: 480, zoom: 2 },
];

for (const c of cases) {
  test(`the built app's pin card shows every visit whole at a phone's size: ${c.name}`, async ({ page, context }) => {
    await stubNetwork(context);
    await openStoredTrip(page, trip, "./");
    await openPlaceCardBuilt(page, c.place, c.visits, c.y, c.zoom);
    await page.screenshot({ path: test.info().outputPath(`built-pin-card-${c.name.replace(/[^a-z0-9]+/gi, "-")}.png`), animations: "disabled" });
    for (const [i, part] of (await shown(page, c.place)).entries()) expect(part, `visit ${String(i + 1)} is shown whole`).toBeGreaterThan(0.99);
    expect(await overlaps(page), "the card stays clear of what is drawn over the map").toEqual([]);
  });
}

// Every height of the pin, at each card size: the row of cards, and so the room kept clear above it,
// is taller at Large.
for (const size of ["small", "medium", "large"] as const) {
  for (const y of [120, 160, 200, 240, 280, 320, 360, 400, 440, 480, 520, 560]) {
    test(`the built app's pin card shows 3 visits whole with the pin ${String(y)} px down, ${size} cards`, async ({ page, context }) => {
      await stubNetwork(context);
      await page.addInitScript((s) => { localStorage.setItem("travelkept.cardSize", s); }, size);
      await openStoredTrip(page, trip, "./");
      await openPlaceCardBuilt(page, hotel, 3, y);
      const parts = await shown(page, hotel);
      await page.screenshot({ path: test.info().outputPath(`pin-card-${size}-${String(y)}.png`), animations: "disabled" });
      for (const [i, part] of parts.entries()) expect(part, `visit ${String(i + 1)} is shown whole`).toBeGreaterThan(0.99);
      expect(await overlaps(page), "the card stays clear of what is drawn over the map").toEqual([]);
    });
  }
}

// An Android phone's browser or app leaves the page less than the screen's 844 px once its bars are
// drawn, and the user's cards were Large: the four cases again there, where #137's tests, at the
// emulated Pixel 7's full height and Medium cards, never looked.
test.describe("at the height an Android phone leaves the page, with Large cards", () => {
  test.use({ viewport: { width: 390, height: 760 } });
  for (const c of cases) {
    test(`the built app's pin card shows every visit whole: ${c.name}`, async ({ page, context }) => {
      await stubNetwork(context);
      await page.addInitScript(() => { localStorage.setItem("travelkept.cardSize", "large"); });
      await openStoredTrip(page, trip, "./");
      await openPlaceCardBuilt(page, c.place, c.visits, c.y, c.zoom);
      await page.screenshot({ path: test.info().outputPath(`android-${c.name.replace(/[^a-z0-9]+/gi, "-")}.png`), animations: "disabled" });
      for (const [i, part] of (await shown(page, c.place)).entries()) expect(part, `visit ${String(i + 1)} is shown whole`).toBeGreaterThan(0.99);
      expect(await overlaps(page), "the card stays clear of what is drawn over the map").toEqual([]);
    });
  }
});

// On the phone the text can grow after the card is laid out: a font that arrives late, the text
// autosizing Android applies to a page, or the system's font size. The card must follow, not keep a
// list as tall as the rows it first measured, which cuts the later rows whatever the room (the
// user's phone after #137; the emulated browser of the tests never changes text after layout).
for (const c of cases) {
  test(`the built app's pin card follows its text growing after it opened: ${c.name}`, async ({ page, context }) => {
    await stubNetwork(context);
    await openStoredTrip(page, trip, "./");
    await openPlaceCardBuilt(page, c.place, c.visits, c.y, c.zoom);
    // A constructed style sheet, as the build's content security policy refuses a style element.
    await page.evaluate(() => {
      const grown = new CSSStyleSheet();
      grown.replaceSync(".pin-card.visits button { font-size: 17px; line-height: 1.6; }");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, grown];
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`grown-${c.name.replace(/[^a-z0-9]+/gi, "-")}.png`), animations: "disabled" });
    for (const [i, part] of (await shown(page, c.place)).entries()) expect(part, `visit ${String(i + 1)} is shown whole`).toBeGreaterThan(0.99);
  });
}
