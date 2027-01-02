import { expect, test, type Locator, type Page } from "@playwright/test";
import { mapArea, openStoredTrip, pin, type StoredTrip } from "./map-helpers";
import { dragBy } from "./pick-helpers";

// The card of a place visited more than once (spec/features/map.md, "Map and timeline together":
// it "lists every visit in time order ... A long list scrolls inside the card"), as the user's
// phone showed it on a trip to Arashiyama and Nara (January 2027): a hotel with three visits whose
// card showed one row, the top half of the second, and no sign of the third. Every row must be
// readable, or reached by scrolling with the cut clearly showing there is more; the card must stay
// on the map, clear of its edges. Checked for 2, 3 and 8 visits at phone and desktop sizes.

const hotel = "ANDO HOTEL 奈良若草山";

const visit = (id: string, instant: string, placeId: string) => ({
  id,
  time: { instant, zone: "+09:00", zoneSource: "metadata" },
  createdAt: instant,
  placeId,
});

/**
 * A week in Kyoto and Nara: a morning sight each day, and the hotel in Nara for `stays` evenings,
 * so the hotel's pin sits among the others, not at an edge, as on the user's trip.
 */
function nara(stays: number, top = false): StoredTrip {
  const days = Math.max(stays, 3);
  const logs = Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.UTC(2026, 9, 18 + i)).toISOString().slice(0, 10);
    const sight = ["kinkakuji", "arashiyama", "todaiji", "kasuga", "fushimi"][i % 5] ?? "todaiji";
    return [
      visit(`sight-${String(i + 1)}`, `${day}T01:00:00Z`, sight), // 10:00
      ...(i < stays ? [visit(`hotel-${String(i + 1)}`, `${day}T10:47:00Z`, "hotel")] : []), // 19:47
    ];
  }).flat();
  return {
    trip: { id: `nara-${String(stays)}${top ? "-top" : ""}`, name: "嵐山奈良", homeZone: "Asia/Tokyo" },
    places: [
      { id: "kinkakuji", lat: 35.0394, lng: 135.7292, name: "金閣寺", source: "manual" },
      { id: "arashiyama", lat: 35.0094, lng: 135.6668, name: "嵐山", source: "manual" },
      { id: "fushimi", lat: 34.9671, lng: 135.7727, name: "伏見稲荷大社", source: "manual" },
      { id: "todaiji", lat: 34.6146, lng: 135.7351, name: "法隆寺", source: "manual" },
      { id: "kasuga", lat: 34.8893, lng: 135.8077, name: "平等院", source: "manual" },
      // Near the top of the map, with little room above its pin, or among the others.
      { id: "hotel", lat: top ? 35.0600 : 34.6858, lng: top ? 135.7700 : 135.8460, name: hotel, source: "manual" },
    ],
    logs,
  };
}

const card = (page: Page) => mapArea(page).locator(".pin-card");
const rows = (page: Page) => mapArea(page).getByRole("list", { name: hotel, exact: true }).getByRole("button");

/** How much of each row the list shows, from 0 (hidden) to 1 (whole), as the browser lays them out. */
async function shownParts(list: Locator): Promise<{ shown: number[]; scrolls: boolean }> {
  return list.evaluate((ul) => {
    let scroller: Element = ul;
    for (let el: Element | null = ul; el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) { scroller = el; break; }
    }
    const view = scroller.getBoundingClientRect();
    const shown = [...ul.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      const visible = Math.max(0, Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top));
      return visible / r.height;
    });
    return { shown, scrolls: scroller.scrollHeight > scroller.clientHeight + 1 };
  });
}

/**
 * Opens the hotel's card, its pin first moved `from` pixels below the map's top when given: the
 * room above a pin decides how tall its card may be, and the user's phone had only a little.
 */
async function openHotelCard(page: Page, stays: number, top: boolean, from?: number): Promise<void> {
  await openStoredTrip(page, nara(stays, top));
  const hotelPin = pin(page, `${hotel}, ${String(stays)} visits`);
  if (from !== undefined) {
    const [at, map] = [await hotelPin.boundingBox(), await mapArea(page).boundingBox()];
    if (!at || !map) throw new Error("the pin and the map are on screen");
    await dragBy(page, mapArea(page), 0, map.y + from - (at.y + at.height / 2));
    await page.waitForTimeout(500);
  }
  await hotelPin.click();
  await expect(rows(page)).toHaveCount(stays);
}

