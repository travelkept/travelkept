// Shared steps for drawing around places while choosing logs (spec/features/timeline.md, "Choosing
// logs", "Drawing around places"; "Layout", the back button's layers; "Following the map";
// spec/features/map.md, "Map and timeline together"). The trip is written straight into the
// browser's file storage (as group-helpers.ts and merge-helpers.ts do), so each test starts from an
// exact state. Loops are drawn along screen points worked out from where the places' pins are on
// screen at the moment of drawing, with the mouse on a desktop and one finger (the browser's own
// touch input) on a phone.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - while choosing (merge-helpers.ts), the map (the element labelled "Map") holds a button named
//   "Draw" (its lasso icon aside), with aria-pressed "false", and "true" while drawing. It is absent
//   while not choosing, and on the plain drawing shown without WebGL;
// - while drawing on a phone, the trip's name (its heading) and the "Trip menu" button fade out
//   (hidden, or opacity 0), the row of cards (the region "Logs by day") folds away, and the bar's
//   buttons (Cancel, Delete, Group, "Merge N logs") go: what shows instead is the line "Draw around
//   the places to group" (text, exact) and a button "Done". On a desktop the heading, "Trip menu",
//   the list and its bar stay, and the same line and "Done" show over the map, in its upper half;
//   the map's attribution (`.maplibregl-ctrl-attrib`) stays;
// - after a loop that catches nothing, that line reads "No places of Day 2 inside" (the day being
//   viewed), until the next loop;
// - while drawing, what takes the mouse or the finger lies inside the map element (an overlay over
//   the map's drawing, holding no text or button where it is drawn on), so a point of the map
//   still hits an element inside "Map";
// - while the mouse or a finger is down drawing, the map holds one element `.lasso-line`: the line
//   being drawn (an svg, or a path in one), whose stroke is the color of the day being viewed, the
//   color the pins of that day are ringed in (a pin's border color). It is gone once let go, and
//   when drawing stops with it not let go;
// - after a loop that catches logs, the map holds one element `.lasso-loop`: the loop kept on the
//   map, whose box encloses the caught places' pins, which moves with the map when it is panned
//   (it is fixed to the map's ground, not the screen), and whose stroke is the day's color. It is
//   absent while there is no kept loop (never drawn, cleared, unticked away, choosing ended);
// - a place caught by the kept loop is ringed in teal: its pin (the button named by the place, or
//   the `.marker` element around it) carries the class `lasso-caught` while a log of it the loop
//   caught stays ticked;
// - a card ticked as a log between the loop's first and last caught carries the text "in between"
//   (exact) beside its checkbox, while it stays ticked; a log ticked by hand carries none;
// - the bar (merge-helpers.ts's `bar`, around "Merge N logs" and Cancel) holds, after a loop, the
//   line "6 logs · +2 in between" ("6 logs" when no ticked log has the tag, "1 log · Choose two or
//   more" for one), then why Merge waits, then why Group waits, each its own line, in that order in
//   the bar's text. A tap refused after a loop puts "Only the first or last log can be unticked" or
//   "Only the log just before or after can be added" in that line until the next tap, loop or Clear;
// - the bar holds a button "Clear" while any log is ticked, and none (or a disabled one) while none
//   is.
import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, titleButton, type StoredTripJson } from "./card-helpers";
import { dayHeading } from "./group-helpers";
import { mapArea, settledCentre, untilStill, zoomOutUntil } from "./map-helpers";
import { bar, startMerging } from "./merge-helpers";

export const onPhone = () => test.info().project.name === "phone";

// ---- The trip: three days in Beijing, Saturday 5 to Monday 7 December 2026, at +08:00.

const dec5 = "2026-12-05";
const dec6 = "2026-12-06";
const dec7 = "2026-12-07";
const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const stamp = "2026-12-05T01:00:00Z";

interface LassoPlace {
  id: string;
  lat: number;
  lng: number;
  name: string;
  source: string;
}
interface LassoLog {
  id: string;
  time: ReturnType<typeof at>;
  createdAt: string;
  placeId?: string;
  title?: string;
}
export interface LassoGroup {
  id: string;
  name: string;
  logs: string[];
}

const place = (id: string, name: string, lat: number, lng: number): LassoPlace => ({ id, lat, lng, name, source: "search" });

