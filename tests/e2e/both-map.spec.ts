import { expect, test, type Page } from "@playwright/test";
import {
  apart, attributionText, centre, dragMap, expectCentred, expectInView, inView, isPhone, kyotoDay, lineDrawnBetween, makeCurrent, mapArea, offCentre, opacity, openStoredTrip, pin, recordPath, settledCentre, tapMap, untilStill, zoomInAt,
} from "./map-helpers";
import { demoPlaces } from "./map-shared";
const japan = demoPlaces.slice(0, 5);
const hawaii = demoPlaces.slice(5);

test("draws the trip on a map, credited, with nothing fetched from elsewhere", async ({ page }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => { if (new URL(r.url()).hostname !== "localhost" && !r.url().startsWith("data:")) elsewhere.push(r.url()); });
  await page.goto("/?demo");

  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  // spec/features/map.md, "Map provider": the attribution is readable at every size.
  expect((await attributionText(page)).trim()).not.toBe("");
  expect(elsewhere).toEqual([]);
});

// spec/features/map.md, "Lines between places": each day's lines in its color. Also shows the
// on-screen check the built app's fallback tests use finds a line where there is one, and none
// where there is none.
test("draws the line between places in the day's color", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await expect.poll(() => lineDrawnBetween(page, "Temple", "Garden", "rgb(37, 99, 235)")).toBe(true);
  // Temple and Shrine are not consecutive, so nothing joins them.
  expect(await lineDrawnBetween(page, "Temple", "Shrine", "rgb(37, 99, 235)")).toBe(false);
});

// "Opening a trip fits every place in view, clear of what overlaps the map."
test("opens with every place in view, clear of the title, the buttons and the timeline", async ({ page }) => {
  await page.goto("/?demo");
  for (const name of demoPlaces) await expectInView(page, name);
  await page.screenshot({ path: test.info().outputPath("map-trip.png"), animations: "disabled" });
});

// "A trip that crosses the date line ... fits as one piece."
test("fits a trip across the date line as one piece, Hawaii east of Japan", async ({ page }) => {
  await page.goto("/?demo");
  for (const name of demoPlaces) await expectInView(page, name);
  const xs = async (names: string[]) => Promise.all(names.map(async (n) => (await centre(pin(page, n))).x));
  const [japanXs, hawaiiXs] = [await xs(japan), await xs(hawaii)];
  // Taken the long way round, Hawaii would sit at the far left and Japan at the far right.
  expect(Math.max(...japanXs)).toBeLessThan(Math.min(...hawaiiXs));
  expect((await centre(pin(page, "Waikiki Beach"))).y).toBeGreaterThan((await centre(pin(page, "Haneda Airport"))).y);
});

// "Selecting a marker highlights that place, scrolls the timeline to the first log at it ... The map
// itself stays where it is."
test("selecting a pin highlights it and scrolls the timeline, leaving the map and the other pins as they are", async ({ page }) => {
  await page.goto("/?demo");
  await expectInView(page, "Waimea Bay");
  const before = await settledCentre(pin(page, "Waimea Bay"));
  const spread = await apart(page, "Waimea Bay", "Nara Park");

  await pin(page, "Waimea Bay").click();

  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
  for (const name of demoPlaces) expect(await opacity(pin(page, name)), name).toBeCloseTo(1, 2);
  // Long enough for a flight to have shown, and for the timeline's scroll to have ended.
  await page.waitForTimeout(1500);
  const after = await settledCentre(pin(page, "Waimea Bay"));
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  expect((await apart(page, "Waimea Bay", "Nara Park")) / spread).toBeCloseTo(1, 2);
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("map-select.png"), animations: "disabled" });
});

// "A log without a place leaves the map where it is."
test("a log without a place leaves the map where it was", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await makeCurrent(page, "garden");
  await expect(pin(page, "Garden")).toHaveAttribute("aria-current", "location");
  // Measured once the pan to the garden has arrived, never before it has started.
  await expectCentred(page, "Garden");
  const before = await settledCentre(pin(page, "Garden"));

  await makeCurrent(page, "note");
  await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
  await page.waitForTimeout(1500);

  const after = await settledCentre(pin(page, "Garden"));
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
});

