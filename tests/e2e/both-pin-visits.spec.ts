import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, titleButton } from "./card-helpers";
import { apart, isPhone, makeCurrent, mapArea, marketSixTimes, marketFortyTimes, openStoredTrip, pierTwice, pin, settledCentre, tapMap } from "./map-helpers";

// A place visited more than once (spec/features/map.md, "Overview"; "Map and timeline together";
// spec/features/timeline.md, "Following the map"). The pier of pierTwice is visited on Day 1 and
// again on Day 2, the second time on the date before ("-1"); the market and the station once.

const pier = "Ferry Pier";
const pierPin = (page: Page) => pin(page, "Ferry Pier, 2 visits");
/** The visits listed on a pin's card, one button each, in time order. */
const visits = (page: Page, place: string) => mapArea(page).getByRole("list", { name: place, exact: true }).getByRole("button");
const firstPierVisit = "Day 1 · Thu 22 Oct · 10:00";
// The date shifted and marked as the timeline marks it ("Thu 22 Oct · -1"), then the time.
const secondPierVisit = /^Day 2 · Thu 22 Oct\s*·\s*-1\s*·\s*19:00$/;
const markedCurrent = /^(true|step|location|page|date|time)$/;

/**
 * The part of a pin's card that scrolls its list of visits: the list itself or the nearest box
 * around it that scrolls. Found from what the browser lays out, so either way of building it works.
 */
const visitsScroller = (page: Page, place: string) =>
  mapArea(page).getByRole("list", { name: place, exact: true }).evaluateHandle((list) => {
    for (let el: Element | null = list; el; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
    }
    return list;
  });

/** Whether the card's list of visits is longer than the card shows, so it has somewhere to scroll. */
const visitsOverflow = async (page: Page, place: string) =>
  (await visitsScroller(page, place)).evaluate((el) => el.scrollHeight > el.clientHeight + 1);

const visitsScrollTop = async (page: Page, place: string) =>
  (await visitsScroller(page, place)).evaluate((el) => el.scrollTop);

/** Drags a finger upward by `dy` from `from`, as a user scrolls a list on a touch screen. */
async function touchDrag(page: Page, from: { x: number; y: number }, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const point = (y: number) => [{ x: from.x, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from.y) });
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(from.y - (dy * i) / steps) });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** The log whose card is nearest the middle of the phone's row: the current one there. */
const middleOfRow = (page: Page) =>
  page.getByRole("region", { name: "Logs by day" }).evaluate((row) => {
    const box = row.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    let nearest = "";
    let best = Infinity;
    for (const card of row.querySelectorAll("[data-log-id]")) {
      const b = card.getBoundingClientRect();
      const d = Math.abs(b.left + b.width / 2 - middle);
      if (d < best) [best, nearest] = [d, card.getAttribute("data-log-id") ?? ""];
    }
    return nearest;
  });

/** The log is current: on a desktop its card is marked so; on a phone its card is the row's middle one. */
async function expectCurrent(page: Page, logId: string): Promise<void> {
  if (isPhone()) await expect.poll(() => middleOfRow(page), { message: `${logId} is current`, timeout: 10_000 }).toBe(logId);
  else await expect(logById(page, logId)).toHaveAttribute("aria-current", "true");
}

test.describe("the count on a pin", () => {
  test("shows the number of visits on a place visited twice, and says it in the pin's name", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await expect(pierPin(page)).toBeVisible();
    await expect(pierPin(page).getByText("2", { exact: true })).toBeVisible();
    await expect(pin(page, pier)).toHaveCount(0);
  });

  test("shows no count on a place visited once and keeps its plain name", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    for (const name of ["Fish Market", "Station"]) {
      await expect(pin(page, name)).toBeVisible();
      await expect(pin(page, name)).toHaveText("");
      expect(await pin(page, name).evaluate((el) => el.children.length), name).toBe(0);
    }
  });
});

