import { expect, test, type Page } from "@playwright/test";
import { createTrip, fixturePaths, importFiles } from "./import-helpers";
import { apart, dragMap, expectInView, inView, isPhone, makeCurrent, mapArea, openStoredTrip, pin, settledCentre, type StoredTrip } from "./map-helpers";

// What the map shows once an import ends: spec/features/photo-import.md, "After import" ("The map
// shows the import"); spec/features/timeline.md, "Adding to a trip" and "Following the map" (the
// first log in the frame becomes current); spec/features/map.md, "Map and timeline together". The
// rules with many cases (which logs count, 100 km, the first day) are in
// src/domain/import-frame.test.ts.
//
// The fixtures' spots A and B are in Taipei, about 3.7 km apart, on 1 October 2026; kaohsiung-day-2.jpg
// is about 300 km south, the next day. Imported places have no name, so their pins and cards show
// their coordinates.
test.use({ timezoneId: "Asia/Taipei" });

const spotA = "25.033, 121.500";
const spotB = "25.067, 121.500";
const kaohsiung = "22.617, 120.300";

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const closeSummary = async (page: Page) => {
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(summary(page)).toHaveCount(0);
};
const cardOf = (page: Page, name: string) => page.locator("[data-log-id]").filter({ hasText: name });

const storedLog = (id: string, instant: string, placeId: string) => ({ id, time: { instant, zone: "+09:00", zoneSource: "metadata" }, createdAt: instant, placeId });

/**
 * Kyoto on 28 September and Tokyo on the 29th, so the Taipei photos of 1 October come after the
 * trip's first log: the log an import makes current is then not the one a trip opens on.
 */
const japanFirst: StoredTrip = {
  trip: { id: "japan-first", name: "Japan, then Taipei", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "tower", lat: 35.6586, lng: 139.7454, name: "Tokyo Tower", source: "manual" },
  ],
  logs: [storedLog("temple", "2026-09-28T00:00:00Z", "temple"), storedLog("tower", "2026-09-29T01:00:00Z", "tower")],
};

/**
 * The log is current the way each layout shows it (spec/features/timeline.md, "Following the
 * map"): its pin holds the halo and its card is in view; on a desktop the card is marked current,
 * on a phone it is the middle card of the row, as far as the row can scroll.
 */
