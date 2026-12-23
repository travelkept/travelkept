// Touch gestures on a phone, sent as the browser's own touch input through the DevTools protocol,
// so the page meets them as it meets a finger: touch events, pointer events of type "touch", and
// the browser's own scrolling. Used for the phone's photo viewer and sheet
// (spec/features/timeline.md, "Layout", "On a phone").
import type { CDPSession, Page } from "@playwright/test";

export interface Point {
  x: number;
  y: number;
}

const sessions = new WeakMap<Page, Promise<CDPSession>>();

function session(page: Page): Promise<CDPSession> {
  let s = sessions.get(page);
  if (!s) {
    s = page.context().newCDPSession(page);
    sessions.set(page, s);
  }
  return s;
}

type TouchKind = "touchStart" | "touchMove" | "touchEnd";

async function touch(page: Page, type: TouchKind, points: Point[]): Promise<void> {
  const cdp = await session(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 })),
  });
}

const between = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One finger from `from` to `to` in `steps` moves, taking about `ms` in all: a long time is a slow
 * drag, a short one a flick. The finger is lifted at `to`.
 */
export async function swipe(page: Page, from: Point, to: Point, { steps = 10, ms = 0 }: { steps?: number; ms?: number } = {}): Promise<void> {
  await touch(page, "touchStart", [from]);
  for (let i = 1; i <= steps; i++) {
    if (ms > 0) await pause(ms / steps);
    await touch(page, "touchMove", [between(from, to, i / steps)]);
  }
  await touch(page, "touchEnd", []);
}

/**
 * Two fingers either side of `center` on a horizontal line, from `startGap` apart to `endGap`
 * apart: a wider end pinches out (zooms in).
 */
export async function pinch(page: Page, center: Point, startGap: number, endGap: number, steps = 10): Promise<void> {
  const fingers = (gap: number): Point[] => [
    { x: center.x - gap / 2, y: center.y },
    { x: center.x + gap / 2, y: center.y },
  ];
  await touch(page, "touchStart", fingers(startGap));
  for (let i = 1; i <= steps; i++) await touch(page, "touchMove", fingers(startGap + ((endGap - startGap) * i) / steps));
  await touch(page, "touchEnd", []);
}

/** Two quick taps at one point. */
export async function doubleTap(page: Page, point: Point): Promise<void> {
  await touch(page, "touchStart", [point]);
  await touch(page, "touchEnd", []);
  await pause(80);
  await touch(page, "touchStart", [point]);
  await touch(page, "touchEnd", []);
}

/** One tap at a point. */
export async function tap(page: Page, point: Point): Promise<void> {
  await touch(page, "touchStart", [point]);
  await touch(page, "touchEnd", []);
}

/**
 * Puts a finger down at `at` and, when `move` is not zero, slides it by `move` in ten steps, all
 * sent together on `cdp`, the caller's session, which also lifts the finger. Sent one by one, each
 * step waits a round trip to the browser; on a busy machine the slide then reaches the page after
 * the app's long-press hold (500 ms), and a press that moves counts as one held still.
 */
export async function touchDownAndMove(cdp: CDPSession, at: Point, move: Point = { x: 0, y: 0 }): Promise<void> {
  const finger = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  const steps = move.x !== 0 || move.y !== 0 ? 10 : 0;
  await Promise.all([
    cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: finger(at.x, at.y) }),
    ...Array.from({ length: steps }, (_, i) =>
      cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: finger(at.x + (move.x * (i + 1)) / steps, at.y + (move.y * (i + 1)) / steps) }),
    ),
  ]);
}