// The Forbidden City's four points lie in a short line north to south; the others around it, each
// some way off: the hotel to the south-west, Wangfujing to the east, Jingshan to the north, Quanjude
// and Tiananmen Square to the south, Beihai to the north-west.
const hotel = place("hotel", "Grand Hotel", 39.91, 116.387);
const square = place("square", "Tiananmen Square", 39.9055, 116.3975);
const gate = place("gate", "Meridian Gate", 39.9135, 116.3972);
const hall = place("hall", "Hall of Supreme Harmony", 39.916, 116.3978);
const snacks = place("snacks", "Wangfujing Snack Street", 39.915, 116.408);
const garden = place("garden", "Imperial Garden", 39.9195, 116.3966);
const north = place("north", "Gate of Divine Might", 39.922, 116.3972);
const jingshan = place("jingshan", "Jingshan Park", 39.9265, 116.3966);
const quanjude = place("quanjude", "Quanjude", 39.904, 116.4);
const beihai = place("beihai", "Beihai Park", 39.925, 116.385);
const allPlaces = [hotel, square, gate, hall, snacks, garden, north, jingshan, quanjude, beihai];

/** The places' names, as their pins are named (with ", N visits" when visited more than once). */
export const places = {
  hotel: hotel.name,
  square: square.name,
  gate: gate.name,
  hall: hall.name,
  snacks: snacks.name,
  garden: garden.name,
  north: north.name,
  jingshan: jingshan.name,
  quanjude: quanjude.name,
  beihai: beihai.name,
} as const;
/** The Forbidden City's places: the site a loop is drawn around. */
export const site = [places.gate, places.hall, places.garden, places.north];

const log = (id: string, date: string, hhmm: string, fields: Partial<LassoLog> = {}): LassoLog => ({ id, time: at(date, hhmm), createdAt: stamp, ...fields });
let hashes = 0;
const photoAt = (logId: string, date: string, hhmm: string, p: LassoPlace) => {
  hashes += 1;
  return { id: `p-${logId}`, logId, contentHash: String(hashes).padStart(12, "7").padEnd(64, "e"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: p.lat, lng: p.lng } };
};

/**
 * Beijing, home zone Asia/Shanghai; every log has one photo at its place except tea.
 * Day 1, Sat 5 Dec: square, Tiananmen Square, 16:00; h1, Grand Hotel, 18:00.
 * Day 2, Sun 6 Dec, the palace day:
 * - h2, Grand Hotel, 08:00;
 * - gate, Meridian Gate, 09:00;          (the site)
 * - hall, Hall of Supreme Harmony, 09:40; (the site)
 * - tea, "Tea break", 10:10: written by hand, no place, no photos;
 * - lunch, Wangfujing Snack Street, 11:00: away to the east;
 * - garden, Imperial Garden, 12:30;      (the site)
 * - north, Gate of Divine Might, 13:30;  (the site)
 * - jingshan, Jingshan Park, 15:00;
 * - dinner, Quanjude, 19:00.
 * Day 3, Mon 7 Dec: h3, Grand Hotel, 08:30; beihai, Beihai Park, 10:00.
 * A loop around the site on Day 2 catches gate, hall, garden and north, and ticks tea and lunch
 * between them: "6 logs · +2 in between". The hotel has a log on each day.
 */
export function lassoTrip(groups: LassoGroup[] = []): StoredTripJson & { groups?: LassoGroup[] } {
  const rows: [string, string, string, LassoPlace | undefined, string?][] = [
    ["square", dec5, "16:00", square],
    ["h1", dec5, "18:00", hotel],
    ["h2", dec6, "08:00", hotel],
    ["gate", dec6, "09:00", gate],
    ["hall", dec6, "09:40", hall],
    ["tea", dec6, "10:10", undefined, "Tea break"],
    ["lunch", dec6, "11:00", snacks],
    ["garden", dec6, "12:30", garden],
    ["north", dec6, "13:30", north],
    ["jingshan", dec6, "15:00", jingshan],
    ["dinner", dec6, "19:00", quanjude],
    ["h3", dec7, "08:30", hotel],
    ["beihai", dec7, "10:00", beihai],
  ];
  return {
    schemaVersion: 1,
    trip: { id: "beijing-lasso", name: "Beijing by the palace", homeZone: "Asia/Shanghai" },
    places: allPlaces,
    logs: rows.map(([id, date, hhmm, p, title]) => log(id, date, hhmm, { ...(p ? { placeId: p.id } : {}), ...(title === undefined ? {} : { title }) })),
    photos: rows.flatMap(([id, date, hhmm, p]) => (p ? [photoAt(id, date, hhmm, p)] : [])),
    ...(groups.length > 0 ? { groups } : {}),
  };
}

