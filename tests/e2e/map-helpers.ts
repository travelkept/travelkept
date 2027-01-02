// Shared steps for the map specs (spec/features/map.md): find pins, tell whether one is where a
// user can see it, how dimmed it looks, and move the map by hand. Everything is read from what is
// on screen, never from the map's internals.
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import jpeg from "jpeg-js";
import { titleButton } from "./card-helpers";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The map, by its name in either interface language. */
export const mapArea = (page: Page) => page.getByLabel(/^(Map|地圖)$/);

/**
 * Takes the device offline once the page has what it still had to fetch from the development
 * server. The map starts its background worker just after it appears, from a script fetched then;
 * cut off before that script has run, the worker fails to load and the map reports an error whose
 * notice can sit over what the test taps next, which tests the server rather than the app (offline
 * the built app has the worker from its offline copy, tests/e2e/built-app.spec.ts).
 */
export async function goOffline(page: Page, context: BrowserContext): Promise<void> {
  if ((await mapArea(page).count()) > 0) await expect.poll(() => mapWorkerRunning(page), { message: "the map's worker is running" }).toBe(true);
  await context.setOffline(true);
}

/** Whether the map's background worker has run its script, which ends by setting `self.worker`. */
async function mapWorkerRunning(page: Page): Promise<boolean> {
  for (const worker of page.workers()) {
    if (!/\/maplibre-gl-worker\.mjs$/.test(worker.url())) continue;
    if (await worker.evaluate(() => "worker" in self).catch(() => false)) return true;
  }
  return false;
}

/** A place's pin, looked for on the map: a desktop card's title button carries the same name. */
export const pin = (page: Page, name: string) => mapArea(page).getByRole("button", { name, exact: true });
export const isPhone = () => test.info().project.name === "phone";
/**
 * The card a selected pin shows (spec/features/map.md, "Map and timeline together"): the nearest
 * box on the map around the place's name, as the card shows it, that also holds a day line or a
 * visit ("Day 5 · Thu 22 Oct"). None while the card is closed.
 */
export const pinCard = (page: Page, place: string) =>
  mapArea(page).getByText(place, { exact: true }).locator("xpath=ancestor::*[.//text()[starts-with(normalize-space(.), 'Day ')]][1]");

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** What floats over the map or sits on it: the title card, the trip's buttons, the timeline and an open log. */
async function coverings(page: Page): Promise<Box[]> {
  const candidates = [page.locator("header"), page.locator(".trip-tools"), page.getByRole("region", { name: "Logs by day" }), page.getByRole("dialog")];
  const boxes: Box[] = [];
  for (const c of candidates) {
    for (const el of await c.all()) {
      const box = await el.boundingBox();
      if (box && (await el.isVisible())) boxes.push(box);
    }
  }
  return boxes;
}

/**
 * Whether the whole pin is where a user can see it: inside the map and the window, and clear of
 * everything that overlaps the map (spec/features/map.md, "Map and timeline together").
 */
export async function inView(page: Page, name: string): Promise<boolean> {
  const [p, map] = [await pin(page, name).boundingBox(), await mapArea(page).boundingBox()];
  const viewport = page.viewportSize();
  if (!p || !map || !viewport) return false;
  const left = Math.max(map.x, 0), top = Math.max(map.y, 0);
  const right = Math.min(map.x + map.width, viewport.width), bottom = Math.min(map.y + map.height, viewport.height);
  if (p.x < left || p.y < top || p.x + p.width > right || p.y + p.height > bottom) return false;
  return (await coverings(page)).every((c) => !overlaps(p, c));
}

export async function expectInView(page: Page, name: string): Promise<void> {
  await expect.poll(() => inView(page, name), { message: `${name}'s pin is in view`, timeout: 10_000 }).toBe(true);
}

export async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error("the pin is not rendered");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The centre of the map's visible area: the map less what overlaps it (the header, the cards, a
 * sheet), by the space the stylesheet tells the map to keep clear at each edge at this size and
 * state (`--fit-top`, `--fit-side`, `--fit-bottom` on the map, src/ui/app.css), the space fitting
 * places keeps clear too (spec/features/map.md, "Map and timeline together").
 */