// "Panning or zooming by hand is kept until the current log changes."
test("keeps the map where it was dragged until the current log changes", async ({ page }) => {
  await page.goto("/?demo");
  const waimea = pin(page, "Waimea Bay");
  const start = await settledCentre(waimea);

  await dragMap(page, -120, 40);
  const dragged = await settledCentre(waimea);
  expect(start.x - dragged.x).toBeGreaterThan(60);

  // Something that redraws the screen but leaves the current log alone: a scroll of the
  // desktop list, or a nudge of the phone row too small to reach another card.
  await page.getByRole("region", { name: "Logs by day" }).evaluate((el, phone) => { el.scrollBy(phone ? { left: 4 } : { top: 200 }); }, isPhone());
  await page.waitForTimeout(1500);
  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  const kept = await settledCentre(waimea);
  expect(Math.abs(kept.x - dragged.x)).toBeLessThan(2);
  expect(Math.abs(kept.y - dragged.y)).toBeLessThan(2);

  await makeCurrent(page, "uji");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Uji");
});

/** Zoomed in far enough on Nara that Uji, 23 km north, is out of view and well away. */
const uji23kmAway = (page: Page) => async () => !(await inView(page, "Uji")) && (await apart(page, "Nara Park", "Uji")) > 600;

// "Pans the map to put its place at the centre of the map's visible area, clear of what overlaps
// the map ..., at the zoom the map already has ... This holds for a place already in view too" (the
// user's decision, January 2027, replacing leaving a place well in view where it was).
test("pans a place already in view to the centre of the map's visible area, at the zoom it has", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  // The River, at the south-west corner of the trip, is in view when it opens, off the centre.
  await expectInView(page, "River");
  expect(await offCentre(page, pin(page, "River")), "how far the River starts from the centre").toBeGreaterThan(30);
  const zoom = await apart(page, "Temple", "Shrine");

  await makeCurrent(page, "river");
  await expect(pin(page, "River")).toHaveAttribute("aria-current", "location");
  await untilStill(page);

  expect(await offCentre(page, pin(page, "River")), "how far the River ends from the centre").toBeLessThan(4);
  expect((await apart(page, "Temple", "Shrine")) / zoom, "the zoom is kept").toBeCloseTo(1, 2);
  await expectInView(page, "River");
});

test("pans to a place out of view at the zoom the map has", async ({ page }) => {
  // Zooming in notch by notch takes a while.
  test.slow();
  await page.goto("/?demo");
  await zoomInAt(page, "Nara Park", uji23kmAway(page));
  const zoom = await apart(page, "Nara Park", "Uji");

  await makeCurrent(page, "uji");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Uji");
  await settledCentre(pin(page, "Uji"));

  // The distance between two places on screen grows and shrinks with the zoom, and a pan keeps it.
  expect((await apart(page, "Nara Park", "Uji")) / zoom).toBeCloseTo(1, 2);
  // timeline.md, "Following the map": other markers stay as they are.
  for (const name of demoPlaces) expect(await opacity(pin(page, name)), name).toBeCloseTo(1, 2);
  await page.screenshot({ path: test.info().outputPath("map-focus.png"), animations: "disabled" });
});

// "A place far off screen is reached with a flight that eases out and back in to the same zoom."
test("reaches a place far off screen and arrives at the zoom it left", async ({ page }) => {
  // Zooming in notch by notch takes a while.
  test.slow();
  await page.goto("/?demo");
  await zoomInAt(page, "Nara Park", uji23kmAway(page));
  // The zoom read from places near the view at each end: across, a degree of longitude spans the
  // same pixels anywhere at one zoom.
  const pixelsPerDegree = async (a: string, b: string, degrees: number) => Math.abs((await centre(pin(page, b))).x - (await centre(pin(page, a))).x) / degrees;
  // The wheel zoom eases on after the last notch; read the zoom once it has stopped.
  await settledCentre(pin(page, "Nara Park"));
  const left = await pixelsPerDegree("Nara Park", "Uji", 135.843 - 135.807);

  await makeCurrent(page, "waimea");
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Waimea Bay");
  await settledCentre(pin(page, "Waimea Bay"));

  // The flight's last frames may still be easing the zoom once the place has stopped moving.
  await expect.poll(async () => (await pixelsPerDegree("Waimea Bay", "Waikiki Beach", 158.066 - 157.827)) / left).toBeCloseTo(1, 1);
});