const cases: { stays: number; top: boolean; from?: number }[] = [
  ...[2, 3, 8].flatMap((stays) => [{ stays, top: false }, { stays, top: true }]),
  // A pin a little way below the title, as on the user's phone: room for a row or two above it.
  ...[3, 8].flatMap((stays) => [260, 290, 320, 350].map((from) => ({ stays, top: false, from }))),
];
for (const { stays, top, from } of cases) {
  const where = from !== undefined ? `${String(from)} px below the map's top` : top ? "near the top of the map" : "among the others";
  test(`the card of a place with ${String(stays)} visits, ${where}, shows every row whole, or scrolls with the cut showing`, async ({ page }) => {
    await openHotelCard(page, stays, top, from);
    const list = mapArea(page).getByRole("list", { name: hotel, exact: true });
    const { shown, scrolls } = await shownParts(list);
    // As it opens, before anything is scrolled.
    await page.screenshot({ path: test.info().outputPath(`pin-card-${String(stays)}${top ? "-top" : ""}${from !== undefined ? `-${String(from)}` : ""}.png`), animations: "disabled" });

    if (stays <= 4) {
      // Up to four visits, the card grows to show them all.
      expect(scrolls, "a short list does not scroll").toBe(false);
      for (const [i, part] of shown.entries()) expect(part, `row ${String(i + 1)} is shown whole`).toBeGreaterThan(0.99);
    } else {
      // A longer list scrolls, the last row showing cut in half so it reads as "more below"; every
      // row above it whole, none cut mid-text elsewhere.
      expect(scrolls, "a long list scrolls").toBe(true);
      const visible = shown.filter((part) => part > 0);
      const last = visible[visible.length - 1] ?? 0;
      expect(visible.length, "at least four rows show").toBeGreaterThanOrEqual(4);
      for (const part of visible.slice(0, -1)) expect(part).toBeGreaterThan(0.99);
      expect(last, "the last row shown is cut about in half").toBeGreaterThan(0.3);
      expect(last).toBeLessThan(0.7);
      // Every row is reached by scrolling.
      await rows(page).nth(stays - 1).scrollIntoViewIfNeeded();
      await expect(rows(page).nth(stays - 1)).toBeInViewport({ ratio: 1 });
    }

    // No row's text is cut at its side: each row shows its whole line.
    for (const row of await rows(page).all()) {
      expect(await row.evaluate((b) => b.scrollWidth <= b.clientWidth + 1), "a row is not cut at its side").toBe(true);
    }
    // The card stays on the map, clear of its edges, with its name whole.
    const box = await card(page).boundingBox();
    const map = await mapArea(page).boundingBox();
    if (!box || !map) throw new Error("the card and the map are on screen");
    expect(box.x).toBeGreaterThanOrEqual(map.x + 4);
    expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width - 4);
    expect(box.y).toBeGreaterThanOrEqual(map.y);
    const name = card(page).locator("strong");
    expect(await name.evaluate((s) => s.scrollWidth <= s.clientWidth + 1), "the place's name is not cut").toBe(true);
  });
}

// Laying the card out again, when its text grows, measures the list at its full height: the place
// it was scrolled to is kept, not thrown back to the first visit.
test("a scrolled list of 8 visits keeps its place when the card's text grows", async ({ page }) => {
  await openHotelCard(page, 8, false, 350);
  const list = mapArea(page).getByRole("list", { name: hotel, exact: true });
  await list.evaluate((ul) => { ul.scrollTop = 60; });
  const before = await list.evaluate((ul) => ul.scrollTop);
  expect(before, "the list scrolled").toBeGreaterThan(0);
  await page.addStyleTag({ content: ".pin-card.visits button { font-size: 17px; line-height: 1.6; }" });
  // The card is laid out again for the larger text: its list grows to the new row height.
  await expect.poll(() => list.evaluate((ul) => ul.scrollTop)).toBeGreaterThanOrEqual(before);
  await page.waitForTimeout(300);
  expect(await list.evaluate((ul) => ul.scrollTop), "the list keeps its place").toBeGreaterThanOrEqual(before);
});

// "A name too wide for the map wraps, and the card moves sideways to stay on the map."
test("a name too wide for the map wraps, whole, and the card stays on the map", async ({ page }) => {
  const long = "ANDO HOTEL 奈良若草山 Nara Wakakusayama Annex by the Deer Park, East Wing";
  const trip = nara(3);
  await openStoredTrip(page, { ...trip, trip: { ...trip.trip, id: "nara-long" }, places: trip.places.map((p) => (p.id === "hotel" ? { ...p, name: long } : p)) });
  await pin(page, `${long}, 3 visits`).click();
  const name = card(page).locator("strong");
  await expect(name).toHaveText(long);
  const lines = await name.evaluate((s) => Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight || "18")));
  const [box, map] = [await card(page).boundingBox(), await mapArea(page).boundingBox()];
  if (!box || !map) throw new Error("the card and the map are on screen");
  expect(box.x).toBeGreaterThanOrEqual(map.x + 4);
  expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width - 4);
  expect(await name.evaluate((s) => s.scrollWidth <= s.clientWidth + 1), "the name is not cut").toBe(true);
  // On a phone the name is wider than the map and wraps; a desktop map may hold it on one line.
  if (map.width < 600) expect(lines, "the name wraps").toBeGreaterThan(1);
});