async function visibleCentre(page: Page): Promise<{ x: number; y: number }> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  const inset = await mapArea(page).evaluate((el) => {
    const style = getComputedStyle(el);
    const px = (name: string) => {
      const value = style.getPropertyValue(name).trim();
      if (value === "" || /^-?[\d.]+(px)?$/.test(value)) return parseFloat(value) || 0;
      // A calculation, such as one adding the choosing bar's measured height, measured as a height.
      const probe = document.createElement("div");
      Object.assign(probe.style, { position: "absolute", visibility: "hidden", height: value });
      el.appendChild(probe);
      const height = probe.offsetHeight;
      probe.remove();
      return height;
    };
    return { top: px("--fit-top"), side: px("--fit-side"), bottom: px("--fit-bottom") };
  });
  return { x: map.x + inset.side + (map.width - 2 * inset.side) / 2, y: map.y + inset.top + (map.height - inset.top - inset.bottom) / 2 };
}

/** How far the pin's centre is from the centre of the map's visible area, once the map has stopped. */
export async function offCentre(page: Page, locator: Locator): Promise<number> {
  return distance(await settledCentre(locator), await visibleCentre(page));
}

/**
 * Waits until the place's pin has arrived at the centre of the map's visible area, as it does when
 * its log is made current (spec/features/map.md, "Map and timeline together"). A pan can start well
 * after what asks for it (on a phone it waits for the card row's scroll to end), and a busy machine
 * can hold still past any quiet time, so the arrival is waited for rather than a stillness.
 */
export async function expectCentred(page: Page, name: string): Promise<void> {
  await expect.poll(() => offCentre(page, pin(page, name)), { message: `${name}'s pin is at the centre`, timeout: 10_000 }).toBeLessThan(4);
}

/** Whether what is painted on top at `point` (a user's tap lands there) is `locator`'s element or inside it. */
export const topmostAt = (locator: Locator, point: { x: number; y: number }) =>
  locator.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point);

/**
 * Zooms the map out by hand with the mouse wheel, one notch at a time on a bare spot of the map,
 * each left to settle, until `enough` holds.
 */
export async function zoomOutUntil(page: Page, enough: () => Promise<boolean>): Promise<void> {
  const notch = await wheelNotch(page);
  for (let done = 0; !(await enough()); done++) {
    if (done >= 30) throw new Error("zooming out never got there");
    const at = await bareMapPoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, notch);
    await untilStill(page, 300);
  }
}

/**
 * Zooms the map out, once it is still, until the place's pin is in view: scrolling the phone's row
 * centres the map on the card's place at the zoom it has (spec/features/map.md, "Map and timeline
 * together"), which can leave another place off the map, as a user would then zoom out to find it.
 */
export async function zoomOutToSee(page: Page, name: string): Promise<void> {
  await untilStill(page);
  await zoomOutUntil(page, () => inView(page, name));
}

/** Screen distance between two places' pins: it grows as the map zooms in on them. */
export async function apart(page: Page, a: string, b: string): Promise<number> {
  return distance(await centre(pin(page, a)), await centre(pin(page, b)));
}

/**
 * The pin's centre once the map has stopped moving: once it has stayed within half a pixel for
 * `quietMs`, watched on every frame the page draws. Falls back to reading it from here when the
 * page swaps the pin's element while it is watched. The default is no shorter than the two reads a
 * quarter second apart it replaces, since a move can begin a moment after what starts it (on a
 * phone, a pan waits for the card row's scroll to end); only between a zoom's notches is it shorter.
 */