async function expectCurrent(page: Page, name: string): Promise<void> {
  await expect(pin(page, name)).toHaveAttribute("aria-current", "location");
  const card = cardOf(page, name);
  await expect(card).toBeInViewport();
  if (!isPhone()) {
    await expect(card).toHaveAttribute("aria-current", "true");
    return;
  }
  const row = page.getByRole("region", { name: "Logs by day" });
  await expect.poll(async () => {
    const [c, r] = [await card.boundingBox(), await row.boundingBox()];
    if (!c || !r) return Infinity;
    const offCentre = Math.abs(c.x + c.width / 2 - (r.x + r.width / 2));
    // A card at either end of the row cannot reach the middle; it is current when it is as near as it gets.
    const end = await row.evaluate((el) => el.scrollLeft <= 1 || el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
    return end && c.x >= r.x && c.x + c.width <= r.x + r.width ? 0 : offCentre / c.width;
  }, { message: `${name}'s card is the middle one` }).toBeLessThan(0.5);
}

/** Whether the pin is inside the map and the window, whatever lies over it (the summary may). */
async function onMap(page: Page, name: string): Promise<boolean> {
  const [p, map] = [await pin(page, name).boundingBox(), await mapArea(page).boundingBox()];
  const viewport = page.viewportSize();
  if (!p || !map || !viewport) return false;
  return p.x >= Math.max(map.x, 0) && p.y >= Math.max(map.y, 0)
    && p.x + p.width <= Math.min(map.x + map.width, viewport.width) && p.y + p.height <= Math.min(map.y + map.height, viewport.height);
}

const moved = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

// ---- Framing what the import placed

// The bug this rule fixes: an empty trip's map, dragged before the first import, stayed on the
// world view, with every new pin in one spot.
test("frames the import's places when the summary opens, even after the empty map was moved by hand", async ({ page }) => {
  await createTrip(page);
  await dragMap(page, -120, 60);

  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg"]));

  await expect.poll(() => onMap(page, spotA), { message: "spot A's pin is on the map", timeout: 10_000 }).toBe(true);
  await expect.poll(() => onMap(page, spotB), { message: "spot B's pin is on the map", timeout: 10_000 }).toBe(true);
  const [a, b] = [await settledCentre(pin(page, spotA)), await settledCentre(pin(page, spotB))];
  // 3.7 km apart: on the world view the two pins would sit on top of each other.
  expect(await apart(page, spotA, spotB), "pixels between the two pins").toBeGreaterThan(100);
  await page.screenshot({ path: test.info().outputPath("import-framed-summary.png"), animations: "disabled" });

  // Closing the summary does not move the map again.
  await closeSummary(page);
  expect(moved(await settledCentre(pin(page, spotA)), a)).toBeLessThan(2);
  expect(moved(await settledCentre(pin(page, spotB)), b)).toBeLessThan(2);
  await expectInView(page, spotA);
  await expectInView(page, spotB);
  await expectCurrent(page, spotA);
  await page.screenshot({ path: test.info().outputPath("import-framed.png"), animations: "disabled" });
});

test("makes the frame's first log current when an import ends the empty state with a log that has no place first", async ({ page }) => {
  await createTrip(page);

  // 15:00 has no place and nothing before it to estimate from; spot B's visit follows at 16:00.
  await importFiles(page, fixturePaths(["no-gps-moved.jpg", "large.jpg", "rotated.jpg"]));
  await expect(pin(page, spotB)).toHaveAttribute("aria-current", "location");
  await closeSummary(page);

  await expectInView(page, spotB);
  await expectCurrent(page, spotB);
});

test("frames only the first day's places when the import spans more than 100 km, its first log current", async ({ page }) => {
  await createTrip(page);

  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg", "kaohsiung-day-2.jpg"]));
  await closeSummary(page);

  await expectInView(page, spotA);
  await expectInView(page, spotB);
  await settledCentre(pin(page, spotA));
  expect(await inView(page, kaohsiung), "Kaohsiung, the next day, is left out of the frame").toBe(false);
  await expectCurrent(page, spotA);
});

test("frames only what the import placed in a trip whose map was moved by hand, making its first log current", async ({ page }) => {
  await openStoredTrip(page, japanFirst);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await dragMap(page, -80, 40);
  await settledCentre(pin(page, "Temple"));

  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg"]));
  await expect(pin(page, spotA)).toHaveAttribute("aria-current", "location");
  await closeSummary(page);

  await expectInView(page, spotA);
  await expectInView(page, spotB);
  await settledCentre(pin(page, spotA));
  expect(await inView(page, "Temple"), "Kyoto is left out of the frame").toBe(false);
  expect(await inView(page, "Tokyo Tower"), "Tokyo is left out of the frame").toBe(false);
  await expectCurrent(page, spotA);
  await page.screenshot({ path: test.info().outputPath("import-framed-trip.png"), animations: "disabled" });
});

// "An import that placed nothing (every photo left to place, only duplicates, or nothing read)
// leaves the map and the current log as they were."
test("leaves the map and the current log as they were when every photo is left to place", async ({ page }) => {
  await openStoredTrip(page, japanFirst);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await dragMap(page, -80, 40);
  const before = await settledCentre(pin(page, "Temple"));

  await importFiles(page, fixturePaths(["no-gps-moved.jpg"]));

  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await closeSummary(page);
  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expectCurrent(page, "Tokyo Tower");
});

test("leaves the map and the current log as they were when every photo is already in the trip", async ({ page }) => {
  await openStoredTrip(page, japanFirst);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await closeSummary(page);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await dragMap(page, -80, 40);
  const before = await settledCentre(pin(page, "Temple"));

  await importFiles(page, fixturePaths(["duplicate-of-gps-and-zone.jpg"]));
  await expect(summary(page)).toContainText("already in this trip");

  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await closeSummary(page);
  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expectCurrent(page, "Tokyo Tower");
});

// ---- After the frame: "From there, scrolling or clicking moves the map as above."

test("pans to a log made current after the frame, at the zoom the frame chose", async ({ page }) => {
  await openStoredTrip(page, japanFirst);
  await dragMap(page, -80, 40);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg"]));
  await closeSummary(page);
  await expectInView(page, spotB);
  await settledCentre(pin(page, spotA));
  const framed = await apart(page, spotA, spotB);

  await makeCurrent(page, "temple");

  await expectInView(page, "Temple");
  // Read until the flight has landed: a long flight eases out and back in to the same zoom.
  await expect.poll(async () => (await apart(page, spotA, spotB)) / framed, { message: "the zoom is kept", timeout: 10_000 }).toBeCloseTo(1, 1);
});

test("keeps the framed current place in view when the window is resized", async ({ page }) => {
  await openStoredTrip(page, japanFirst);
  await dragMap(page, -80, 40);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg"]));
  await closeSummary(page);
  await expectInView(page, spotA);
  await settledCentre(pin(page, spotA));

  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  // Smaller, staying on the same side of the phone and desktop layouts.
  await page.setViewportSize(isPhone() ? { width: size.width, height: size.height - 200 } : { width: 1000, height: 640 });

  await expectInView(page, spotA);
  await expect(pin(page, spotA)).toHaveAttribute("aria-current", "location");
});

// "The plain drawing shown without WebGL always shows every place, so it has nothing to frame." The
// frame's first log still becomes current.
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

  test("keeps every place in view after an import and makes the frame's first log current", async ({ page }) => {
    await openStoredTrip(page, japanFirst);
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();

    await importFiles(page, fixturePaths(["gps-and-zone.jpg", "rotated.jpg"]));
    await closeSummary(page);

    for (const name of [spotA, spotB, "Temple", "Tokyo Tower"]) await expectInView(page, name);
    await expectCurrent(page, spotA);
  });
});
