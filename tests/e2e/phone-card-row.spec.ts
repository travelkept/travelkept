import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { longPress } from "./delete-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { expectInView, inView, mapArea, pin, recordPath, zoomInAt } from "./map-helpers";
import { checkbox, shot, startMerging } from "./merge-helpers";

// The phone's row of cards on a long trip (spec/features/timeline.md, "Layout", "On a phone";
// "Choosing logs"): choosing logs leaves the row where it is, nothing in it moving, and the row
// scrolls without making the map redraw itself at a new size at every card it passes. The row
// glides freely (spec/features/timeline.md, "Following the map"): it never snaps, and the map
// follows the current log only once the row stops.
test.use({ timezoneId: "Asia/Shanghai" });

const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });

/** Scrolls the row so the card is in its middle, and waits for it to settle. */
async function toMiddle(page: Page, id: string): Promise<void> {
  await logById(page, id).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  await page.waitForTimeout(600);
}

/** Where each card in view is across the screen, by log. */
const lefts = (page: Page) => row(page).evaluate((r) => Object.fromEntries([...r.querySelectorAll<HTMLElement>("[data-log-id]")]
  .map((el) => [el.dataset.logId ?? "", Math.round(el.getBoundingClientRect().left)] as const)
  .filter(([, left]) => left > -300 && left < window.innerWidth)));

async function expectStill(page: Page, was: Record<string, number>): Promise<void> {
  await page.waitForTimeout(500);
  const now = await lefts(page);
  for (const [id, left] of Object.entries(was)) expect(Math.abs((now[id] ?? Number.NaN) - left), `card ${id} moved`).toBeLessThanOrEqual(1);
}

test("starting to choose with a long press and ticking cards leave every card where it was", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l30");
  const was = await lefts(page);

  await longPress(page, logById(page, "l30"));
  await expect(checkbox(page, "l30")).toBeChecked();
  await expectStill(page, was);

  await logById(page, "l31").tap({ position: { x: 60, y: 100 } });
  await expect(checkbox(page, "l31")).toBeChecked();
  await expectStill(page, was);
  await shot(page, "choosing-long-trip.png");

  await logById(page, "l30").tap({ position: { x: 110, y: 120 } });
  await expect(checkbox(page, "l30")).not.toBeChecked();
  await expectStill(page, was);
});

test("starting to choose from the trip menu and ticking a card leave every card where it was", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l25");
  const was = await lefts(page);

  await startMerging(page);
  await expectStill(page, was);

  await logById(page, "l25").tap({ position: { x: 110, y: 120 } });
  await expect(checkbox(page, "l25")).toBeChecked();
  await expectStill(page, was);
});

test("scrolling the row across many cards follows them on the map without redrawing it at a new size", async ({ page }) => {
  await openLongTrip(page);
  const canvas = mapArea(page).locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1000);
  // Each time the map's canvas is given a size, even its own, it is cleared and drawn afresh.
  await canvas.evaluate((el) => {
    const counter = window as unknown as { canvasSized: number };
    counter.canvasSized = 0;
    new MutationObserver((changes) => { counter.canvasSized += changes.length; }).observe(el, { attributes: true, attributeFilter: ["width", "height"] });
  });

  // A slow sweep from the first card to the last, a frame at a time, as a finger moves it.
  await row(page).evaluate(async (r) => {
    const end = r.scrollWidth - r.clientWidth;
    for (let x = 0; x <= end; x += 40) {
      r.scrollLeft = x;
      await new Promise((done) => requestAnimationFrame(done));
    }
  });
  await page.waitForTimeout(500);

  // The map followed: the last log is current.
  await expect(logById(page, "l39")).toHaveClass(/\bcurrent\b/);
  expect(await page.evaluate(() => (window as unknown as { canvasSized: number }).canvasSized)).toBe(0);
});

// A small card at an end of the row must still reach its middle, or its neighbour stays nearer.
test("scrolling the row back to its start makes the first log current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  await expect(logById(page, "l20")).toHaveClass(/\bcurrent\b/);

  await row(page).hover();
  await page.mouse.wheel(-100_000, 0);

  await expect(logById(page, "l0")).toHaveClass(/\bcurrent\b/);
});

const scrollLeft = (page: Page) => row(page).evaluate((r) => r.scrollLeft);

/** The log whose card is nearest the middle of the row, and how far from it its own middle is. */
const nearestMiddle = (page: Page) => row(page).evaluate((r) => {
  const box = r.getBoundingClientRect();
  return [...r.querySelectorAll<HTMLElement>("[data-log-id]")]
    .map((el) => {
      const b = el.getBoundingClientRect();
      return { id: el.dataset.logId ?? "", off: Math.abs(b.left + b.width / 2 - (box.left + box.width / 2)) };
    })
    .reduce((a, b) => (b.off < a.off ? b : a));
});

/** How far apart two neighbouring cards of a day are, which depends on the card size. */
async function pitch(page: Page): Promise<number> {
  const [a, b] = [await logById(page, "l20").boundingBox(), await logById(page, "l21").boundingBox()];
  if (!a || !b) throw new Error("the cards are not rendered");
  return b.x - a.x;
}