export async function settledCentre(locator: Locator, quietMs = 400): Promise<{ x: number; y: number }> {
  const watched = await locator.evaluate(async (el, quiet) => {
    const at = () => {
      const b = el.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
    let anchor = at();
    let since = await frame();
    for (const end = since + 10_000; el.isConnected; ) {
      const now = await frame();
      const here = at();
      if (Math.hypot(here.x - anchor.x, here.y - anchor.y) >= 0.5) [anchor, since] = [here, now];
      else if (now - since >= quiet) return here;
      if (now > end) return "moving";
    }
    return "swapped";
  }, quietMs);
  if (watched === "moving") throw new Error("the map is still moving");
  if (watched !== "swapped") return watched;
  let last = await centre(locator);
  for (let i = 0; i < 40; i++) {
    await locator.page().waitForTimeout(250);
    const now = await centre(locator);
    if (distance(now, last) < 0.5) return now;
    last = now;
  }
  throw new Error("the map is still moving");
}

/**
 * Waits until the map and every scrolled part of the page have held still for `quietMs`, watched on
 * every frame: no marker moves and nothing scrolls. In place of a fixed wait for a pan, a fly or a
 * smooth scroll to end, it waits as long as they take and then `quietMs` for anything late.
 */
export async function untilStill(page: Page, quietMs = 500): Promise<void> {
  const still = await page.evaluate(async (quiet) => {
    const looks = () => {
      const marks = [...document.querySelectorAll(".maplibregl-marker")].map((el) => {
        const b = el.getBoundingClientRect();
        return `${String(Math.round(b.x))},${String(Math.round(b.y))}`;
      });
      const scrolled = [...document.querySelectorAll("*")].filter((el) => el.scrollLeft !== 0 || el.scrollTop !== 0).map((el) => `${String(el.scrollLeft)},${String(el.scrollTop)}`);
      return `${marks.join(" ")}|${scrolled.join(" ")}|${String(window.scrollY)}`;
    };
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
    let last = looks();
    let since = await frame();
    for (const end = since + 10_000; ; ) {
      const now = await frame();
      const seen = looks();
      if (seen !== last) [last, since] = [seen, now];
      else if (now - since >= quiet) return true;
      if (now > end) return false;
    }
  }, quietMs);
  if (!still) throw new Error("the page is still moving");
}

/**
 * Starts recording where the pin is on every frame the page draws, from now. The returned
 * function stops recording and gives every distinct centre seen, in order, so a move is measured
 * from the page's own frames rather than from when a test happens to read.
 */
export async function recordPath(locator: Locator): Promise<() => Promise<{ x: number; y: number }[]>> {
  await locator.evaluate((el) => {
    const path: { x: number; y: number }[] = [];
    const record = { path, on: true };
    const frame = () => {
      const b = el.getBoundingClientRect();
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const last = path.at(-1);
      if (!last || last.x !== at.x || last.y !== at.y) path.push(at);
      if (record.on) requestAnimationFrame(frame);
    };
    frame();
    Object.assign(window, { pinPath: record });
  });
  return () =>
    locator.page().evaluate(() => {
      const record = (window as unknown as { pinPath: { path: { x: number; y: number }[]; on: boolean } }).pinPath;
      record.on = false;
      return record.path;
    });
}

/** How opaque the pin looks: its own opacity times every enclosing element's. */
export const opacity = (locator: Locator) =>
  locator.evaluate((el) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  });

/** A point of the map's own drawing a user can grab: no pin, button or card on top of it. */
export async function bareMapPoint(page: Page): Promise<{ x: number; y: number }> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  for (let fy = 0.3; fy <= 0.8; fy += 0.1) {
    for (let fx = 0.2; fx <= 0.8; fx += 0.1) {
      const point = { x: map.x + map.width * fx, y: map.y + map.height * fy };
      const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, point);
      if (bare) return point;
    }
  }
  throw new Error("no bare spot of the map to grab");
}