/** The logs in the timeline's order, by day. */
const day1 = ["square", "h1"];
const day2 = ["h2", "gate", "hall", "tea", "lunch", "garden", "north", "jingshan", "dinner"];
const day3 = ["h3", "beihai"];
const allLogs = [...day1, ...day2, ...day3];
/** What a loop around the site ticks on Day 2, and of those the logs between. */
export const siteRun = ["gate", "hall", "tea", "lunch", "garden", "north"];
export const siteBetween = ["tea", "lunch"];

/** The palace's inner court as a group: garden and north. */
export const innerCourt: LassoGroup = { id: "grp-inner", name: "Inner court", logs: ["garden", "north"] };
/** The evening as a group: jingshan and dinner, just after the site's run. */
export const evening: LassoGroup = { id: "grp-evening", name: "Evening walk", logs: ["jingshan", "dinner"] };

/** Writes the trip, with a copy of a fixture photo for each of its photos, and opens it. */
export async function openLassoTrip(page: Page, groups: LassoGroup[] = []): Promise<void> {
  const trip = lassoTrip(groups);
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await expect(placePin(page, places.gate)).toBeVisible();
}

// ---- What the screens offer

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A place's pin on the map, by its name, with or without its count of visits. */
export const placePin = (page: Page, name: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${escapeRe(name)}(, \\d+ visits)?$`) });
export const drawButton = (page: Page) => mapArea(page).getByRole("button", { name: "Draw", exact: true });
export const drawHint = "Draw around the places to group";
export const hint = (page: Page, text = drawHint) => page.getByText(text, { exact: true });
export const doneButton = (page: Page) => page.getByRole("button", { name: "Done", exact: true });
export const clearButton = (page: Page) => bar(page).getByRole("button", { name: "Clear", exact: true });
/** The line being drawn, while the mouse or a finger is down. */
export const drawnLine = (page: Page) => mapArea(page).locator(".lasso-line");
/** The loop kept on the map after it caught logs. */
export const keptLoop = (page: Page) => mapArea(page).locator(".lasso-loop");
export const inBetweenTag = (page: Page, logId: string) => logById(page, logId).getByText("in between", { exact: true });
export const barLine = (page: Page, text: string) => bar(page).getByText(text, { exact: true });
export const unTickRefused = "Only the first or last log can be unticked";
export const addRefused = "Only the log just before or after can be added";
export const timelineRegion = (page: Page) => page.getByRole("region", { name: "Logs by day" });
export const currentPin = (page: Page) => mapArea(page).locator('[aria-current="location"]');
export const tripHeading = (page: Page) => page.getByRole("heading", { name: "Beijing by the palace" });

/** Whether the pin is ringed in teal: it, or the marker around it, carries `lasso-caught`. */
const isRinged = (pin: Locator) => pin.evaluate((el) => el.classList.contains("lasso-caught") || el.closest(".lasso-caught") !== null);
/** The ring drawn around a pin, outside its day's color. */
const ringOf = (pin: Locator) => pin.evaluate((el) => `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineColor}`);
export async function expectRinged(page: Page, names: string[], notRinged: string[] = []): Promise<void> {
  for (const n of names) {
    await expect.poll(() => isRinged(placePin(page, n)), { message: `${n} is marked as ringed` }).toBe(true);
    await expect.poll(() => ringOf(placePin(page, n)), { message: `${n} is drawn ringed in teal` }).toBe("solid rgb(13, 148, 136)");
  }
  for (const n of notRinged) await expect.poll(() => isRinged(placePin(page, n)), { message: `${n} is not ringed` }).toBe(false);
}

/** Whether `el` is gone from sight: absent, hidden, or drawn fully transparent. */
async function isGone(el: Locator): Promise<boolean> {
  if ((await el.count()) === 0) return true;
  const first = el.first();
  if (!(await first.isVisible())) return true;
  return first.evaluate((e) => {
    let o = 1;
    for (let x: Element | null = e; x; x = x.parentElement) o *= Number(getComputedStyle(x).opacity);
    return o === 0;
  });
}
export async function expectGone(el: Locator, what: string): Promise<void> {
  await expect.poll(() => isGone(el), { message: `${what} is out of sight` }).toBe(true);
}

/** The stroke color of a drawn line or loop: its own, or that of the first shape inside it with one. */
export const strokeOf = (el: Locator) =>
  el.first().evaluate((e) => {
    for (const x of [e, ...e.querySelectorAll("path, polyline, polygon, line, circle")]) {
      const s = getComputedStyle(x).stroke;
      if (s !== "" && s !== "none") return s;
    }
    return "none";
  });
/** The fill of a drawn line or loop, and how opaque it is. */
export const fillOf = (el: Locator) => el.first().evaluate((e) => ({ color: getComputedStyle(e).fill, opacity: Number(getComputedStyle(e).fillOpacity) }));
/** The color a pin is ringed in: its day's (the day of the first log at it). */
export const ringColor = (pin: Locator) => pin.evaluate((e) => getComputedStyle(e).borderTopColor);

/** Whether the Draw button shows pressed. */
export const expectDrawing = async (page: Page, drawing: boolean) => {
  await expect(drawButton(page)).toHaveAttribute("aria-pressed", drawing ? "true" : "false");
};

/** Presses Draw and waits until drawing has started and the layout has settled. */
export async function startDrawing(page: Page): Promise<void> {
  await expect(drawButton(page)).toBeVisible();
  await drawButton(page).click();
  await expectDrawing(page, true);
  await expect(hint(page)).toBeVisible();
  await settledCentre(placePin(page, places.gate));
}

/** Taps a card while choosing: on a phone the card, on a desktop its title. */
export async function tapCard(page: Page, logId: string): Promise<void> {
  const card = logById(page, logId);
  await card.scrollIntoViewIfNeeded();
  if (onPhone()) await card.click();
  else await titleButton(card).click();
}

/**
 * Brings a day into view: on a phone its first card to the middle of the row, which makes it
 * current; on a desktop the list scrolled so that day's heading is the one at its top.
 */
export async function viewDay(page: Page, n: 1 | 2 | 3): Promise<void> {
  const first = [day1, day2, day3][n - 1]?.[0] ?? "";
  if (onPhone()) {
    await logById(page, first).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
    await page.waitForTimeout(400);
    // Scrolling the row centres the map on that card's place at the zoom it has (map.md, "Map and
    // timeline together"), which can take other places off a phone's map: the user zooms out to
    // have them all to draw around, as they were when the trip opened.
    await untilStill(page);
    await zoomOutUntil(page, () => everyPlaceOnMap(page));
  } else {
    await scrollListTo(page, first);
  }
  await expect(dayHeading(page, n)).toBeInViewport();
}

/** Every place's pin lies on the map, far enough inside its edges for a loop to go round it. */
async function everyPlaceOnMap(page: Page): Promise<boolean> {
  const map = await mapArea(page).boundingBox();
  if (!map) return false;
  const margin = 40;
  return (await pinCentres(page, Object.values(places))).every(({ at: p }) => p !== null && p.x > map.x + margin && p.x < map.x + map.width - margin && p.y > map.y + margin && p.y < map.y + map.height - margin);
}

/** On a desktop, scrolls the list so the card sits just under the top, below its day's heading. */
export async function scrollListTo(page: Page, logId: string): Promise<void> {
  await timelineRegion(page).evaluate((list, id) => {
    const card = list.querySelector(`[data-log-id="${id}"]`);
    if (!card) throw new Error(`no card ${id}`);
    let scroller: Element | null = card.parentElement;
    while (scroller && scroller !== document.body && !(scroller.scrollHeight > scroller.clientHeight && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    if (!scroller || scroller === document.body) throw new Error("the list does not scroll");
    scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 70;
  }, logId);
  await page.waitForTimeout(300);
}

// ---- Drawing

export interface Point {
  x: number;
  y: number;
}

const inPolygon = (p: Point, poly: Point[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Point, b = poly[j] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function hull(points: Point[]): Point[] {
  const ps = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point[] = [], upper: Point[] = [];
  for (const p of ps) {
    while (lower.length >= 2 && cross(lower[lower.length - 2] as Point, lower[lower.length - 1] as Point, p) <= 0) lower.pop();
    lower.push(p);
  }
  for (const p of [...ps].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2] as Point, upper[upper.length - 1] as Point, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
/** The points along the closed path, about every 8 pixels, as a hand would draw it. */
function densify(loop: Point[]): Point[] {
  const out: Point[] = [];
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length] as Point;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
    for (let s = 0; s < steps; s++) out.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps });
  });
  return out;
}

const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** The line through the pairs by least squares: `v ≈ a + b · u`. */
function fitLine(pairs: { u: number; v: number }[]): (u: number) => number {
  const n = pairs.length;
  const mu = pairs.reduce((t, p) => t + p.u, 0) / n;
  const mv = pairs.reduce((t, p) => t + p.v, 0) / n;
  const b = pairs.reduce((t, p) => t + (p.u - mu) * (p.v - mv), 0) / pairs.reduce((t, p) => t + (p.u - mu) ** 2, 0);
  return (u) => mv + b * (u - mu);
}

/**
 * Where each named place is on screen now: the centre of its pin, or, for a place shown inside a
 * group's marker (spec/features/map.md, "Groups on the map"), which has no pin of its own, its
 * point worked out from the pins in view, as the map is flat over a few streets.
 */
async function pinCentres(page: Page, names: string[]): Promise<{ name: string; at: Point | null }[]> {
  const seen = new Map<string, Point | null>();
  for (const p of allPlaces) {
    const pin = placePin(page, p.name);
    const box = (await pin.count()) > 0 ? await pin.boundingBox() : null;
    seen.set(p.name, box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null);
  }
  const shown = allPlaces.flatMap((p) => {
    const at = seen.get(p.name);
    return at ? [{ p, at }] : [];
  });
  const x = fitLine(shown.map(({ p, at }) => ({ u: p.lng, v: at.x })));
  const y = fitLine(shown.map(({ p, at }) => ({ u: mercatorY(p.lat), v: at.y })));
  return names.map((name) => {
    const at = seen.get(name);
    const p = allPlaces.find((q) => q.name === name);
    return { name, at: at ?? (p && shown.length >= 2 ? { x: x(p.lng), y: y(mercatorY(p.lat)) } : null) };
  });
}

/**
 * A loop around the named places' pins, as they are on screen now, that leaves every other place's
 * pin outside: the hull of the pins widened by a margin, kept inside the map. Throws, naming the
 * places, when the trip's fixture puts them too close on screen to draw between, which is a
 * problem with the test, not the app.
 */
export async function loopAround(page: Page, inside: string[]): Promise<Point[]> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  const ins = await pinCentres(page, inside);
  const outs = await pinCentres(page, Object.values(places).filter((n) => !inside.includes(n)));
  const edge = 6;
  const within = (p: Point) => p.x > map.x + edge && p.x < map.x + map.width - edge && p.y > map.y + edge && p.y < map.y + map.height - edge;
  for (const { name, at: p } of ins) if (!p || !within(p)) throw new Error(`fixture: ${name}'s pin is not on the map to draw around`);
  const clamp = (p: Point): Point => ({ x: Math.min(Math.max(p.x, map.x + edge), map.x + map.width - edge), y: Math.min(Math.max(p.y, map.y + edge), map.y + map.height - edge) });
  for (let margin = 40; margin >= 20; margin -= 4) {
    const ring = hull(ins.flatMap(({ at: p }) => Array.from({ length: 16 }, (_, k) => ({ x: (p as Point).x + margin * Math.cos((k * Math.PI) / 8), y: (p as Point).y + margin * Math.sin((k * Math.PI) / 8) })))).map(clamp);
    if (outs.every(({ at: p }) => !p || !inPolygon(p, ring))) return ring;
  }
  throw new Error(`fixture: cannot draw around ${inside.join(", ")} without taking in another place's pin`);
}