/** After the user's scroll: the row is where it was left, with no card centred, a second later. */
async function expectLeftWhereItStopped(page: Page, at: number): Promise<void> {
  await page.waitForTimeout(1000);
  expect(Math.abs((await scrollLeft(page)) - at), "the row moved after the scroll ended").toBeLessThanOrEqual(1);
  const nearest = await nearestMiddle(page);
  expect(nearest.off, "a card was brought to the middle").toBeGreaterThan(20);
  await expect(logById(page, nearest.id)).toHaveClass(/\bcurrent\b/);
}

test("a wheel scroll that stops between cards is left there, the nearest card current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  const from = await scrollLeft(page);
  // One card on and half of the next.
  const by = Math.round((await pitch(page)) * 1.5);

  await row(page).hover();
  await page.mouse.wheel(by, 0);

  await expect.poll(() => scrollLeft(page)).toBeGreaterThanOrEqual(from + by - 1);
  await expectLeftWhereItStopped(page, from + by);
});

test("a finger's drag that ends between cards is left there, the nearest card current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  const from = await scrollLeft(page);
  const box = await row(page).boundingBox();
  if (!box) throw new Error("the row is not rendered");
  const y = box.y + box.height / 2;
  const touch = await page.context().newCDPSession(page);
  const finger = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });

  // One card on and half of the next, and the few pixels a touch takes to become a drag.
  const to = 360 - Math.round((await pitch(page)) * 1.5) - 15;
  await finger("touchStart", 360);
  for (let x = 350; x > to; x -= 10) {
    await finger("touchMove", x);
    await page.waitForTimeout(16);
  }
  // Held still before lifting, so the drag ends where it is rather than flinging on.
  for (let i = 0; i < 10; i++) {
    await finger("touchMove", to);
    await page.waitForTimeout(30);
  }
  const left = await scrollLeft(page);
  await finger("touchEnd");

  expect(left - from, "the row followed the finger").toBeGreaterThan(100);
  await expectLeftWhereItStopped(page, left);
});

test("the map stays still while the row is swept across many cards, then shows the current log", async ({ page }) => {
  await openLongTrip(page);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Close enough in that the far end of the trip is off the map, so following it means moving.
  await zoomInAt(page, "Stop 0", 5);
  expect(await inView(page, "Stop 30")).toBe(false);

  await row(page).hover();
  const stopRecording = await recordPath(pin(page, "Stop 0"));
  // A step every 50 ms, well inside the time the row must be still, and short of the row's end.
  // Driven from the page, so a slow test machine's round trips do not leave the row still between
  // steps; spaced, so a map that followed at every step would be seen moving.
  await row(page).evaluate((r) => new Promise<void>((done) => {
    let steps = 0;
    const step = () => {
      r.scrollLeft += 250;
      if (++steps < 20) setTimeout(step, 50);
      else done();
    };
    step();
  }));
  const seen = await stopRecording();

  expect(seen.length, "the map moved while the row was still scrolling").toBe(1);
  const { id } = await nearestMiddle(page);
  expect(Number(id.slice(1)), "the sweep passed many cards").toBeGreaterThan(20);
  await expect(logById(page, id)).toHaveClass(/\bcurrent\b/);
  await expectInView(page, `Stop ${id.slice(1)}`);
});

// The row scrolls apart from the page's own work. On a slow phone the page's work can hold up the
// scroll's event past the time the row must be still, with the row moved on meanwhile: it is still
// moving (the CI report, December 2026). The same sweep, on a page slowed eightfold.
test("the map stays still while the row is swept on a slow phone", async ({ page }) => {
  test.setTimeout(90_000);
  await openLongTrip(page);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await zoomInAt(page, "Stop 0", 5);
  expect(await inView(page, "Stop 30")).toBe(false);

  await row(page).hover();
  const stopRecording = await recordPath(pin(page, "Stop 0"));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 8 });
  await row(page).evaluate((r) => new Promise<void>((done) => {
    let steps = 0;
    const step = () => {
      r.scrollLeft += 250;
      if (++steps < 20) setTimeout(step, 50);
      else done();
    };
    step();
  }));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const seen = await stopRecording();

  expect(seen.length, "the map moved while the row was still scrolling").toBe(1);
  const { id } = await nearestMiddle(page);
  await expect(logById(page, id)).toHaveClass(/\bcurrent\b/);
  await expectInView(page, `Stop ${id.slice(1)}`);
});

// The row does not snap to a tapped card, so the card in its middle may be another.
test("a card tapped before a scroll's event has arrived stays current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");

  // In one step, so the tap is handled before the scroll is heard of.
  await row(page).evaluate((r) => {
    r.scrollLeft += 13;
    r.querySelector<HTMLElement>('[data-log-id="l21"]')?.click();
  });
  await page.waitForTimeout(500);

  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(logById(page, "l21")).toHaveClass(/\bcurrent\b/);
});
