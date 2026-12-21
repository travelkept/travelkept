import { expect, test, type Page } from "@playwright/test";
import {
  apart, attributionText, centre, dragMap, expectInView, inView, isPhone, kyotoDay, lineDrawnBetween, makeCurrent, mapArea, opacity, openStoredTrip, pin, recordPath, settledCentre, tapMap, zoomInAt,
} from "./map-helpers";

// The real map under a trip (spec/features/map.md), drawn here from the plain base map that the
// development server's e2e mode selects, so nothing reaches the network. The demo trip
// (tests/demo-trip.ts) runs from Nara to Honolulu across the date line.

const demoPlaces = ["Nara Park", "Kasuga-taisha", "Uji", "Tsukiji Outer Market", "Haneda Airport", "Honolulu Airport", "Waikiki Beach", "Waimea Bay"];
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

// spec/features/map.md, "Overview"; "The current log's marker stands out: a thicker ring and a
// stronger halo in its day's color."
test("gives every place a round pin with its cover, ringed in its day's color, the current one standing out", async ({ page }) => {
  await page.goto("/?demo");
  for (const name of demoPlaces) await expect(pin(page, name)).toBeVisible();

  await expect(pin(page, "Nara Park")).toHaveCSS("background-image", /url\(/);
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-image", "none");
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(pin(page, "Nara Park")).toHaveCSS("border-top-color", "rgb(37, 99, 235)"); // Day 1
  await expect(pin(page, "Waimea Bay")).toHaveCSS("border-top-color", "rgb(202, 138, 4)"); // Day 6

  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expect(page.locator('[aria-current="location"]')).toHaveCount(1);
  // Kasuga-taisha is on the same day, so the same color, and not current.
  await expect(pin(page, "Nara Park")).toHaveCSS("box-shadow", /rgba\(37, 99, 235, 0\.5\)/);
  await expect(pin(page, "Kasuga-taisha")).not.toHaveCSS("box-shadow", /37, 99, 235/);
  const ring = async (name: string) => parseFloat(await pin(page, name).evaluate((el) => getComputedStyle(el).borderTopWidth));
  expect(await ring("Nara Park")).toBeGreaterThan(await ring("Kasuga-taisha"));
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

// "Pans the map to its place at the zoom the map already has ... A place already well in view is
// left where it is."
test("leaves the map where it is when the current log's place is already in view", async ({ page }) => {
  await page.goto("/?demo");
  // Made current once first, with the log already current, so only the change of current log is
  // watched.
  await makeCurrent(page, "nara");
  await expectInView(page, "Uji");
  const before = await settledCentre(pin(page, "Uji"));

  await makeCurrent(page, "uji");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await page.waitForTimeout(1500);

  const after = await settledCentre(pin(page, "Uji"));
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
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

// "On arriving, the place's marker pulses once."
test("pulses the marker once the map arrives at the current place", async ({ page }) => {
  await page.goto("/?demo");
  await makeCurrent(page, "uji");
  await expect.poll(() => pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationName)).toBe("pin-pulse");
  expect(await pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationIterationCount)).toBe("1");
  expect(await pin(page, "Kasuga-taisha").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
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
  await settledCentre(pin(page, "Uji"));
  const seen = await path();
  const [start, end] = [seen[0] ?? { x: 0, y: 0 }, seen.at(-1) ?? { x: 0, y: 0 }];
  const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) > 2;
  expect(Math.hypot(end.x - start.x, end.y - start.y), "how far the map pans to Uji").toBeGreaterThan(20);
  expect(seen.filter((p) => far(p, start) && far(p, end)).length, "frames between where Uji was and where it ends").toBeGreaterThanOrEqual(3);
  await expectInView(page, "Uji");
  expect(await pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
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

  test("moves to another pin when it is selected", async ({ page }) => {
    await page.goto("/?demo");
    await pin(page, "Waimea Bay").click();
    await expect(card(page, "Day 6 · Sat 24 Oct")).toBeVisible();

    await pin(page, "Uji").click();
    await expect(card(page, "Day 2 · Wed 21 Oct")).toBeVisible();
    await expect(mapArea(page).getByText("Uji", { exact: true })).toBeVisible();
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
