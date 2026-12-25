import { expect, test, type Locator, type Page } from "@playwright/test";
import jpeg from "jpeg-js";
import { addButton, openAddPlace, panel } from "./add-place-helpers";
import { logById, storeTrip } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { openEdit, openTodo, saveButton, todoHeading } from "./edit-helpers";
import {
  at, beijingTrip, dec5, dec6, fromGroupMenu, groupCard, groupNote, hideStops, largePhoto, openGroupTrip, palaceGroup, pinAt, ptA, savedGroupTrip, showStops, titles, undoIn,
  type GroupLog, type GroupTrip, type SavedGroup,
} from "./group-helpers";
import { centre, dragMap, isPhone, makeCurrent, mapArea, pin, pinCard, settledCentre } from "./map-helpers";
import { checkbox, shot } from "./merge-helpers";
import { startPicking, tapAt } from "./pick-helpers";

// Groups on the map (spec/features/map.md, "Groups on the map"; "Lines between places"; "Map and
// timeline together"; "Map provider", the plain drawing; spec/features/timeline.md, "Opening a
// group", "A stop's marker while a group is open"). The trip is group-helpers.ts's beijingTrip: the
// palace group "Forbidden City" runs from a to d, six stops at four unnamed points close together
// north of Tiananmen, so when the trip opens, at either size, it shows as one marker.
//
// What the screens are expected to offer, so the implementation follows them:
// - a group shown as one is a button on the map named "<name>, <N> stops" (N counted as its card
//   counts its stops): a rounded square, its cover as a background image or an img inside, its
//   border in its first stop's day's color, aria-current="location" while one of the stops it stands
//   for is current. Its tag, "<name> · <N>", is text on the map under it;
// - zoomed in, its outline is drawn under the route and markers, and its name is text on the map
//   (an element, not lettering in the map's drawing, which the plain base map has no fonts for),
//   exactly the group's name, along the outline's top.
test.use({ timezoneId: "Asia/Shanghai" });

const ptB = { lat: 39.915, lng: 116.397 };
const ptC = { lat: 39.917, lng: 116.397 };
const ptD = { lat: 39.919, lng: 116.397 };
const stopPoints = [ptA, ptB, ptC, ptD];
const day1 = "rgb(37, 99, 235)";
const day2 = "rgb(234, 88, 12)";

