import { expect, test, type Locator } from "@playwright/test";
import { logById, storeTrip } from "./card-helpers";
import { todoButton } from "./edit-helpers";
import { apart, centre, dragMap, mapArea, pinCard, settledCentre } from "./map-helpers";
import { bar, barCancel, chooseTwoOrMore, expectNotChoosing, mergeButton, reason, shot, tripMenu } from "./merge-helpers";
import {
  barLine, circleAt, currentPin, doneButton, drawAround, drawButton, drawHint, drawnLine, expectDrawing, fillOf, expectFirstInView, expectGone, expectRinged, expectTicked, hint,
  inBetweenTag, keptLoop, lassoTrip, loopAround, loopOnDay, onPhone, openLassoTrip, placePin, places, quietSpot, ringColor, site, siteBetween, siteRun, startChoosing,
  startDrawing, stroke, strokeOf, tapAt, tapCard, timelineRegion, tripHeading, viewDay,
} from "./lasso-helpers";
import { doubleTap } from "./touch-helpers";

// Drawing around places while choosing logs (spec/features/timeline.md, "Choosing logs",
// "Drawing around places": "Draw", "While drawing", "Letting go", "What the loop catches", "The
// logs between", "After a loop catches logs", "A loop that catches one log", "A loop that catches
// nothing"; "Following the map", the loop's bullet; spec/features/map.md, "Map and timeline
// together", its first paragraph and the pin card closing for drawing). The trip is
// lasso-helpers.ts's: three days in Beijing, Day 2 at the Forbidden City with a lunch away to the
// east and a tea break without a place between the site's logs, and a hotel with a log every day.
// What the screens offer is in lasso-helpers.ts. Ticking by hand after a loop, Clear, the bar's
// lines, the back button and groups are in both-lasso-run.spec.ts; what only a desktop or a phone
// does in desktop-lasso.spec.ts and phone-lasso.spec.ts; the rules in src/domain/lasso.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

/** Two screen points within a pixel and a half of each other. */
function expectNear(got: { x: number; y: number }, want: { x: number; y: number }, message: string): void {
  expect(Math.hypot(got.x - want.x, got.y - want.y), message).toBeLessThan(1.5);
}

/** "with a light fill of that color inside". */
async function expectLightFill(el: Locator, color: string): Promise<void> {
  const fill = await fillOf(el);
  expect(fill.color).toBe(color);
  expect(fill.opacity).toBeGreaterThan(0);
  expect(fill.opacity).toBeLessThan(0.5);
}

// ---- "Draw"

test("offers Draw on the map only while choosing logs, not pressed", async ({ page }) => {
  await openLassoTrip(page);
  await expect(drawButton(page)).toHaveCount(0);
  await startChoosing(page);
  await expect(drawButton(page)).toBeVisible();
  await expectDrawing(page, false);
  await barCancel(page).click();
  await expect(drawButton(page)).toHaveCount(0);
});

// "It is not offered on the plain drawing shown without WebGL."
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

  test("does not offer Draw on the plain drawing", async ({ page }) => {
    const trip = lassoTrip();
    await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await startChoosing(page);
    await expect(mergeButton(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Draw", exact: true })).toHaveCount(0);
  });
});