test.describe("the card of a place visited more than once", () => {
  test("lists every visit with its day, date and time, the current one marked", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();

    await expect(mapArea(page).getByText(pier, { exact: true })).toBeVisible();
    await expect(visits(page, pier)).toHaveCount(2);
    await expect(visits(page, pier).nth(0)).toHaveText(firstPierVisit);
    await expect(visits(page, pier).nth(1)).toHaveText(secondPierVisit);
    // The trip opens on its first log, the pier's first visit.
    await expect(visits(page, pier).nth(0)).toHaveAttribute("aria-current", markedCurrent);
    await expect(visits(page, pier).nth(1)).not.toHaveAttribute("aria-current", markedCurrent);
    await page.screenshot({ path: test.info().outputPath("pin-visits.png"), animations: "disabled" });
  });

  // "the card stays open so the user can move between visits"; the map stays where it is. The
  // chosen visit's card starts out of view, so the timeline has to scroll to show it.
  test("choosing a visit makes it current and scrolls the timeline to it, the map and the card staying", async ({ page }) => {
    const market = "Night Market";
    await openStoredTrip(page, marketSixTimes);
    await makeCurrent(page, "market-1");
    await expectCurrent(page, "market-1");
    await pin(page, "Night Market, 6 visits").click();
    await expect(visits(page, market)).toHaveCount(6);
    await expect(logById(page, "market-5")).not.toBeInViewport();
    const before = await settledCentre(pin(page, "Night Market, 6 visits"));

    await visits(page, market).nth(4).click();

    await expectCurrent(page, "market-5");
    await expect(logById(page, "market-5")).toBeInViewport();
    await expect(visits(page, market).nth(4)).toHaveAttribute("aria-current", markedCurrent);
    await expect(visits(page, market).nth(0)).not.toHaveAttribute("aria-current", markedCurrent);
    await expect(pin(page, "Night Market, 6 visits")).toHaveAttribute("aria-current", "location");
    // Long enough for a move of the map to have shown, and the timeline's scroll to have ended.
    await page.waitForTimeout(1500);
    const after = await settledCentre(pin(page, "Night Market, 6 visits"));
    expect(Math.abs(after.x - before.x)).toBeLessThan(3);
    expect(Math.abs(after.y - before.y)).toBeLessThan(3);
    await expect(visits(page, market)).toHaveCount(6);
    await expectCurrent(page, "market-5");
  });

  // "also when a log is open in the phone's sheet".
  test("choosing a visit moves the open sheet to it", async ({ page }) => {
    test.skip(!isPhone(), "Only a phone opens a log in a sheet");
    await openStoredTrip(page, pierTwice);
    await logById(page, "pier-1").click();
    const sheet = page.getByRole("dialog", { name: pier });
    await expect(sheet).toContainText("10:00");

    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);
    await visits(page, pier).nth(1).click();

    await expect(sheet).toContainText("19:00");
    await expect(sheet).toContainText("-1 day");
    await expect(visits(page, pier)).toHaveCount(2);
    await expect(visits(page, pier).nth(1)).toHaveAttribute("aria-current", markedCurrent);
  });

  test("closes when the map is tapped after a visit was chosen", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);
    await visits(page, pier).nth(1).click();
    await expect(visits(page, pier).nth(1)).toHaveAttribute("aria-current", markedCurrent);

    await tapMap(page);
    await expect(visits(page, pier)).toHaveCount(0);
  });

  // "The card closes when ... another is selected": the other pin's own card shows instead.
  test("closes when another pin is selected, and that pin's card shows", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);

    await pin(page, "Station").click();

    await expect(visits(page, pier)).toHaveCount(0);
    await expect(mapArea(page).getByText(pier, { exact: true })).toHaveCount(0);
    await expect(mapArea(page).getByText("Station", { exact: true })).toBeVisible();
    await expect(mapArea(page).getByText(/^Day 2 · Thu 22 Oct/)).toBeVisible();
    await expect(pin(page, "Station")).toHaveAttribute("aria-current", "location");
  });

  test("closes when another pin is selected, and that pin's own list of visits shows", async ({ page }) => {
    await openStoredTrip(page, marketSixTimes);
    await pin(page, "Night Market, 6 visits").click();
    await expect(visits(page, "Night Market")).toHaveCount(6);

    await pin(page, "Hotel, 6 visits").click();

    await expect(visits(page, "Night Market")).toHaveCount(0);
    await expect(visits(page, "Hotel")).toHaveCount(6);
    await expect(visits(page, "Hotel").first()).toHaveText("Day 1 · Thu 22 Oct · 09:00");
  });

  // "Selecting the marker while one of its visits is already current keeps that visit current
  // rather than going back to the first."
  test("closes when the pin is selected again, keeping the chosen visit current", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);
    await visits(page, pier).nth(1).click();
    await expectCurrent(page, "pier-2");

    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expectCurrent(page, "pier-2");

    // Opened once more, it still marks the chosen visit.
    await pierPin(page).click();
    await expect(visits(page, pier).nth(1)).toHaveAttribute("aria-current", markedCurrent);
    await expectCurrent(page, "pier-2");
  });

  test("is reached from the pin with the keyboard, and a visit chosen with Enter keeps focus in the card", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).focus();
    await page.keyboard.press("Enter");
    await expect(visits(page, pier)).toHaveCount(2);

    await page.keyboard.press("Tab");
    await expect(visits(page, pier).nth(0)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(visits(page, pier).nth(1)).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(visits(page, pier).nth(1)).toHaveAttribute("aria-current", markedCurrent);
    await expectCurrent(page, "pier-2");
    const list = mapArea(page).getByRole("list", { name: pier, exact: true });
    expect(await list.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });
});

