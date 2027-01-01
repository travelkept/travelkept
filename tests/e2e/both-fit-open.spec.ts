import { expect, test, type Locator, type Page } from "@playwright/test";
import { todoButton } from "./edit-helpers";
import { addControl } from "./import-helpers";
import { isPhone, mapArea, openStoredTrip, pin, untilStill, type StoredTrip } from "./map-helpers";
import { shot, tripMenu } from "./merge-helpers";

// "Opening a trip fits every place in view, clear of what overlaps the map, as closely as that
// allows: the outermost markers, whole with their visit count, just clear of the title and of the
// cards, and of a button in a corner (the to-do list's, "+") only where a marker would lie under it"
// (spec/features/map.md, "Map and timeline together"; the user's report, January 2027: the fit left
// about a zoom level of empty map).

interface Box { x: number; y: number; width: number; height: number }

/** How close "just clear" is: a marker no further than this from what it keeps clear of. */
const JUST_CLEAR = 16;

const at = (hour: number) => `2026-10-22T${String(hour).padStart(2, "0")}:00:00Z`;
const log = (id: string, hour: number, placeId?: string, todo?: string[]) => ({
  id, time: { instant: at(hour), zone: "+09:00", zoneSource: "metadata" }, createdAt: at(hour), ...(placeId ? { placeId } : {}), ...(todo ? { todo } : {}),
});

/**
 * A long trip north to south, from Kibune in the hills north of Kyoto down to Nara, with nothing
 * on the to-do list. Kibune is visited twice, so the northernmost marker carries its visit count.
 */
const longTrip: StoredTrip = {
  trip: { id: "kibune-nara", name: "Kibune to Nara", homeZone: "Asia/Tokyo" },
  places: [
    { id: "kibune", lat: 35.1216, lng: 135.7629, name: "Kibune", source: "manual" },
    { id: "kinkaku", lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "manual" },
    { id: "fushimi", lat: 34.9671, lng: 135.7727, name: "Fushimi Inari", source: "manual" },
    { id: "nara", lat: 34.6851, lng: 135.843, name: "Nara Park", source: "manual" },
  ],
  logs: [log("kibune-1", 0, "kibune"), log("kinkaku", 2, "kinkaku"), log("kibune-2", 4, "kibune"), log("fushimi", 6, "fushimi"), log("nara", 8, "nara")],
};
const north = "Kibune, 2 visits";
const south = "Nara Park";

/** The whole marker as drawn, its visit count's badge included: the box around it and all inside it. */
const markerBox = (marker: Locator): Promise<Box> =>
  marker.evaluate((el) => {
    const rects = [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const [left, top] = [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top))];
    const [right, bottom] = [Math.max(...rects.map((r) => r.right)), Math.max(...rects.map((r) => r.bottom))];
    return { x: left, y: top, width: right - left, height: bottom - top };
  });

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const acrossMap = (b: Box, map: Box) => b.x < map.x + map.width && map.x < b.x + b.width;

/**
 * What the markers keep clear of at the map's top and bottom: the title card (a phone's floats
 * over the map; a desktop's stands beside it, so there the map's own top edge) and the cards (a
 * phone's row floats over the map's lower part; a desktop's list stands beside it, so there the
 * map's own bottom edge).
 */
async function clearEdges(page: Page): Promise<{ top: number; bottom: number }> {
  const map = await mapArea(page).boundingBox();
  const [title, cards] = [await page.locator("header").boundingBox(), await page.getByRole("region", { name: "Logs by day" }).boundingBox()];
  const viewport = page.viewportSize();
  if (!map || !viewport) throw new Error("the map is not rendered");
  const top = Math.max(map.y, 0, title && acrossMap(title, map) ? title.y + title.height : 0);
  const bottom = Math.min(map.y + map.height, viewport.height, cards && acrossMap(cards, map) ? cards.y : Infinity);
  return { top, bottom };
}

/** How far the marker's top stands below the top edge it keeps clear of: negative when covered. */
async function gapAbove(page: Page, marker: Locator): Promise<number> {
  return (await markerBox(marker)).y - (await clearEdges(page)).top;
}
/** How far the marker's bottom stands above the bottom edge it keeps clear of: negative when covered. */
async function gapBelow(page: Page, marker: Locator): Promise<number> {
  const b = await markerBox(marker);
  return (await clearEdges(page)).bottom - (b.y + b.height);
}

async function expectJustClear(page: Page, name: string, side: "top" | "bottom"): Promise<void> {
  const gap = side === "top" ? await gapAbove(page, pin(page, name)) : await gapBelow(page, pin(page, name));
  expect(gap, `${name} is not covered at the ${side}`).toBeGreaterThanOrEqual(0);
  expect(gap, `${name} is just clear of what is at the ${side}, no further`).toBeLessThanOrEqual(JUST_CLEAR);
}