// "While drawing ... On a phone the trip's name with its back and menu buttons fades out ..., the
// row of cards folds away and the bar shows only 'Draw around the places to group' and Done ...
// On a desktop the title bar, the list and its bar stay; what floats over the map goes, except
// 'Draw', the map's attribution and any notice, and the same line and Done float at the top of
// the map."
test("pressing Draw shows it pressed and gives the map the room", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await startDrawing(page);
  await expect(doneButton(page)).toBeVisible();
  await expect(drawButton(page)).toBeVisible();
  if (onPhone()) {
    await expectGone(tripHeading(page), "the trip's name");
    await expectGone(tripMenu(page), "the trip menu");
    await expectGone(timelineRegion(page), "the row of cards");
    await expectGone(mergeButton(page), "the bar's Merge");
    await expectGone(page.getByRole("button", { name: "Cancel", exact: true }), "the bar's Cancel");
    await expectGone(todoButton(page), "To do");
    // The attribution comes down to just above the bar (map.md, "Map provider").
    const attribution = mapArea(page).locator(".maplibregl-ctrl-attrib");
    await expect
      .poll(async () => {
        const [credit, bar] = [await attribution.boundingBox(), await hint(page).locator("..").boundingBox()];
        if (!credit || !bar) return false;
        const gap = bar.y - (credit.y + credit.height);
        return gap >= 0 && gap <= 24;
      }, { message: "the attribution sits just above the bar" })
      .toBe(true);
  } else {
    // "what floats over the map goes, except 'Draw', the map's attribution and any notice", and
    // Done; the pins are the map's own.
    const floating = await mapArea(page).evaluate((map) => {
      const m = map.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>("button, a[href], input, select")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          return r.width > 0 && getComputedStyle(el).visibility !== "hidden" && x > m.left && x < m.right && y > m.top && y < m.bottom
            && !el.closest(".marker, .maplibregl-ctrl-attrib");
        })
        .map((el) => el.getAttribute("aria-label") ?? el.textContent);
    });
    expect(floating.sort()).toEqual(["Done", "Draw"]);
    await expect(tripHeading(page)).toBeVisible();
    await expect(tripMenu(page)).toBeVisible();
    await expect(timelineRegion(page)).toBeVisible();
    await expect(mergeButton(page)).toBeVisible();
    await expect(mapArea(page).locator(".maplibregl-ctrl-attrib")).toBeVisible();
    // The line and Done float at the top of the map.
    const [map, line, done] = [await mapArea(page).boundingBox(), await hint(page).boundingBox(), await doneButton(page).boundingBox()];
    if (!map || !line || !done) throw new Error("not rendered");
    for (const b of [line, done]) {
      expect(b.x, "over the map").toBeGreaterThanOrEqual(map.x);
      expect(b.x + b.width, "over the map").toBeLessThanOrEqual(map.x + map.width);
      expect(b.y + b.height / 2, "in the map's upper half").toBeLessThan(map.y + map.height / 2);
    }
  }
  await shot(page, "lasso-drawing.png");
});

// "pressing it again, Escape, back or Done stops drawing with what is ticked kept" and "All of it
// is back when drawing stops."
for (const way of ["Done", "Draw", "Escape", "back"] as const) {
  test(`${way} stops drawing, keeps what is ticked and brings everything back`, async ({ page }) => {
    await openLassoTrip(page);
    await startChoosing(page);
    await tapCard(page, "h1");
    await startDrawing(page);
    if (way === "Done") await doneButton(page).click();
    else if (way === "Draw") await drawButton(page).click();
    else if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();

    await expectDrawing(page, false);
    await expect(hint(page)).toHaveCount(0);
    await expect(doneButton(page)).toHaveCount(0);
    await expect(tripHeading(page)).toBeVisible();
    await expect(tripMenu(page)).toBeVisible();
    await expect(timelineRegion(page)).toBeVisible();
    await expect(mergeButton(page)).toBeVisible();
    await expect(logById(page, "h1").getByRole("checkbox")).toBeChecked();
    await expect(keptLoop(page)).toHaveCount(0);
    // Drawing's step of history went with it: one back ends choosing.
    if (way === "Done" || way === "Draw") {
      await page.goBack();
      await expectNotChoosing(page);
    }
  });
}

// "While choosing logs, the map shows a round 'Draw' button with a lasso icon, at its bottom
// right, on a phone just above the bar."
test("Draw sits at the map's bottom right, on a phone just above the bar", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  const expectPlaced = async (above: () => Locator) => {
    await expect
      .poll(async () => {
        const [map, draw] = [await mapArea(page).boundingBox(), await drawButton(page).boundingBox()];
        if (!map || !draw) return "not rendered";
        const right = map.x + map.width - (draw.x + draw.width);
        if (right < 0 || right > 24) return `${String(right)}px from the right`;
        // On a desktop the attribution lies under it.
        const floor = onPhone() ? (await above().boundingBox())?.y : map.y + map.height;
        const gap = (floor ?? 0) - (draw.y + draw.height);
        return gap >= 0 && gap <= (onPhone() ? 24 : 56) ? "in place" : `${String(gap)}px above`;
      })
      .toBe("in place");
  };
  await expectPlaced(() => bar(page));
  await startDrawing(page);
  await expectPlaced(() => hint(page).locator(".."));
});