// "(or to the current log, when that is one of its visits)": on a desktop, scrolling the list does
// not change the current log, so selecting the pin brings the list back to it.
test("selecting the pin scrolls a desktop list back to the visit that is current, not the first", async ({ page }) => {
  test.skip(isPhone(), "On a phone the current log is the one scrolled to");
  await page.setViewportSize({ width: 1280, height: 600 });
  await openStoredTrip(page, marketSixTimes);
  await titleButton(logById(page, "market-2"), "Night Market").click();
  await expect(logById(page, "market-2")).toHaveAttribute("aria-current", "true");

  const list = page.getByRole("region", { name: "Logs by day" });
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight), "the list can scroll").toBe(true);
  await list.evaluate((el) => { el.scrollTo({ top: el.scrollHeight }); });
  await expect(logById(page, "market-2")).not.toBeInViewport();

  await pin(page, "Night Market, 6 visits").click();

  await expect(logById(page, "market-2")).toBeInViewport();
  await expect(logById(page, "market-2")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "market-1")).not.toHaveAttribute("aria-current", "true");
});

// "A long list scrolls inside the card": the last visit stays reachable, also in the strip of map
// above an open phone sheet. Forty visits are more than the card shows at either size.
test.describe("a long list of visits", () => {
  const market = "Night Market";
  const marketPin = (page: Page) => pin(page, "Night Market, 40 visits");

  async function chooseLastVisit(page: Page): Promise<void> {
    await expect(visits(page, market)).toHaveCount(40);
    expect(await visitsOverflow(page, market), "the list is longer than the card").toBe(true);
    const last = visits(page, market).last();
    await expect(last).toHaveText("Day 40 · Mon 30 Nov · 19:00");
    await last.scrollIntoViewIfNeeded();
    const [box, map] = [await last.boundingBox(), await mapArea(page).boundingBox()];
    expect(box && map && box.y >= map.y - 1 && box.y + box.height <= map.y + map.height + 1, "the last visit is on the map").toBe(true);
    await last.click();
    await expect(last).toHaveAttribute("aria-current", markedCurrent);
  }

  test("scrolls inside the card so the last visit can be chosen", async ({ page }) => {
    await openStoredTrip(page, marketFortyTimes);
    await makeCurrent(page, "market-1");
    await marketPin(page).click();

    await chooseLastVisit(page);
    await expectCurrent(page, "market-40");
  });

  test("scrolls inside the card in the strip of map above an open sheet", async ({ page }) => {
    test.skip(!isPhone(), "Only a phone opens a log in a sheet");
    await openStoredTrip(page, marketFortyTimes);
    await logById(page, "market-1").click();
    const sheet = page.getByRole("dialog", { name: market });
    await expect(sheet).toContainText("Thu 22 Oct");
    await marketPin(page).click();

    await chooseLastVisit(page);
    await expect(sheet).toContainText("Mon 30 Nov");
  });
});