/** Drags the map by hand, as a user would with a mouse. */
export async function dragMap(page: Page, dx: number, dy: number): Promise<void> {
  const from = await bareMapPoint(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
  await page.mouse.up();
}

/**
 * Whether the map draws a line in `color` (as "rgb(r, g, b)") between two places: looked for on
 * screen, halfway between their pins, well away from either. The line is dotted, so a small patch
 * along it holds several dots.
 */
export async function lineDrawnBetween(page: Page, a: string, b: string, color: string): Promise<boolean> {
  const [want, p, q] = [color.match(/\d+/g)?.map(Number) ?? [], await centre(pin(page, a)), await centre(pin(page, b))];
  const at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const shot = await page.screenshot({ type: "jpeg", quality: 100, clip: { x: at.x - 12, y: at.y - 12, width: 24, height: 24 } });
  const { data } = jpeg.decode(shot, { useTArray: true });
  for (let i = 0; i < data.length; i += 4) {
    if (Math.hypot((data[i] ?? 0) - (want[0] ?? 0), (data[i + 1] ?? 0) - (want[1] ?? 0), (data[i + 2] ?? 0) - (want[2] ?? 0)) < 60) return true;
  }
  return false;
}

/** Taps a bare spot of the map, as a user would to dismiss something on it. */
export async function tapMap(page: Page): Promise<void> {
  const at = await bareMapPoint(page);
  await page.mouse.click(at.x, at.y);
}

/**
 * One wheel notch, as large at either size, for zooming until something holds: the phone's
 * emulated pixel ratio otherwise shrinks a notch to about a third, and a zoom takes three times as
 * many.
 */
export const wheelNotch = async (page: Page): Promise<number> => 300 * (await page.evaluate(() => window.devicePixelRatio));

/**
 * Zooms the map in by hand on a place with the mouse wheel, so the place stays near where it is
 * and the rest of the trip spreads away from it: `notches` times, or until `enough` holds. Each
 * notch is aimed just west of the pin, on the map itself, since a wheel over the pin's button does
 * not reach the map, and aimed again as the pin drifts.
 */
export async function zoomInAt(page: Page, name: string, until: number | (() => Promise<boolean>)): Promise<void> {
  const enough = typeof until === "number" ? (done: number) => Promise.resolve(done >= until) : () => until();
  // A given number of notches keeps the plain step, as the caller counted it.
  const step = typeof until === "number" ? -300 : -(await wheelNotch(page));
  for (let done = 0; !(await enough(done)); done++) {
    if (done >= 60) throw new Error(`zooming in on ${name} never got close enough`);
    const at = await centre(pin(page, name));
    await page.mouse.move(at.x - 30, at.y);
    await page.mouse.wheel(0, step);
    // A wheel zoom eases for a moment; aimed again only once it has stopped.
    await settledCentre(pin(page, name), 200);
  }
  await settledCentre(pin(page, name));
}

/**
 * Makes a log current the way each layout does (spec/features/timeline.md, "Following the map"):
 * on a phone by scrolling its card to the middle of the row, on a desktop by clicking its card's
 * title.
 */
export async function makeCurrent(page: Page, logId: string): Promise<void> {
  const card = page.locator(`[data-log-id="${logId}"]`);
  if (isPhone()) await card.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  else await titleButton(card).click();
}

/**
 * The map's attribution text, opened first where the map shows it folded (MapLibre folds it on
 * narrow maps). Throws when there is none to read.
 */
export async function attributionText(page: Page): Promise<string> {
  const text = mapArea(page).locator(".maplibregl-ctrl-attrib-inner");
  const toggle = mapArea(page).getByRole("button", { name: /attribution/i });
  if (!(await text.isVisible()) && (await toggle.isVisible())) await toggle.click();
  await expect(text).toBeVisible();
  return text.innerText();
}

export interface StoredTrip {
  trip: { id: string; name: string; homeZone: string };
  places: { id: string; lat: number; lng: number; name: string; source: string }[];
  logs: { id: string; time: { instant: string; zone: string; zoneSource: string }; createdAt: string; placeId?: string }[];
}

/**
 * Saves a trip in the browser's file storage, as the app would, then opens it. `home` is where the
 * app is served: "/" in development, "./" for the build.
 */
export async function openStoredTrip(page: Page, stored: StoredTrip, home = "/"): Promise<void> {
  await page.goto(home);
  const text = JSON.stringify({ schemaVersion: 1, ...stored, photos: [] });
  await page.evaluate(async ({ id, json }) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(id, { create: true });
    const stream = await (await dir.getFileHandle("trip.json", { create: true })).createWritable();
    await stream.write(json);
    await stream.close();
  }, { id: stored.trip.id, json: text });
  await page.goto(`${home}?trip=${stored.trip.id}`);
  await expect(page.getByRole("heading", { name: stored.trip.name })).toBeVisible();
}