/** A small loop of `radius` around a point. */
export const circleAt = (c: Point, radius: number): Point[] => Array.from({ length: 12 }, (_, k) => ({ x: c.x + radius * Math.cos((k * Math.PI) / 6), y: c.y + radius * Math.sin((k * Math.PI) / 6) }));

async function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: Point[]): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 })) });
}

/**
 * Draws a line through the points, with the mouse on a desktop and one finger on a phone. Unless
 * `release` is false it is let go at the end; otherwise the returned function lets it go.
 */
export async function stroke(page: Page, path: Point[], { release = true }: { release?: boolean } = {}): Promise<() => Promise<void>> {
  const points = path.length > 2 ? [...densify(path), path[0] as Point] : path;
  const start = points[0];
  if (!start) throw new Error("no points to draw");
  if (onPhone()) {
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, "touchStart", [start]);
    for (const p of points.slice(1)) await touch(cdp, "touchMove", [p]);
    const up = async () => {
      await touch(cdp, "touchEnd", []);
      await cdp.detach();
    };
    if (release) await up();
    return up;
  }
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(p.x, p.y);
  const up = () => page.mouse.up();
  if (release) await up();
  return up;
}

/** Draws a loop around the named places (drawing must be on) and lets it go. */
export async function drawAround(page: Page, inside: string[]): Promise<void> {
  await stroke(page, await loopAround(page, inside));
}