const groupMarker = (page: Page, name: string, stops: number) => mapArea(page).getByRole("button", { name: `${name}, ${String(stops)} stops`, exact: true });
const anyGroupMarker = (page: Page, name: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${name}, \\d+ stops$`) });
const tag = (page: Page, name: string, stops: number) => mapArea(page).getByText(`${name} · ${String(stops)}`, { exact: true });
const outlineName = (page: Page, name: string) => mapArea(page).getByText(name, { exact: true });
const palaceMarker = (page: Page) => groupMarker(page, "Forbidden City", 6);
const palaceCard = (page: Page) => groupCard(page, "Forbidden City");
const groupTitle = "Forbidden City · 11:18–13:27";
/** The open group: on a phone its sheet, on a desktop its card showing its photos. */
const openedGroup = (page: Page) =>
  isPhone() ? page.getByRole("dialog", { name: groupTitle, exact: true }).and(page.locator(".sheet")) : largePhoto(palaceCard(page));
/** That selecting the marker did not open the group: on a phone no sheet shows it; on a desktop,
 *  whose card always shows its photos, the card stays as current as it was. */
async function expectNotOpened(page: Page, cardWasCurrent: string | null): Promise<void> {
  if (isPhone()) await expect(openedGroup(page)).toHaveCount(0);
  else expect(await palaceCard(page).getAttribute("aria-current")).toBe(cardWasCurrent);
}

const stamp = "2026-12-06T01:00:00Z";
const extraLog = (id: string, date: string, hhmm: string, placeId?: string): GroupLog => ({ id, time: at(date, hhmm), createdAt: stamp, ...(placeId ? { placeId } : {}) });

// ---- Looking at the screen

/** A point on the map's own drawing near `p`, where a wheel reaches the map rather than a marker. */
async function bareNear(page: Page, p: { x: number; y: number }): Promise<{ x: number; y: number }> {
  for (const [dx, dy] of [[-50, 0], [50, 0], [0, -50], [-70, -30], [70, -30], [-90, 0], [90, 0]] as const) {
    const point = { x: p.x + dx, y: p.y + dy };
    const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, point);
    if (bare) return point;
  }
  throw new Error("no bare spot of the map near the group");
}

/**
 * Where the group is on screen now: its marker while it shows as one, else its third stop's pin.
 * A wheel's zoom still easing can swap one for the other at any moment, so neither is waited for:
 * a pin waited for as the group folds into its marker never comes back.
 */
async function groupNow(page: Page, marker: Locator): Promise<{ x: number; y: number }> {
  for (let tries = 0; tries < 20; tries++) {
    for (const shown of [marker, pinAt(page, ptC)]) {
      const b = await shown.boundingBox({ timeout: 100 }).catch(() => null);
      if (b) return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
  }
  throw new Error("neither the group's marker nor its stops show");
}

/**
 * Zooms the map by hand with the mouse wheel next to the group, as a user would, until `enough`:
 * aimed beside the group's marker while it shows, else beside its third stop's pin.
 */
async function zoomNearGroup(page: Page, marker: Locator, direction: "in" | "out", enough: () => Promise<boolean>): Promise<void> {
  for (let done = 0; !(await enough()); done++) {
    if (done >= 40) throw new Error(`zooming ${direction} never got there`);
    const aim = await bareNear(page, await groupNow(page, marker));
    await page.mouse.move(aim.x, aim.y);
    await page.mouse.wheel(0, direction === "in" ? -300 : 300);
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(600);
}

const visible = (l: Locator) => l.isVisible();
/** Zoomed in until the group shows its stops, and their pins are `apartPx` apart or more. */
async function zoomIntoGroup(page: Page, marker: Locator, apartPx = 0): Promise<void> {
  await zoomNearGroup(page, marker, "in", async () => {
    if (!(await visible(pinAt(page, ptB))) || !(await visible(pinAt(page, ptC)))) return false;
    const [b, c] = [await centre(pinAt(page, ptB)), await centre(pinAt(page, ptC))];
    return Math.hypot(b.x - c.x, b.y - c.y) >= apartPx;
  });
}

/** The average color of a few pixels around `p`. */
async function colorAt(page: Page, p: { x: number; y: number }): Promise<[number, number, number]> {
  const shot = await page.screenshot({ type: "jpeg", quality: 100, clip: { x: p.x - 2, y: p.y - 2, width: 4, height: 4 } });
  const { data } = jpeg.decode(shot, { useTArray: true });
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (data[i + k] ?? 0);
  const n = data.length / 4;
  return [(sum[0] ?? 0) / n, (sum[1] ?? 0) / n, (sum[2] ?? 0) / n];
}

/** How much bluer than red a spot is: the day 1 color tints a spot this way. */
const blueness = ([r, , b]: [number, number, number]) => b - r;

/**
 * How many pixels of the middle stretch of the line between two markers are drawn in `color`: a
 * highlighted line is wider, so it covers more of the stretch.
 */
async function linePixels(page: Page, from: Locator, to: Locator, color: string): Promise<number> {
  const want = color.match(/\d+/g)?.map(Number) ?? [];
  const [p, q] = [await centre(from), await centre(to)];
  const [y0, y1] = [p.y + (q.y - p.y) * 0.35, p.y + (q.y - p.y) * 0.65];
  const x0 = Math.min(p.x, q.x) - 10, x1 = Math.max(p.x, q.x) + 10;
  const shot = await page.screenshot({ type: "jpeg", quality: 100, clip: { x: x0, y: Math.min(y0, y1), width: x1 - x0, height: Math.abs(y1 - y0) } });
  const { data } = jpeg.decode(shot, { useTArray: true });
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.hypot((data[i] ?? 0) - (want[0] ?? 0), (data[i + 1] ?? 0) - (want[1] ?? 0), (data[i + 2] ?? 0) - (want[2] ?? 0)) < 60) n++;
  }
  return n;
}

/** Whether the whole of `el` shows inside the map, clear of any dialog over it. */
async function clearInMap(page: Page, el: Locator): Promise<boolean> {
  const [b, map] = [await el.boundingBox(), await mapArea(page).boundingBox()];
  const viewport = page.viewportSize();
  if (!b || !map || !viewport) return false;
  if (b.x < Math.max(map.x, 0) || b.y < Math.max(map.y, 0) || b.x + b.width > Math.min(map.x + map.width, viewport.width) || b.y + b.height > Math.min(map.y + map.height, viewport.height)) return false;
  for (const d of await page.getByRole("dialog").all()) {
    const c = await d.boundingBox();
    if (c && (await d.isVisible()) && b.x < c.x + c.width && c.x < b.x + b.width && b.y < c.y + c.height && c.y < b.y + b.height) return false;
  }
  return true;
}

/**
 * The map's zoom, read off two markers whose coordinates are known: MapLibre draws the world 512
 * pixels wide at zoom 0, doubling each step. Markers out of view are placed all the same.
 */
async function mapZoom(a: Locator, pa: { lat: number }, b: Locator, pb: { lat: number }): Promise<number> {
  const mercatorY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  const [p, q] = [await settledCentre(a), await settledCentre(b)];
  return Math.log2(Math.abs(p.y - q.y) / (512 * Math.abs(mercatorY(pa.lat) - mercatorY(pb.lat))));
}

const style = (l: Locator, property: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
/** Whether the marker shows a photo: a background image, or an img inside it. */
const showsPhoto = async (l: Locator) => (await style(l, "background-image")).includes("url(") || (await l.locator("img").count()) > 0;

// ---- Zoomed out

// "Zoomed out ... the group shows as one marker at the middle of those places, in place of their
// markers: a rounded square, not a round pin, showing the group's cover ... and ringed in its first
// stop's day's color, with a tag under it giving its name and its stops ... Its name and count are
// the marker's name for a screen reader."
test("zoomed out, a group shows as one rounded marker with its cover and a tag, in place of its stops' pins", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const marker = palaceMarker(page);
  await expect(marker).toBeVisible();
  await settledCentre(marker);
  // "counted as its card counts them, stops without a place included": a, hall, c, tea, shop, d.
  await expect(tag(page, "Forbidden City", 6)).toBeVisible();
  for (const p of stopPoints) await expect(pinAt(page, p)).toHaveCount(0);
  await expect(pin(page, "Tiananmen")).toBeVisible();
  await expect(pin(page, "Jingshan Park")).toBeVisible();

  // A rounded square, not a round pin.
  const box = await marker.boundingBox();
  if (!box) throw new Error("the marker is not rendered");
  const corner = await style(marker, "border-top-left-radius");
  const radius = corner.endsWith("%") ? (parseFloat(corner) / 100) * box.width : parseFloat(corner);
  expect(radius, "rounded").toBeGreaterThan(0);
  expect(radius, "a square's corner, not a circle's").toBeLessThan(box.width * 0.35);
  expect(await style(pin(page, "Tiananmen"), "border-top-left-radius"), "a place's pin stays round").toBe("50%");
  // Its cover, ringed in day 1's color.
  expect(await showsPhoto(marker), "shows the group's cover").toBe(true);
  expect(await style(marker, "border-top-color")).toBe(day1);
  // The tag is under it.
  const tagBox = await tag(page, "Forbidden City", 6).boundingBox();
  if (!tagBox) throw new Error("the tag is not rendered");
  expect(tagBox.y, "the tag is under the marker").toBeGreaterThanOrEqual(box.y + box.height / 2);
  expect(Math.abs(tagBox.x + tagBox.width / 2 - (box.x + box.width / 2)), "the tag is centred under it").toBeLessThan(box.width);
  // At the middle of its places: between Tiananmen and Jingshan Park on the map.
  const [m, t, j] = [await centre(marker), await centre(pin(page, "Tiananmen")), await centre(pin(page, "Jingshan Park"))];
  expect(m.y).toBeLessThan(t.y);
  expect(m.y).toBeGreaterThan(j.y);

  await shot(page, "group-map-zoomed-out.png");
});

// "The tag is drawn above place pins, so a pin beside the group never covers it, and a tap on the
// tag goes to whatever is under it, so those pins stay tappable".
test("the tag is drawn over a pin beside the group, and a tap on it there still reaches the pin", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const marker = palaceMarker(page);
  await expect(marker).toBeVisible();
  await settledCentre(marker);
  const label = tag(page, "Forbidden City", 6);
  const beside = pin(page, "Tiananmen");
  // The point of the tag nearest the pin's centre, once it is well inside the round pin.
  const overlap = async () => {
    const [box, at] = [await label.boundingBox(), await centre(beside)];
    if (!box) return undefined;
    const p = { x: Math.min(Math.max(at.x, box.x + 2), box.x + box.width - 2), y: Math.min(Math.max(at.y, box.y + 2), box.y + box.height - 2) };
    return Math.hypot(p.x - at.x, p.y - at.y) < 14 ? p : undefined;
  };
  // Zooming out draws Tiananmen in under the tag.
  await zoomNearGroup(page, marker, "out", async () => (await overlap()) !== undefined);
  const point = await overlap();
  if (!point) throw new Error("the pin and the tag never overlapped");

  // A tap goes through the tag, so hit testing skips it: let it be hit for this one look, which
  // then tells what is painted on top.
  const onTop = await label.evaluate((el: HTMLElement, { x, y }) => {
    const before = el.style.pointerEvents;
    el.style.pointerEvents = "auto";
    const hit = document.elementFromPoint(x, y);
    el.style.pointerEvents = before;
    return el.contains(hit);
  }, point);
  expect(onTop, "the tag is drawn over the pin").toBe(true);
  await shot(page, "group-map-tag-over-pin.png");

  await expect(pinCard(page, "Tiananmen")).toHaveCount(0);
  await page.mouse.click(point.x, point.y);
  await expect(pinCard(page, "Tiananmen")).toBeVisible();
});

// "A place with any log that is not a stop of the group ... keeps its own marker when the group
// shows as one, and its visit count counts all its logs, as before. The group's marker stands only
// for places whose logs are all its stops ... A stop at a place that keeps its own marker is shown
// by that marker: it carries the halo when that stop is current".
test("a place also visited outside the group keeps its own pin and full count, and its halo when its stop is current", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup], { logs: [extraLog("again", dec6, "10:00", "pt-a")] }));
  await expect(palaceMarker(page)).toBeVisible();
  await expect(pinAt(page, ptA)).toHaveAccessibleName(/, 2 visits$/);
  for (const p of [ptB, ptC, ptD]) await expect(pinAt(page, p)).toHaveCount(0);

  await showStops(palaceCard(page)).click();
  await makeCurrent(page, "a");
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(palaceMarker(page)).not.toHaveAttribute("aria-current", "location");
  await expect(mapArea(page).locator('[aria-current="location"]')).toHaveCount(1);
});

// ---- Zoomed in

// "Zoomed in, past that, the stops' own markers show with the route between them, as any places
// do, and around them a soft shaded outline ... in its first stop's day's color, its name written
// along its top."
test("zoomed in, the stops' own pins show inside a shaded outline with the group's name along its top", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(palaceMarker(page)).toBeVisible();
  await zoomIntoGroup(page, palaceMarker(page), 80);

  await expect(palaceMarker(page)).toHaveCount(0);
  await expect(tag(page, "Forbidden City", 6)).toHaveCount(0);
  for (const p of stopPoints) await expect(pinAt(page, p)).toBeVisible();
  const label = outlineName(page, "Forbidden City");
  await expect(label).toBeVisible();

  // Its name along its top: above the northernmost stop's pin, over the stops.
  const [l, d] = [await centre(label), await centre(pinAt(page, ptD))];
  expect(l.y, "the name is above the stops").toBeLessThan(d.y);
  expect(Math.abs(l.x - d.x), "the name is over the stops").toBeLessThan(150);

  // Shaded in day 1's color between the stops, and not away from them.
  const [b, c] = [await centre(pinAt(page, ptB)), await centre(pinAt(page, ptC))];
  const inside = await colorAt(page, { x: (b.x + c.x) / 2 + 12, y: (b.y + c.y) / 2 });
  const outside = await colorAt(page, { x: (b.x + c.x) / 2 + 140, y: (b.y + c.y) / 2 });
  expect(blueness(inside), "the outline is shaded in the day's color").toBeGreaterThan(blueness(outside) + 8);

  await shot(page, "group-map-zoomed-in.png");
});

// "Zoomed out, while the places of its stops would fit within about three markers' width ...
// Zoomed in, past that": both ways, by hand.
test("zooming in shows the stops and zooming out again shows the group as one", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const marker = palaceMarker(page);
  await expect(marker).toBeVisible();

  await zoomNearGroup(page, marker, "in", () => visible(pinAt(page, ptC)));
  await expect(marker).toHaveCount(0);
  await expect(outlineName(page, "Forbidden City")).toBeVisible();

  await zoomNearGroup(page, marker, "out", () => visible(marker));
  for (const p of stopPoints) await expect(pinAt(page, p)).toHaveCount(0);
  await expect(outlineName(page, "Forbidden City")).toHaveCount(0);
  await expect(tag(page, "Forbidden City", 6)).toBeVisible();
});

// ---- Selecting the group's marker

// "Selecting a group's marker opens the group, as tapping its card does: its first stop becomes
// current, unless one already is, the timeline scrolls to the group's card, and the map frames its
// stops' places, clear of what overlaps the map, so its stops and its outline show ... The group's
// card is scrolled to and stays collapsed ... It opens no pin card."
test("selecting the group's marker opens the group, scrolls to its card and frames its stops", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await makeCurrent(page, "heaven");
  await expect(pin(page, "Temple of Heaven")).toHaveAttribute("aria-current", "location");

  await palaceMarker(page).click();

  await expect(openedGroup(page)).toBeVisible();
  // Framed: zoomed in, so the stops show, each clear of what overlaps the map, with the outline.
  await expect(palaceMarker(page)).toHaveCount(0);
  for (const p of stopPoints) await expect.poll(() => clearInMap(page, pinAt(page, p)), { message: "each stop is in view", timeout: 10_000 }).toBe(true);
  await expect(outlineName(page, "Forbidden City")).toBeVisible();
  // Its first stop is current, without the group being expanded.
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(palaceCard(page)).toHaveAttribute("aria-current", "true");
  await expect(palaceCard(page)).toBeInViewport();
  await expect(showStops(palaceCard(page))).toBeVisible();
  await expect(logById(page, "a")).toBeHidden();
  // No pin card.
  await expect(mapArea(page).getByText(/^Day \d+ · /)).toHaveCount(0);
  // "the frame goes no closer than street level".
  expect(await mapZoom(pinAt(page, ptA), ptA, pinAt(page, ptD), ptD)).toBeLessThanOrEqual(17.05);

  await shot(page, "group-map-opened.png");
});

// "A group opened from its marker shows its stops while it is open, however close together they are
// on screen, and shows as one marker again once the user goes to a log outside it or zooms out (the
// user's decision, December 2026): on a phone the map strip above the sheet is about a third of the
// screen, too short on a short phone to frame the outline at a zoom where the stops spread apart."
test.describe("on a short phone, where the frame cannot spread the stops apart", () => {
  test.use({ viewport: { width: 390, height: 667 } });
  test.beforeEach(() => { test.skip(!isPhone(), "a desktop's map is tall enough to spread the stops"); });

  async function openFromMarker(page: Page): Promise<void> {
    await openGroupTrip(page, beijingTrip([palaceGroup]));
    await palaceMarker(page).click();
    await expect(openedGroup(page)).toBeVisible();
    // Once the map has stopped resizing under the sheet.
    await page.waitForTimeout(800);
    await expect(palaceMarker(page)).toHaveCount(0);
    for (const p of stopPoints) await expect.poll(() => clearInMap(page, pinAt(page, p)), { message: "each stop is in view", timeout: 10_000 }).toBe(true);
    await expect(outlineName(page, "Forbidden City")).toBeVisible();
  }

  test("a group opened from its marker shows its stops, however close they are on screen", async ({ page }) => {
    await openFromMarker(page);
    // Close enough that they would show as one marker, were the group not open.
    const [a, d] = [await centre(pinAt(page, ptA)), await centre(pinAt(page, ptD))];
    expect(Math.abs(a.y - d.y)).toBeLessThanOrEqual(3 * 44);
    await shot(page, "group-map-opened-short-phone.png");
  });

  test("it keeps showing its stops when another of them becomes current", async ({ page }) => {
    await openFromMarker(page);
    await pinAt(page, ptC).click();
    await expect(pinAt(page, ptC)).toHaveAttribute("aria-current", "location");
    await page.waitForTimeout(800);
    await expect(palaceMarker(page)).toHaveCount(0);
    for (const p of stopPoints) await expect(pinAt(page, p)).toBeVisible();
    await expect(outlineName(page, "Forbidden City")).toBeVisible();
  });

  test("it shows as one marker again once the user goes to a log outside it", async ({ page }) => {
    await openFromMarker(page);
    await pin(page, "Tiananmen").click();
    await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
    await expect(palaceMarker(page)).toBeVisible();
    for (const p of stopPoints) await expect(pinAt(page, p)).toHaveCount(0);
  });

  test("it shows as one marker again once the user zooms out", async ({ page }) => {
    await openFromMarker(page);
    const aim = await bareNear(page, await centre(pinAt(page, ptC)));
    await page.mouse.move(aim.x, aim.y);
    await page.mouse.wheel(0, 100);
    await expect(palaceMarker(page)).toBeVisible();
    await expect(outlineName(page, "Forbidden City")).toHaveCount(0);
  });
});

// "its first stop becomes current, unless one already is".
test("selecting the group's marker keeps a stop that is already current", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await showStops(palaceCard(page)).click();
  await makeCurrent(page, "c");
  await expect(palaceMarker(page)).toHaveAttribute("aria-current", "location");
  await palaceMarker(page).click();
  await expect(openedGroup(page)).toBeVisible();
  await expect(pinAt(page, ptC)).toHaveAttribute("aria-current", "location");
});

// "While a stop's edit form is open or logs are being chosen, selecting the marker does nothing".
test("selecting the group's marker does nothing while logs are being chosen", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startChoosingAt(page, "gate");
  // Starting to choose fits the places clear of the choosing bar (map.md, "Map and timeline
  // together"); the marker is measured once that has settled.
  const before = await settledCentre(palaceMarker(page));
  const wasCurrent = await palaceCard(page).getAttribute("aria-current");
  await palaceMarker(page).click();
  await page.waitForTimeout(800);
  await expect(checkbox(page, "gate")).toBeChecked();
  await expectNotOpened(page, wasCurrent);
  await expect(palaceMarker(page)).toBeVisible();
  const after = await centre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

test("selecting the group's marker does nothing while a stop's edit form is open", async ({ page }) => {
  test.skip(isPhone(), "on a phone the edit form's sheet covers the map");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await showStops(palaceCard(page)).click();
  const where = await openEdit(page, "hall", titles.hall);
  const before = await settledCentre(palaceMarker(page));
  const wasCurrent = await palaceCard(page).getAttribute("aria-current");
  await palaceMarker(page).click();
  await page.waitForTimeout(800);
  await expect(saveButton(where)).toBeVisible();
  await expectNotOpened(page, wasCurrent);
  const after = await centre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

// "While a log's edit form is open ... selecting the marker does nothing", a log outside the group
// too.
test("selecting the group's marker does nothing while a log outside the group is being edited", async ({ page }) => {
  test.skip(isPhone(), "on a phone the edit form's sheet covers the map");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await openEdit(page, "gate", titles.gate);
  const before = await settledCentre(palaceMarker(page));
  const wasCurrent = await palaceCard(page).getAttribute("aria-current");
  await palaceMarker(page).click();
  await page.waitForTimeout(800);
  await expect(saveButton(where)).toBeVisible();
  await expectNotOpened(page, wasCurrent);
  const after = await centre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

// "and it does nothing while a panel (adding a place, the to-do list) stands in for the timeline".
test("selecting the group's marker does nothing while the to-do list stands in for the timeline", async ({ page }) => {
  test.skip(isPhone(), "on a phone the to-do list covers the map");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  const before = await settledCentre(palaceMarker(page));
  await palaceMarker(page).click();
  await page.waitForTimeout(800);
  await expect(todoHeading(page)).toBeVisible();
  await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
  await expect(palaceMarker(page)).toBeVisible();
  const after = await centre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

// ---- Picking a point

// "While a point is being picked ("Adding a place on the map"), every group shows its stops at any
// zoom, so each of its places can be tapped and picked."
test("while a point is being picked a group shows its stops, and a tap on one picks that place", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(palaceMarker(page)).toBeVisible();
  await openAddPlace(page);
  await startPicking(page);

  await expect(palaceMarker(page)).toHaveCount(0);
  for (const p of stopPoints) await expect(pinAt(page, p)).toBeVisible();
  await expect(outlineName(page, "Forbidden City")).toBeVisible();
  await shot(page, "group-map-picking.png");

  // The last stop's pin lies over its neighbours', which are close at this zoom.
  await tapAt(page, await settledCentre(pinAt(page, ptD)));
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toHaveCount(0);
  await addButton(page).click();
  await expect.poll(async () => (await savedGroupTrip(page)).logs.filter((l) => l.placeId === "pt-d").length).toBe(2);
});

test("a group shows as one again once picking is cancelled", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openAddPlace(page);
  await startPicking(page);
  await expect(palaceMarker(page)).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(palaceMarker(page)).toBeVisible();
  for (const p of stopPoints) await expect(pinAt(page, p)).toHaveCount(0);
});

// timeline.md, "A stop's marker while a group is open": "Selecting on the map the marker of a place
// one of its stops is at expands the group in the timeline and goes to that stop: the stop becomes
// current and is in view, and on a phone the sheet shows that stop instead of the group."
test("after the group's marker opens it, a stop's pin expands the group and goes to that stop", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await palaceMarker(page).click();
  await expect(openedGroup(page)).toBeVisible();
  await expect.poll(() => clearInMap(page, pinAt(page, ptC)), { timeout: 10_000 }).toBe(true);

  await pinAt(page, ptC).click();
  await expect(hideStops(palaceCard(page))).toBeVisible();
  await expect(pinAt(page, ptC)).toHaveAttribute("aria-current", "location");
  if (isPhone()) await expect(page.getByRole("dialog", { name: titles.c, exact: true })).toBeVisible();
  else {
    await expect(logById(page, "c")).toHaveAttribute("aria-current", "true");
    await expect(logById(page, "c")).toBeInViewport();
  }
});

// ---- The current log

// "When the current log is a stop of a group shown as one marker, that marker carries the current
// log's halo and thicker ring".
test("the group's marker takes the halo and thicker ring when one of its stops is current", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const marker = palaceMarker(page);
  await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
  await expect(marker).not.toHaveAttribute("aria-current", "location");
  const ring = parseFloat(await style(marker, "border-top-width"));

  await showStops(palaceCard(page)).click();
  await makeCurrent(page, "c");
  await expect(marker).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Tiananmen")).not.toHaveAttribute("aria-current", "location");
  expect(parseFloat(await style(marker, "border-top-width")), "a thicker ring").toBeGreaterThan(ring);
  // The halo fades in, so it is read once it has.
  await expect.poll(() => style(marker, "box-shadow"), { message: "a halo" }).toContain("rgba(37, 99, 235");

  await shot(page, "group-map-current.png");
});

// "and pulses where a place's marker would".
test("the group's marker pulses when the map arrives at a stop it stands for", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(palaceMarker(page)).toBeVisible();
  await showStops(palaceCard(page)).click();
  // Moved by hand, far enough that the stop is no longer in view.
  await dragMap(page, isPhone() ? 260 : 600, 0);
  await makeCurrent(page, "c");
  await expect(palaceMarker(page)).toHaveAttribute("aria-current", "location");
  await expect.poll(() => palaceMarker(page).evaluate((el) => getComputedStyle(el).animationName), { timeout: 10_000 }).toMatch(/pulse/);
});

// "and the line leading to it is highlighted, whichever of its stops is current".
test("the line into the group's marker is highlighted when a later stop is current", async ({ page }) => {
  // Tiananmen moved south, so the line from it into the group is long enough to look at.
  const trip = beijingTrip([palaceGroup]);
  const moved: GroupTrip = { ...trip, places: trip.places.map((p) => (p.id === "tiananmen" ? { ...p, lat: 39.895 } : p)) };
  await openGroupTrip(page, moved);
  const marker = palaceMarker(page);
  await expect(marker).toBeVisible();
  await settledCentre(marker);
  const plain = await linePixels(page, pin(page, "Tiananmen"), marker, day1);
  expect(plain, "the line from Tiananmen into the group is drawn").toBeGreaterThan(0);

  await showStops(palaceCard(page)).click();
  await makeCurrent(page, "d");
  await expect(marker).toHaveAttribute("aria-current", "location");
  await settledCentre(marker);
  await expect.poll(() => linePixels(page, pin(page, "Tiananmen"), marker, day1), { message: "the line is highlighted" }).toBeGreaterThan(plain * 1.3);
});

// "and pulses where a place's marker would", which does not where the device reduces motion.
test("the group's marker does not pulse where the device reduces motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await showStops(palaceCard(page)).click();
  await dragMap(page, isPhone() ? 260 : 600, 0);
  await makeCurrent(page, "c");
  await expect(palaceMarker(page)).toHaveClass(/\barrived\b/);
  expect(await style(palaceMarker(page), "animation-name")).toBe("none");
});

// "ringed in its first stop's day's color".
test("a group starting on the second day is ringed in that day's color", async ({ page }) => {
  const altar = { id: "altar", lat: 39.884, lng: 116.4066, name: "Circular Mound", source: "search" };
  const south: SavedGroup = { id: "grp-south", name: "Temple grounds", logs: ["heaven", "mound"] };
  await openGroupTrip(page, beijingTrip([south], { places: [altar], logs: [extraLog("mound", dec6, "10:00", "altar")] }));
  await expect(groupMarker(page, "Temple grounds", 2)).toBeVisible();
  expect(await style(groupMarker(page, "Temple grounds", 2), "border-top-color")).toBe(day2);
});

// "outlines and their names; outlines lie under the route and every marker": a name is under the
// markers too, also a group's marker made after the name was.
test("an outline's name lies under a group's marker made after it", async ({ page }) => {
  const evening: SavedGroup = { id: "grp-evening", name: "Evening walk", logs: ["jingshan", "dusk"] };
  await openGroupTrip(page, beijingTrip([palaceGroup, evening], { logs: [extraLog("lunch", dec5, "14:00", "jingshan"), extraLog("dusk", dec5, "17:00", "heaven")] }));
  await expect(palaceMarker(page)).toBeVisible();
  await fromGroupMenu(palaceCard(page), "Ungroup");
  await expect(palaceMarker(page)).toHaveCount(0);
  await undoIn(groupNote(page, "Ungrouped Forbidden City")).click();
  await expect(palaceMarker(page)).toBeVisible();
  // Later in the page is drawn over, among markers without a z-index of their own.
  const nameFirst = () => mapArea(page).evaluate((map) => {
    const name = map.querySelector(".outline-name"), marker = map.querySelector(".group-pin")?.closest(".marker");
    return name && marker ? Boolean(name.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING) : undefined;
  });
  await expect.poll(nameFirst).toBe(true);
});

// ---- Stops without places or photos

// "a group none of whose stops has a place has no marker and no outline".
test("a group none of whose stops has a place draws nothing on the map", async ({ page }) => {
  const gift: SavedGroup = { id: "grp-gift", name: "Gift stop", logs: ["tea", "shop"] };
  await openGroupTrip(page, beijingTrip([gift]));
  await expect(groupCard(page, "Gift stop")).toBeVisible();
  await expect(pinAt(page, ptC)).toBeVisible();
  await expect(anyGroupMarker(page, "Gift stop")).toHaveCount(0);
  await expect(mapArea(page).getByText(/Gift stop/)).toHaveCount(0);
});

// "one whose stops are all at one place shows as one marker in that place's, with a round outline
// when zoomed in; selecting it frames that place as closely as the stops show". The outline's
// roundness is hull's (src/domain/group-map.test.ts): next to the current stop's pin its halo, in
// the same color, hides the shading.
test("a group at one place shows as one marker there, and selecting it shows the place's pin in its outline", async ({ page }) => {
  const walk: SavedGroup = { id: "grp-park", name: "Jingshan Park walk", logs: ["jingshan", "hill"] };
  await openGroupTrip(page, beijingTrip([walk], { logs: [extraLog("hill", dec5, "15:30", "jingshan")] }));
  const marker = groupMarker(page, "Jingshan Park walk", 2);
  await expect(marker).toBeVisible();
  await expect(tag(page, "Jingshan Park walk", 2)).toBeVisible();
  await expect(pin(page, "Jingshan Park, 2 visits")).toHaveCount(0);

  await marker.click();
  await expect(pin(page, "Jingshan Park, 2 visits")).toBeVisible();
  await expect(marker).toHaveCount(0);
  await expect(outlineName(page, "Jingshan Park walk")).toBeVisible();
  await expect.poll(() => clearInMap(page, pin(page, "Jingshan Park, 2 visits")), { timeout: 10_000 }).toBe(true);
  // "as closely as the stops show": street level, no closer.
  expect(await mapZoom(pin(page, "Jingshan Park, 2 visits"), { lat: 39.925 }, pin(page, "Tiananmen"), { lat: 39.9087 })).toBeCloseTo(17, 1);
  await shot(page, "group-map-one-place.png");
});

// "A group without photos has a blank marker, as a place without photos does."
test("a group without photos has a blank marker", async ({ page }) => {
  const trip = beijingTrip([palaceGroup]);
  const stops = new Set(["a", "hall", "c", "tea", "shop", "d"]);
  await openGroupTrip(page, { ...trip, photos: trip.photos.filter((p) => !stops.has(p.logId)) });
  await expect(palaceMarker(page)).toBeVisible();
  expect(await showsPhoto(palaceMarker(page)), "no photo on the group's marker").toBe(false);
  expect(await showsPhoto(pin(page, "Tiananmen")), "a place with photos shows one").toBe(true);
  await shot(page, "group-map-no-photos.png");
});

// "a group with no such place has no marker of its own, and shows its outline when zoomed in".
test("a group all of whose places are visited outside it has no marker, only its outline", async ({ page }) => {
  const evening: SavedGroup = { id: "grp-evening", name: "Evening walk", logs: ["jingshan", "dusk"] };
  await openGroupTrip(page, beijingTrip([evening], { logs: [extraLog("lunch", dec5, "14:00", "jingshan"), extraLog("dusk", dec5, "17:00", "heaven")] }));
  await expect(groupCard(page, "Evening walk")).toBeVisible();
  await expect(pin(page, "Jingshan Park, 2 visits")).toBeVisible();
  await expect(pin(page, "Temple of Heaven, 2 visits")).toBeVisible();
  await expect(anyGroupMarker(page, "Evening walk")).toHaveCount(0);
  await expect(outlineName(page, "Evening walk")).toBeVisible();
});

// "Groups with the same name, as removing a middle stop leaves, are separate groups on the map too."
test("two groups with the same name show as two markers", async ({ page }) => {
  const first: SavedGroup = { id: "grp-1", name: "Forbidden City", logs: ["a", "hall"] };
  const second: SavedGroup = { id: "grp-2", name: "Forbidden City", logs: ["c", "d"] };
  await openGroupTrip(page, beijingTrip([first, second]));
  await expect(groupMarker(page, "Forbidden City", 2)).toBeVisible();
  await expect(groupMarker(page, "Forbidden City", 4)).toBeVisible();
  await expect(tag(page, "Forbidden City", 2)).toBeVisible();
  await expect(tag(page, "Forbidden City", 4)).toBeVisible();
  const [one, two] = [await centre(groupMarker(page, "Forbidden City", 2)), await centre(groupMarker(page, "Forbidden City", 4))];
  expect(one.y, "the first group, further south, is lower on the map").toBeGreaterThan(two.y);
});

// ---- The pin card

// "A pin card open on a place whose marker becomes part of a group's marker goes, as when its place
// has no marker any more." Undoing Ungroup brings the group back with the map where it is.
test("a pin card goes when its place becomes part of a group's marker", async ({ page }) => {
  // Every stop at the palace's two ends, far enough apart for two pins, close enough for one marker.
  const trip = beijingTrip([palaceGroup]);
  const twoEnds: GroupTrip = { ...trip, logs: trip.logs.map((l) => (l.id === "hall" ? { ...l, placeId: "pt-a" } : l.id === "c" ? { ...l, placeId: "pt-d" } : l)) };
  await openGroupTrip(page, twoEnds);
  const before = await settledCentre(palaceMarker(page));

  await fromGroupMenu(palaceCard(page), "Ungroup");
  const note = groupNote(page, "Ungrouped Forbidden City");
  await expect(note).toBeVisible();
  await expect(palaceMarker(page)).toHaveCount(0);
  await pinAt(page, ptD).click();
  const card = pinCard(page, titles.d);
  await expect(card).toBeVisible();

  await undoIn(note).click();
  await expect(palaceMarker(page)).toBeVisible();
  await expect(card).toHaveCount(0);
  // It went because its place is in the marker, not because the map moved.
  const after = await settledCentre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

// ---- The plain drawing

// "The plain drawing shown without WebGL ("Map provider") draws every place, as before, and no group."
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("the plain drawing shows every stop's place and no group", async ({ page }) => {
    const trip = beijingTrip([palaceGroup]);
    await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    for (const p of stopPoints) await expect(pinAt(page, p)).toBeVisible();
    await expect(anyGroupMarker(page, "Forbidden City")).toHaveCount(0);
    await expect(mapArea(page).getByText(/Forbidden City/)).toHaveCount(0);
  });
});
