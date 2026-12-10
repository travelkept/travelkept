// Shared steps for picking a place on the map (spec/features/map.md, "Adding a place on the map"
// and "Moving the preview"): open the map's menu with a right-click or a long press, pick a point
// from the panel, drag the preview with a mouse or a finger, and tell the fake reverse geocoder
// what is there and read what it was asked. Everything else is read from the screen or the saved
// trip.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - a right-click, or a long press on a touch screen, on the map (not on a marker) opens a small
//   menu at that spot whose one choice is a button "Add a place here";
// - the "Add a place" panel's field step has a button "Pick on the map". While picking, the panel
//   (still the dialog "Add a place") says "Tap the map where it is" and has one "Cancel" button,
//   which stops picking;
// - on the confirm step for a picked or moved point, "What is there" reads "Near <name>, <line>"
//   with a button "Use this name"; a failed lookup says so quietly (not as an alert) with a
//   "View details" button;
// - the preview marker ("Place being added") can be dragged on the drawn map.
//
// Long presses and finger drags are sent as touches through the Chrome DevTools Protocol
// (Input.dispatchTouchEvent), the way a touch screen sends them; the end-to-end tests run in
// Chromium only.
//
// In the development server's e2e mode (src/main.tsx), the composition root uses
// `fakeReverseGeocoder()` from src/providers instead of Photon's /reverse and puts it on
// `window.reverseGeocoder`, as it does the fake search on `window.placeSearch`.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { panel, type FakeResult } from "./add-place-helpers";
import { centre, isPhone, mapArea } from "./map-helpers";

export interface Point {
  x: number;
  y: number;
}

export interface WhatIsAtCall {
  point: { lat: number; lng: number };
  options: { language: string };
}

interface FakeReverseGeocoder {
  calls: WhatIsAtCall[];
  answer(result: FakeResult | undefined, afterMs?: number): void;
  fail(error: Error | undefined): void;
}

type FakeWindow = Window & { reverseGeocoder?: FakeReverseGeocoder };
/** Said when the page has no fake reverse geocoder, naming where it should come from. */
const missing = "No fake reverse geocoder on window.reverseGeocoder: src/main.tsx puts fakeReverseGeocoder() there in e2e mode";

/** Tells the fake what every later lookup finds (undefined: nothing near), answered `afterMs` later. */
export const answerWhatIsAt = (page: Page, result: FakeResult | undefined, afterMs = 0) =>
  page.evaluate(({ result, afterMs, missing }) => {
    const fake = (window as FakeWindow).reverseGeocoder;
    if (!fake) throw new Error(missing);
    fake.answer(result ?? undefined, afterMs);
  }, { result: result ?? null, afterMs, missing });

/** Makes every later lookup fail with an error saying `message`, as a service that is down would. */
export const failWhatIsAt = (page: Page, message: string) =>
  page.evaluate(({ message, missing }) => {
    const fake = (window as FakeWindow).reverseGeocoder;
    if (!fake) throw new Error(missing);
    fake.fail(new Error(message));
  }, { message, missing });

/** Every lookup the fake was asked for, in order. */
export const whatIsAtCalls = (page: Page): Promise<WhatIsAtCall[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).reverseGeocoder;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as WhatIsAtCall[];
  }, missing);

/** Photon's 嵐山烏冬, the udon shop in Arashiyama, as the reverse geocoder finds it. */
// Its line as Photon's /reverse gives it, the country included, as a search suggestion's line is.
export const arashiyamaUdon: FakeResult = { id: "osm:N14380671211", name: "嵐山烏冬", line: "宇多野嵐山山田線, 京都市, 日本", lat: 35.0174157, lng: 135.6765782 };

export const mapMenuItem = (page: Page) => page.getByRole("button", { name: "Add a place here", exact: true });
export const pickButton = (page: Page) => panel(page).getByRole("button", { name: "Pick on the map" });
export const nameInput = (page: Page) => panel(page).getByLabel("Name", { exact: true });
export const useThisName = (page: Page) => panel(page).getByRole("button", { name: "Use this name" });
/** A pair of coordinates as the app shows them, in the panel or as an unnamed place's pin. */
export const coordinates = /-?\d{1,2}\.\d+, -?\d{1,3}\.\d+/;
/** The pin of a place with no name, which shows its coordinates. */
export const unnamedPin = (page: Page) => mapArea(page).getByRole("button", { name: /^-?\d{1,2}\.\d+, -?\d{1,3}\.\d+$/ });

/** Whether the focus is on the map or something in it. */
export const focusOnMap = (page: Page) => mapArea(page).evaluate((el) => el.contains(document.activeElement));

export async function rightClickAt(page: Page, at: Point): Promise<void> {
  await page.mouse.click(at.x, at.y, { button: "right" });
}

/** Holds a finger at `at` for `holdMs`, moving it by `move` on the way, then lifts it. */
export async function longPressAt(page: Page, at: Point, { holdMs = 800, move = { x: 0, y: 0 } } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const touch = (p: Point) => [{ x: p.x, y: p.y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(at) });
  const steps = 10;
  if (move.x !== 0 || move.y !== 0) {
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch({ x: at.x + (move.x * i) / steps, y: at.y + (move.y * i) / steps }) });
      await page.waitForTimeout(16);
    }
  }
  await page.waitForTimeout(holdMs);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** Puts two fingers down, at `at` and beside it, holds them, and lifts them: the start of a pinch. */
export async function twoFingerPressAt(page: Page, at: Point, holdMs = 800): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
  await page.waitForTimeout(100);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y, id: 1 }, { x: at.x + 60, y: at.y, id: 2 }] });
  await page.waitForTimeout(holdMs);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** The gesture that opens the map's menu: a right-click, or a long press as on a touch screen. */
export type Gesture = "right-click" | "long press";
export const gestures: Gesture[] = ["right-click", "long press"];

export async function openMapMenuAt(page: Page, at: Point, gesture: Gesture): Promise<void> {
  if (gesture === "right-click") await rightClickAt(page, at);
  else await longPressAt(page, at);
}

/** Taps the map at `at`, with a finger on a phone and the mouse on a desktop. */
export async function tapAt(page: Page, at: Point): Promise<void> {
  if (isPhone()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/** Drags `what` by (dx, dy) from its centre: with a finger on a phone, with the mouse on a desktop. */
export async function dragBy(page: Page, what: Locator, dx: number, dy: number): Promise<void> {
  const from = await centre(what);
  const steps = 12;
  if (isPhone()) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (p: Point) => [{ x: p.x, y: p.y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(from) });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch({ x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps }) });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    return;
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps });
  await page.mouse.up();
}

/**
 * Where `p` sits relative to two pins, as a fraction of the line between them: unchanged when the
 * map pans or zooms (it never rotates), so a point read before and after can be compared.
 */
export async function relativeTo(page: Page, p: Point, a: Locator, b: Locator): Promise<Point> {
  const [ca, cb] = [await centre(a), await centre(b)];
  const [ux, uy] = [cb.x - ca.x, cb.y - ca.y];
  const len2 = ux * ux + uy * uy;
  const [vx, vy] = [p.x - ca.x, p.y - ca.y];
  // Along the line, and across it, as complex division (v / u).
  return { x: (vx * ux + vy * uy) / len2, y: (vy * ux - vx * uy) / len2 };
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
}

/** Puts the panel in picking mode from its field step. */
export async function startPicking(page: Page): Promise<void> {
  await pickButton(page).click();
  await expect(panel(page)).toContainText("Tap the map where it is");
}