// "A long list scrolls inside the card", and "the map itself stays where it is": a wheel or a
// finger on the list scrolls the list, not the map.
test.describe("scrolling the list of visits", () => {
  const market = "Night Market";
  const marketPin = (page: Page) => pin(page, "Night Market, 40 visits");

  /** Opens the market's card with its list longer than the card, the map settled. */
  async function openLongCard(page: Page): Promise<void> {
    await openStoredTrip(page, marketFortyTimes);
    await marketPin(page).click();
    await expect(visits(page, market)).toHaveCount(40);
    expect(await visitsOverflow(page, market), "the list is longer than the card").toBe(true);
    expect(await visitsScrollTop(page, market)).toBe(0);
  }

  /** A point on the list, on its first visit, clear of the pin. */
  async function onList(page: Page): Promise<{ x: number; y: number }> {
    const box = await visits(page, market).first().boundingBox();
    if (!box) throw new Error("the list is not rendered");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  test("a mouse wheel over the list scrolls it and leaves the map where it is", async ({ page }) => {
    test.skip(isPhone(), "A phone has no mouse wheel");
    await openLongCard(page);
    const before = await settledCentre(marketPin(page));
    const spread = await apart(page, "Night Market, 40 visits", "Hotel, 40 visits");

    const at = await onList(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 120);

    await expect.poll(() => visitsScrollTop(page, market), { message: "the list scrolled" }).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    const after = await settledCentre(marketPin(page));
    expect(Math.abs(after.x - before.x), "the map did not pan").toBeLessThan(3);
    expect(Math.abs(after.y - before.y), "the map did not pan").toBeLessThan(3);
    expect(Math.abs((await apart(page, "Night Market, 40 visits", "Hotel, 40 visits")) - spread), "the map did not zoom").toBeLessThan(3);
    await expect(visits(page, market)).toHaveCount(40);
  });

  test("a finger dragged on the list scrolls it and leaves the map where it is", async ({ page }) => {
    test.skip(!isPhone(), "A desktop is not dragged with a finger");
    await openLongCard(page);
    const before = await settledCentre(marketPin(page));
    const spread = await apart(page, "Night Market, 40 visits", "Hotel, 40 visits");

    await touchDrag(page, await onList(page), 60);

    await expect.poll(() => visitsScrollTop(page, market), { message: "the list scrolled" }).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    const after = await settledCentre(marketPin(page));
    expect(Math.abs(after.x - before.x), "the map did not pan").toBeLessThan(3);
    expect(Math.abs(after.y - before.y), "the map did not pan").toBeLessThan(3);
    expect(Math.abs((await apart(page, "Night Market, 40 visits", "Hotel, 40 visits")) - spread), "the map did not zoom").toBeLessThan(3);
    await expect(visits(page, market)).toHaveCount(40);
  });
});

// "When the map's space changes (... the phone sheet opens)": a card already open on a pin keeps
// its top, the place's name, inside the map that is left.
test("an open card keeps the place's name inside the map when the phone sheet opens", async ({ page }) => {
  test.skip(!isPhone(), "Only a phone opens a log in a sheet");
  await openStoredTrip(page, marketSixTimes);
  await makeCurrent(page, "market-1");
  await expectCurrent(page, "market-1");
  await pin(page, "Night Market, 6 visits").click();
  await expect(visits(page, "Night Market")).toHaveCount(6);
  const name = mapArea(page).getByText("Night Market", { exact: true });
  await expect.poll(() => nameShown(page, name), { message: "the place's name is shown before the sheet opens" }).toBe(true);

  await logById(page, "market-1").click();
  await expect(page.getByRole("dialog", { name: "Night Market" })).toBeVisible();
  // Long enough for the map to have shrunk to its strip and settled.
  await page.waitForTimeout(1500);

  await expect(visits(page, "Night Market")).toHaveCount(6);
  await page.screenshot({ path: test.info().outputPath("pin-visits-sheet.png"), animations: "disabled" });
  await expect.poll(() => nameShown(page, name), { message: "the place's name is shown in the strip of map" }).toBe(true);
});

/**
 * Whether the card's place name is where a user can read it: wholly inside the map, clear of the
 * trip's title card and buttons that float over the map's top, and not cut off by its own card.
 */
async function nameShown(page: Page, name: Locator): Promise<boolean> {
  const [n, map] = [await name.boundingBox(), await mapArea(page).boundingBox()];
  if (!n || !map) return false;
  if (n.y < map.y - 1 || n.y + n.height > map.y + map.height + 1) return false;
  for (const over of [page.locator("header"), page.locator(".trip-tools")]) {
    for (const el of await over.all()) {
      const b = (await el.isVisible()) ? await el.boundingBox() : null;
      if (b && n.x < b.x + b.width && b.x < n.x + n.width && n.y < b.y + b.height && b.y < n.y + n.height) return false;
    }
  }
  return name.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + 2);
    return !!top && (el === top || el.contains(top));
  });
}

// spec/features/map.md, "Map provider": the plain drawing has no marker's card, but the count is
// still on the marker.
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

  test("shows the count on the pin and no card when it is selected", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await expect(pierPin(page).getByText("2", { exact: true })).toBeVisible();

    await pierPin(page).click();
    await expect(pierPin(page)).toHaveAttribute("aria-current", "location");
    await expect(visits(page, pier)).toHaveCount(0);
    await expect(mapArea(page).getByText(firstPierVisit, { exact: true })).toHaveCount(0);
    await expect(mapArea(page).getByText("Day 1 · Thu 22 Oct", { exact: true })).toHaveCount(0);
  });
});
