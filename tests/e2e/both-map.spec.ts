import { expect, test } from "@playwright/test";
import {
  apart, attributionText, centre, dragMap, expectInView, inView, isPhone, kyotoDay, makeCurrent, mapArea, opacity, openStoredTrip, pin, settledCentre, zoomMapIn,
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

// spec/features/map.md, "Overview".
test("gives every place a round pin with its cover, ringed in its day's color, the current one haloed", async ({ page }) => {
  await page.goto("/?demo");
  for (const name of demoPlaces) await expect(pin(page, name)).toBeVisible();

  await expect(pin(page, "Nara Park")).toHaveCSS("background-image", /url\(/);
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-image", "none");
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(pin(page, "Nara Park")).toHaveCSS("border-top-color", "rgb(37, 99, 235)"); // Day 1
  await expect(pin(page, "Waimea Bay")).toHaveCSS("border-top-color", "rgb(202, 138, 4)"); // Day 6

  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Nara Park")).toHaveCSS("box-shadow", /rgba\(37, 99, 235, 0\.35\)/);
  await expect(page.locator('[aria-current="location"]')).toHaveCount(1);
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

// "Selecting a marker highlights that place, dims the rest, and scrolls the timeline to the first
// log at it. The map itself stays where it is."
test("selecting a pin highlights it, dims the others and scrolls the timeline, leaving the map where it is", async ({ page }) => {
  await page.goto("/?demo");
  await expectInView(page, "Waimea Bay");
  const before = await settledCentre(pin(page, "Waimea Bay"));
  const spread = await apart(page, "Waimea Bay", "Nara Park");

  await pin(page, "Waimea Bay").click();

  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
  await expect.poll(() => opacity(pin(page, "Waimea Bay"))).toBeCloseTo(1, 2);
  for (const name of demoPlaces.filter((n) => n !== "Waimea Bay")) {
    await expect.poll(() => opacity(pin(page, name)), { message: `${name} is dimmed` }).toBeLessThan(1);
  }
  // Long enough for a flight to have shown, and for the timeline's scroll to have ended.
  await page.waitForTimeout(1500);
  const after = await settledCentre(pin(page, "Waimea Bay"));
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  expect((await apart(page, "Waimea Bay", "Nara Park")) / spread).toBeCloseTo(1, 2);
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("map-select.png"), animations: "disabled" });
});

// timeline.md, "Following the map": the current log moves the map to its place and dims the rest.
test("making another log current moves the map to its place and dims the others", async ({ page }) => {
  await page.goto("/?demo");
  await makeCurrent(page, "uji");

  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Uji");
  // About 23 km apart: one spot when the whole trip fits, far apart at street level.
  await expect.poll(() => apart(page, "Uji", "Nara Park")).toBeGreaterThan(200);
  await expect.poll(() => opacity(pin(page, "Nara Park"))).toBeLessThan(1);
  await expect.poll(() => opacity(pin(page, "Uji"))).toBeCloseTo(1, 2);
  await settledCentre(pin(page, "Uji"));
  await page.screenshot({ path: test.info().outputPath("map-focus.png"), animations: "disabled" });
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

// "... flies the map to its place and zooms in to street level, or keeps a closer zoom the user chose."
test("keeps a closer zoom the user chose when the current log changes", async ({ page }) => {
  await page.goto("/?demo");
  await makeCurrent(page, "kasuga");
  await expect(pin(page, "Kasuga-taisha")).toHaveAttribute("aria-current", "location");
  await settledCentre(pin(page, "Kasuga-taisha"));
  const street = await apart(page, "Kasuga-taisha", "Nara Park");

  await zoomMapIn(page, 6);
  await settledCentre(pin(page, "Kasuga-taisha"));
  const closer = await apart(page, "Kasuga-taisha", "Nara Park");
  expect(closer).toBeGreaterThan(street * 2);

  await makeCurrent(page, "nara");
  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Nara Park");
  await settledCentre(pin(page, "Nara Park"));
  expect(await apart(page, "Kasuga-taisha", "Nara Park")).toBeGreaterThan(closer * 0.9);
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