/** A tap on the map at the point: a click on a desktop, a finger down and up on a phone. */
export async function tapAt(page: Page, p: Point): Promise<void> {
  if (onPhone()) {
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, "touchStart", [p]);
    await touch(cdp, "touchEnd", []);
    await cdp.detach();
  } else await page.mouse.click(p.x, p.y);
}

/** Starts choosing from the trip menu, with nothing ticked. */
export const startChoosing = (page: Page) => startMerging(page);

/** While choosing: brings the day into view, presses Draw and draws a loop around the places. */
export async function loopOnDay(page: Page, day: 1 | 2 | 3, inside: string[]): Promise<void> {
  await viewDay(page, day);
  await startDrawing(page);
  await drawAround(page, inside);
}

/**
 * A spot of the map well away from every pin, on the map itself (no button or text over it): the
 * one farthest from any pin among a grid over the map.
 */
export async function quietSpot(page: Page): Promise<Point> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  const pins = (await pinCentres(page, Object.values(places))).flatMap(({ at: p }) => (p ? [p] : []));
  let best: { p: Point; d: number } | null = null;
  for (let fy = 0.2; fy <= 0.75; fy += 0.05) {
    for (let fx = 0.12; fx <= 0.88; fx += 0.04) {
      const p = { x: map.x + map.width * fx, y: map.y + map.height * fy };
      const d = Math.min(...pins.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
      if (best && d <= best.d) continue;
      const onMap = await mapArea(page).evaluate((m, { x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && m.contains(hit) && hit.closest("button, a, [role=dialog]") === null && ![...hit.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
      }, p);
      if (onMap) best = { p, d };
    }
  }
  if (!best || best.d < 60) throw new Error("fixture: no quiet spot on the map away from the pins");
  return best.p;
}

/**
 * The first ticked card is the first in view: on a phone at the row's left, beside the day's
 * heading; on a desktop at the top of the list, under the day's heading.
 */
export async function expectFirstInView(page: Page, logId: string, day: number): Promise<void> {
  const card = logById(page, logId);
  await expect(card).toBeInViewport();
  await expect
    .poll(
      async () => {
        const [c, list, head] = [await card.boundingBox(), await timelineRegion(page).boundingBox(), await dayHeading(page, day).boundingBox()];
        if (!c || !list || !head) return false;
        if (onPhone()) return c.x >= list.x - 1 && c.x - list.x <= head.width + 40;
        return c.y >= list.y - 1 && c.y - list.y <= head.height + 60;
      },
      { message: `${logId}'s card is the first in view` },
    )
    .toBe(true);
}

/** Scrolls the timeline by hand a little: the row sideways on a phone, the list down on a desktop. */
export async function scrollTimelineBy(page: Page, px: number): Promise<void> {
  const box = await timelineRegion(page).boundingBox();
  if (!box) throw new Error("the timeline is not rendered");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  if (onPhone()) await timelineRegion(page).evaluate((el, d) => { el.scrollBy({ left: d }); }, px);
  else await page.mouse.wheel(0, px);
  await page.waitForTimeout(300);
}

/** Whether each log's card is ticked, by id. */
async function tickedLogs(page: Page, ids: string[] = allLogs): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const box = logById(page, id).getByRole("checkbox");
    if ((await box.count()) > 0 && (await box.isChecked())) out.push(id);
  }
  return out;
}
export async function expectTicked(page: Page, ids: string[]): Promise<void> {
  await expect.poll(() => tickedLogs(page), { message: "the ticked logs" }).toEqual(ids);
}