/** Every marker whole inside the map, across. */
async function expectAllAcross(page: Page, names: string[]): Promise<void> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  for (const name of names) {
    const b = await markerBox(pin(page, name));
    expect(b.x >= map.x && b.x + b.width <= map.x + map.width, `${name} is whole inside the map`).toBe(true);
  }
}

test("opening a long trip fits it as closely as the title and the cards allow", async ({ page }) => {
  await openStoredTrip(page, longTrip);
  await untilStill(page);

  await expectJustClear(page, north, "top");
  await expectJustClear(page, south, "bottom");
  await expectAllAcross(page, [north, "Kinkaku-ji", "Fushimi Inari", south]);
  await shot(page, "fit-open.png");
});

type Size = "Small" | "Medium" | "Large";
const sizeRow = (page: Page) => page.getByRole("group", { name: "Card size", exact: true });

// On a phone the cards' top moves with their size ("Card size"), and the fit follows it.
test("on a phone, opening the trip fits it as closely at every card size", async ({ page }) => {
  test.skip(!isPhone(), "only a phone's row of cards has a size");
  await openStoredTrip(page, longTrip);
  const rowTops: number[] = [];
  for (const size of ["Small", "Large", "Medium"] as Size[]) {
    await tripMenu(page).click();
    await sizeRow(page).getByRole("button", { name: size, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(sizeRow(page)).toBeHidden();
    // Opened again, at that size.
    await page.reload();
    await expect(page.getByRole("heading", { name: longTrip.trip.name })).toBeVisible();
    await untilStill(page);
    rowTops.push((await clearEdges(page)).bottom);

    await expectJustClear(page, north, "top");
    await expectJustClear(page, south, "bottom");
  }
  expect(new Set(rowTops).size, "each size's cards stand at their own height").toBe(3);
});

/**
 * Two places, one north-east and one south-west, placed so that, fitted just clear of the title
 * and the cards, the north-east one would lie under the To do button at the map's top right, and
 * one log on the to-do list so the button shows. The map's shape differs by size, so the span east
 * to west does too.
 */
const underTodo = (): StoredTrip => {
  const span = isPhone() ? 0.279 : 0.39;
  return {
    trip: { id: "corner", name: "Corner trip", homeZone: "Asia/Tokyo" },
    places: [
      { id: "ne", lat: 35.12, lng: 135.7 + span, name: "North East", source: "manual" },
      { id: "sw", lat: 34.68, lng: 135.7, name: "South West", source: "manual" },
    ],
    logs: [log("ne", 1, "ne"), log("note", 2, undefined, ["no-place"]), log("sw", 3, "sw")],
  };
};

test("a marker that would lie under the To do button is kept clear of it, the fit still close at the bottom", async ({ page }) => {
  await openStoredTrip(page, underTodo());
  await expect(todoButton(page)).toBeVisible();
  await untilStill(page);

  const [marker, button] = [await markerBox(pin(page, "North East")), await todoButton(page).boundingBox()];
  if (!button) throw new Error("the To do button is not rendered");
  expect(overlaps(marker, button), "the north-east marker is clear of the To do button").toBe(false);
  expect(await gapAbove(page, pin(page, "North East")), "nor covered by the title").toBeGreaterThanOrEqual(0);
  await expectJustClear(page, "South West", "bottom");
  await expectAllAcross(page, ["North East", "South West"]);
});

/**
 * The same for the phone's "+" at the map's bottom right: a north-west and a south-east place,
 * placed so that, fitted just clear of the title and the cards, the south-east one would lie
 * under it. Nothing on the to-do list.
 */
const underPlus: StoredTrip = {
  trip: { id: "plus-corner", name: "Plus corner", homeZone: "Asia/Tokyo" },
  places: [
    { id: "nw", lat: 35.12, lng: 135.7, name: "North West", source: "manual" },
    { id: "se", lat: 34.68, lng: 135.98, name: "South East", source: "manual" },
  ],
  logs: [log("nw", 1, "nw"), log("se", 3, "se")],
};

test("on a phone, a marker that would lie under the + is kept clear of it, the fit still close at the top", async ({ page }) => {
  test.skip(!isPhone(), "only a phone's + floats over the map");
  await openStoredTrip(page, underPlus);
  await expect(addControl(page)).toBeVisible();
  await untilStill(page);

  const [marker, button] = [await markerBox(pin(page, "South East")), await addControl(page).boundingBox()];
  if (!button) throw new Error("the + is not rendered");
  expect(overlaps(marker, button), "the south-east marker is clear of the +").toBe(false);
  expect(await gapBelow(page, pin(page, "South East")), "nor covered by the cards").toBeGreaterThanOrEqual(0);
  await expectJustClear(page, "North West", "top");
  await expectAllAcross(page, ["North West", "South East"]);
});