const at = (hour: number) => `2026-10-22T${String(hour).padStart(2, "0")}:00:00Z`;
const storedLog = (id: string, hour: number, placeId?: string) => ({
  id,
  time: { instant: at(hour), zone: "+09:00", zoneSource: "metadata" },
  createdAt: at(hour),
  ...(placeId ? { placeId } : {}),
});

/** A day in Kyoto with a note between the second and third places: a log without a place. */
export const kyotoDay: StoredTrip = {
  trip: { id: "kyoto", name: "Kyoto day", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "garden", lat: 35.1, lng: 135.8, name: "Garden", source: "manual" },
    { id: "shrine", lat: 35.05, lng: 135.9, name: "Shrine", source: "manual" },
    { id: "river", lat: 34.95, lng: 135.75, name: "River", source: "manual" },
  ],
  logs: [
    storedLog("temple", 0, "temple"),
    storedLog("garden", 1, "garden"),
    storedLog("note", 2),
    storedLog("shrine", 3, "shrine"),
    storedLog("river", 4, "river"),
  ],
};

const visit = (id: string, instant: string, zone: string, placeId: string) => ({
  id,
  time: { instant, zone, zoneSource: "metadata" },
  createdAt: instant,
  placeId,
});

/**
 * One place visited twice with somewhere else between (spec/features/map.md, "Overview"): the pier
 * on Thu 22 Oct, the market on Fri 23 Oct, then the pier again after a flight east across the date
 * line, so its second visit is in Day 2 on the date before ("-1"), as the demo's Honolulu arrival
 * is. A last log at the station keeps the pier's second visit off the end of the phone's row.
 */
export const pierTwice: StoredTrip = {
  trip: { id: "pier", name: "Pier twice", homeZone: "Asia/Tokyo" },
  places: [
    { id: "pier", lat: 35.0, lng: 135.7, name: "Ferry Pier", source: "manual" },
    { id: "market", lat: 35.1, lng: 135.8, name: "Fish Market", source: "manual" },
    { id: "station", lat: 35.05, lng: 135.9, name: "Station", source: "manual" },
  ],
  logs: [
    visit("pier-1", "2026-10-22T01:00:00Z", "+09:00", "pier"), // Day 1, Thu 22 Oct 10:00
    visit("market", "2026-10-23T01:00:00Z", "+09:00", "market"), // Day 2, Fri 23 Oct 10:00
    visit("pier-2", "2026-10-23T05:00:00Z", "-10:00", "pier"), // Day 2, Thu 22 Oct 19:00, -1
    visit("station", "2026-10-23T07:00:00Z", "-10:00", "station"), // Day 2, Thu 22 Oct 21:00, -1
  ],
};

/** A night market visited every evening for six days, from a hotel each morning: a long list of visits. */
export const marketSixTimes: StoredTrip = {
  trip: { id: "market-week", name: "Market week", homeZone: "Asia/Tokyo" },
  places: [
    { id: "hotel", lat: 35.1, lng: 135.8, name: "Hotel", source: "manual" },
    { id: "night-market", lat: 35.0, lng: 135.7, name: "Night Market", source: "manual" },
  ],
  logs: [22, 23, 24, 25, 26, 27].flatMap((day, i) => [
    visit(`hotel-${String(i + 1)}`, `2026-10-${String(day)}T00:00:00Z`, "+09:00", "hotel"), // 09:00
    visit(`market-${String(i + 1)}`, `2026-10-${String(day)}T10:00:00Z`, "+09:00", "night-market"), // 19:00
  ]),
};

/**
 * The night market visited every evening for forty days, from a hotel each morning: a list of
 * visits longer than the card can show above the pin at any window size the tests use.
 */
export const marketFortyTimes: StoredTrip = {
  trip: { id: "market-month", name: "Market month", homeZone: "Asia/Tokyo" },
  places: marketSixTimes.places,
  logs: Array.from({ length: 40 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 9, 22 + i)).toISOString().slice(0, 10);
    return [
      visit(`hotel-${String(i + 1)}`, `${day}T00:00:00Z`, "+09:00", "hotel"), // 09:00
      visit(`market-${String(i + 1)}`, `${day}T10:00:00Z`, "+09:00", "night-market"), // 19:00
    ];
  }).flat(),
};