// "While drawing, the map does not pan or zoom and its markers do not respond": to keys either.
test("while drawing the map's keys do nothing, and Enter on a pin opens no card", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  const gateAt = await settledCentre(placePin(page, places.gate));
  const spread = await apart(page, places.gate, places.north);
  const canvas = mapArea(page).locator(".maplibregl-canvas");
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("+");
  await page.waitForTimeout(800);
  expectNear(await centre(placePin(page, places.gate)), gateAt, "a key does not pan the map");
  expect(await apart(page, places.gate, places.north), "nor zoom it").toBeCloseTo(spread, 0);

  await placePin(page, places.snacks).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  await expect(pinCard(page, places.snacks)).toHaveCount(0);
  await expectDrawing(page, true);

  // Once drawing stops the keys work again.
  await doneButton(page).click();
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await centre(placePin(page, places.gate))).x).toBeLessThan(gateAt.x - 20);
});

// "Pressing it starts drawing and closes an open pin's card" (map.md: "anything else that opens
// over the trip (choosing logs, drawing around places, ...) closes it as it opens").
test("pressing Draw closes an open pin's card", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await placePin(page, places.snacks).click();
  await expect(pinCard(page, places.snacks)).toBeVisible();
  await drawButton(page).click();
  await expectDrawing(page, true);
  await expect(pinCard(page, places.snacks)).toHaveCount(0);
});

// "While drawing, the map does not pan or zoom and its markers do not respond."
test("while drawing the map does not pan or zoom and its pins do not respond", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  const currentBefore = await currentPin(page).getAttribute("aria-label");
  const gateAt = await settledCentre(placePin(page, places.gate));
  const spread = await apart(page, places.gate, places.north);
  const spot = await quietSpot(page);

  // A drag draws instead of panning.
  await stroke(page, [spot, { x: spot.x + 30, y: spot.y + 10 }, { x: spot.x + 60, y: spot.y + 20 }]);
  await page.waitForTimeout(500);
  expectNear(await centre(placePin(page, places.gate)), gateAt, "a drag does not pan the map");

  // A wheel and a double tap do not zoom.
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.wheel(0, -500);
  if (onPhone()) await doubleTap(page, spot);
  else await page.mouse.dblclick(spot.x, spot.y);
  await page.waitForTimeout(800);
  expect(await apart(page, places.gate, places.north), "neither a wheel nor a double tap zooms").toBeCloseTo(spread, 0);
  expectNear(await centre(placePin(page, places.gate)), gateAt, "nor does a wheel or a double tap pan it");

  // A tap on a pin selects nothing and ticks nothing.
  await tapAt(page, await centre(placePin(page, places.snacks)));
  await page.waitForTimeout(400);
  await expect(pinCard(page, places.snacks)).toHaveCount(0);
  expect(await currentPin(page).getAttribute("aria-label")).toBe(currentBefore);
  await expectDrawing(page, true);
  await expectTicked(page, []);
});

// "in the color of the day being viewed (below), with a light fill of that color inside"
test("the line is drawn in the color of the day being viewed, and so is the loop kept", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  const day2Color = await ringColor(placePin(page, places.gate));
  const day1Color = await ringColor(placePin(page, places.hotel));
  expect(day2Color).not.toBe(day1Color);

  const loop = await loopAround(page, site);
  const letGo = await stroke(page, loop, { release: false });
  await expect(drawnLine(page)).toHaveCount(1);
  await expect(drawnLine(page)).toBeVisible();
  expect(await strokeOf(drawnLine(page))).toBe(day2Color);
  await expectLightFill(drawnLine(page), day2Color);
  await shot(page, "lasso-line.png");
  await letGo();

  await expect(drawnLine(page)).toHaveCount(0);
  await expect(keptLoop(page)).toHaveCount(1);
  expect(await strokeOf(keptLoop(page))).toBe(day2Color);
  await expectLightFill(keptLoop(page), day2Color);
});