// "It stays even when the device asks to reduce motion, since it only pans ... the marker pulses
// once, except when the device asks to reduce motion."
test("still animates the pan when the device reduces motion, without the pulse", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Zooming in notch by notch takes a while.
  test.slow();
  await page.goto("/?demo");
  await zoomInAt(page, "Nara Park", uji23kmAway(page));

  // Every frame the page draws, from before the log is made current: a move made at once goes
  // from start to end in one frame, an animated pan passes through places in between. Read from
  // the page's own frames, so a slow machine reading late cannot miss the pan.
  const path = await recordPath(pin(page, "Uji"));
  await makeCurrent(page, "uji");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  // On a phone the pan waits for the card row's scroll to end; recorded until it has arrived.
  await expectInView(page, "Uji");
  await settledCentre(pin(page, "Uji"));
  const seen = await path();
  const [start, end] = [seen[0] ?? { x: 0, y: 0 }, seen.at(-1) ?? { x: 0, y: 0 }];
  const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) > 2;
  expect(Math.hypot(end.x - start.x, end.y - start.y), "how far the map pans to Uji").toBeGreaterThan(20);
  expect(seen.filter((p) => far(p, start) && far(p, end)).length, "frames between where Uji was and where it ends").toBeGreaterThanOrEqual(3);
  await expectInView(page, "Uji");
  expect(await pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

// The same for a place already in view: the pan to the centre stays, animated, and no pulse.
test("pans a place in view to the centre when the device reduces motion, animated and without the pulse", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openStoredTrip(page, kyotoDay);
  await expectInView(page, "River");
  expect(await offCentre(page, pin(page, "River")), "how far the River starts from the centre").toBeGreaterThan(30);

  const path = await recordPath(pin(page, "River"));
  await makeCurrent(page, "river");
  await expect(pin(page, "River")).toHaveAttribute("aria-current", "location");
  // On a phone the pan waits for the card row's scroll to end: recorded until it has arrived.
  await expectCentred(page, "River");
  await untilStill(page);
  const seen = await path();

  expect(await offCentre(page, pin(page, "River")), "how far the River ends from the centre").toBeLessThan(4);
  const [start, end] = [seen[0] ?? { x: 0, y: 0 }, seen.at(-1) ?? { x: 0, y: 0 }];
  const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) > 2;
  expect(seen.filter((p) => far(p, start) && far(p, end)).length, "frames between where the River was and where it ends").toBeGreaterThanOrEqual(3);
  expect(await pin(page, "River").evaluate((el) => getComputedStyle(el).animationName), "no pulse").toBe("none");
});

// "Selecting a marker ... shows a small card above the marker: the day and date of that log and
// the place's name. The card closes when the marker is selected again, another is selected, or the
// map is tapped."
test.describe("the card a selected pin shows", () => {
  const card = (page: Page, when: string) => mapArea(page).getByText(when, { exact: true });

  test("names the day, the date and the place, and closes when the pin is selected again", async ({ page }) => {
    await page.goto("/?demo");
    await pin(page, "Waimea Bay").click();
    await expect(card(page, "Day 6 · Sat 24 Oct")).toBeVisible();
    await expect(mapArea(page).getByText("Waimea Bay", { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("map-pin-card.png"), animations: "disabled" });

    await pin(page, "Waimea Bay").click();
    await expect(card(page, "Day 6 · Sat 24 Oct")).toHaveCount(0);
  });

  test("closes when the map is tapped", async ({ page }) => {
    await page.goto("/?demo");
    await pin(page, "Waimea Bay").click();
    await expect(card(page, "Day 6 · Sat 24 Oct")).toBeVisible();

    await tapMap(page);
    await expect(card(page, "Day 6 · Sat 24 Oct")).toHaveCount(0);
  });
});

// spec/features/map.md, "Map provider": a browser that cannot draw the map shows the plain drawing
// and says so. A missing capability is a limit, not an error (implementation-guidelines.md, "Errors").
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      // No WebGL of any version, as on a browser or device without it.
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("shows every pin on a plain drawing and says the map can't be drawn", async ({ page }) => {
    await page.goto("/?demo");

    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    for (const name of demoPlaces) await expect(pin(page, name)).toBeVisible();
    await expect(page.locator("canvas.maplibregl-canvas")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await inView(page, "Waimea Bay")).toBe(true);
    await page.screenshot({ path: test.info().outputPath("map-no-webgl.png"), animations: "disabled" });
  });

  test("still selects a place from its pin", async ({ page }) => {
    await page.goto("/?demo");
    await pin(page, "Waimea Bay").click();
    await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
    await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
  });
});