// ---- What a loop catches

// "What the loop catches", "The logs between", "After a loop catches logs"; "Following the map".
test("a loop around the site ticks its logs and those between, and stops drawing", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  // The site well up the map, so the gate stays in view, clear of the bar, however many lines the
  // bar has after the loop.
  await dragMap(page, 0, -100);
  const gateBefore = await settledCentre(placePin(page, places.gate));
  await startDrawing(page);
  await drawAround(page, site);

  // What was caught, and the logs between: the tea break, which has no place, and lunch, away east.
  await expectTicked(page, siteRun);
  for (const id of siteBetween) await expect(inBetweenTag(page, id)).toBeVisible();
  for (const id of ["gate", "hall", "garden", "north", "h2", "jingshan"]) await expect(inBetweenTag(page, id)).toHaveCount(0);
  await expect(barLine(page, "6 logs · +2 in between")).toBeVisible();

  // Drawing stopped by itself.
  await expectDrawing(page, false);
  await expect(hint(page)).toHaveCount(0);
  await expect(timelineRegion(page)).toBeVisible();

  // The first ticked card is the first in view, and its log is current; the map did not move for it.
  await expectFirstInView(page, "gate", 2);
  await expect(currentPin(page)).toHaveAttribute("aria-label", places.gate);
  expectNear(await settledCentre(placePin(page, places.gate)), gateBefore, "the map did not move: the place was in view");
  // On a phone it stays current though not in the middle of the row.
  await page.waitForTimeout(1500);
  await expect(currentPin(page)).toHaveAttribute("aria-label", places.gate);

  // The caught places are ringed in teal, and the loop stays drawn.
  await expectRinged(page, site, [places.snacks, places.hotel, places.jingshan, places.quanjude]);
  await expect(keptLoop(page)).toHaveCount(1);
  await expect(keptLoop(page)).toBeVisible();
  const loopBox = await keptLoop(page).boundingBox();
  if (!loopBox) throw new Error("the loop is not drawn");
  for (const name of site) {
    const c = await centre(placePin(page, name));
    expect(c.x > loopBox.x && c.x < loopBox.x + loopBox.width && c.y > loopBox.y && c.y < loopBox.y + loopBox.height, `the loop is around ${name}`).toBe(true);
  }
  await shot(page, "lasso-caught.png");

  // "so the map pans again": and the loop goes with it, drawn on the map.
  await dragMap(page, -60, 40);
  const gateAfter = await settledCentre(placePin(page, places.gate));
  expect(Math.hypot(gateAfter.x - gateBefore.x, gateAfter.y - gateBefore.y), "the map pans again").toBeGreaterThan(30);
  const movedBox = await keptLoop(page).boundingBox();
  if (!movedBox) throw new Error("the loop is gone");
  expect(movedBox.x - loopBox.x).toBeCloseTo(gateAfter.x - gateBefore.x, -1);
  expect(movedBox.y - loopBox.y).toBeCloseTo(gateAfter.y - gateBefore.y, -1);
});

// "Logs of other days at the same places, such as the hotel, are not caught."
test("a loop takes in the hotel's log of the day being viewed, not those of other days", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, [places.hotel, ...site]);
  await expectTicked(page, ["h2", ...siteRun]);
  await expect(barLine(page, "7 logs · +2 in between")).toBeVisible();
  await expect(inBetweenTag(page, "h2")).toHaveCount(0);
  await expectRinged(page, [places.hotel, ...site]);
  await expectFirstInView(page, "h2", 2);
});

// "The day being viewed is taken when the finger or the mouse goes down: on a phone the day of the
// card that was in the middle of the row when drawing started, and on a desktop the day of the
// heading at the top of the list."
test("a loop catches only the logs of the day being viewed", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  // Day 1 in view: of everything inside, only the hotel's evening of Day 1.
  await loopOnDay(page, 1, [places.hotel, ...site]);
  await expectTicked(page, ["h1"]);
  await expect(barLine(page, "1 log · Choose two or more")).toBeVisible();

  // The same loop with Day 2 in view.
  await loopOnDay(page, 2, [places.hotel, ...site]);
  await expectTicked(page, ["h2", ...siteRun]);
});

test("a loop that catches one log ticks only it, in place of what was ticked, and says to choose more", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h2");
  await tapCard(page, "tea");
  await loopOnDay(page, 2, [places.snacks]);
  await expectTicked(page, ["lunch"]);
  await expectDrawing(page, false);
  await expect(barLine(page, "1 log · Choose two or more")).toBeVisible();
  // "Merge's line for fewer than two logs is not shown while the loop's line says 'Choose two or more'."
  await expect(reason(page, chooseTwoOrMore)).toHaveCount(0);
  await expect(inBetweenTag(page, "lunch")).toHaveCount(0);
  await expectRinged(page, [places.snacks]);
});

test("a first loop replaces what was ticked by hand", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h1");
  await tapCard(page, "beihai");
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
});

test("a new loop replaces the ticks, the tags, the rings and the loop of the one before", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  const firstLoop = await keptLoop(page).boundingBox();

  await startDrawing(page);
  await drawAround(page, [places.snacks, places.quanjude]);
  await expectTicked(page, ["lunch", "garden", "north", "jingshan", "dinner"]);
  await expect(barLine(page, "5 logs · +3 in between")).toBeVisible();
  for (const id of ["garden", "north", "jingshan"]) await expect(inBetweenTag(page, id)).toBeVisible();
  for (const id of ["lunch", "dinner", "tea"]) await expect(inBetweenTag(page, id)).toHaveCount(0);
  await expectRinged(page, [places.snacks, places.quanjude], [places.gate, places.hall, places.garden, places.north]);
  await expect(keptLoop(page)).toHaveCount(1);
  expect(await keptLoop(page).boundingBox()).not.toEqual(firstLoop);
});

// "A loop that catches nothing disappears when let go, leaving what was ticked and an earlier loop
// as they were, and drawing goes on; the line ... reads 'No places of Day 5 inside' until the next loop."
test("a loop that catches nothing leaves the earlier loop, its rings and ticks, and drawing goes on", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  const earlier = await keptLoop(page).boundingBox();

  await startDrawing(page);
  // Beihai is a place of Day 3 only.
  await drawAround(page, [places.beihai]);
  await expect(hint(page, "No places of Day 2 inside")).toBeVisible();
  await expect(hint(page, drawHint)).toHaveCount(0);
  await expectDrawing(page, true);
  await expect(drawnLine(page)).toHaveCount(0);
  await expect(keptLoop(page)).toHaveCount(1);
  expect(await keptLoop(page).boundingBox()).toEqual(earlier);
  await expectRinged(page, site, [places.beihai]);
  await shot(page, "lasso-nothing.png");
  await doneButton(page).click();
  await expectTicked(page, siteRun);
});

test("a loop that catches nothing leaves what was ticked by hand", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h1");
  await loopOnDay(page, 2, [places.beihai]);
  await expect(hint(page, "No places of Day 2 inside")).toBeVisible();
  await expectDrawing(page, true);
  await expect(keptLoop(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expectTicked(page, ["h1"]);
});

// "A tap, or a line too short to enclose anything (a scribble smaller than about a finger's width
// across), is ignored and drawing goes on."
test("a tap and a tiny scribble are ignored and drawing goes on", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  // On the gate's pin itself: a loop of either would hold it.
  const gate = await centre(placePin(page, places.gate));
  await tapAt(page, gate);
  await page.waitForTimeout(400);
  await expectDrawing(page, true);
  await expect(hint(page, drawHint)).toBeVisible();
  await stroke(page, circleAt(gate, 5));
  await page.waitForTimeout(400);
  await expectDrawing(page, true);
  await expect(hint(page, drawHint)).toBeVisible();
  await expect(drawnLine(page)).toHaveCount(0);
  await expect(keptLoop(page)).toHaveCount(0);
  await doneButton(page).click();
  await expectTicked(page, []);
});
