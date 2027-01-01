import { expect, test, type Browser, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { beijingTrip, groupCard, openGroupTrip, palaceGroup, showStops } from "./group-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { mapArea, pin, zoomOutToSee } from "./map-helpers";
import { shot, tripMenu } from "./merge-helpers";
import { touchDownAndMove } from "./touch-helpers";

// The row's current card is lifted (spec/features/timeline.md, "Layout", "On a phone", "The
// current card is lifted"; also "Card size", "Following the map" and "Groups", "The current log").
// The row shows on a phone and in any window narrower than 900 px, so in the desktop project these
// tests use a narrow window (820 × 900); a desktop's wide list has no lift.
//
// What the screens are expected to offer, judged by what the user sees:
// - the lifted card is the card element itself ([data-log-id], or [data-group-id] for a group's
//   card): drawn about 2.5% larger than its own layout size (its on-screen box against its
//   offsetWidth and offsetHeight, so any transform or scale on it counts), with a box-shadow (or a
//   drop-shadow filter), and its border in its day's color;
// - every other card is drawn at its own size, with no shadow and its white border; an expanded
//   group's card stays marked current (aria-current="true") without the lift;
// - under reduced motion the current card keeps the ring and is neither enlarged nor shadowed;
// - the row (the region "Logs by day") clips what overflows it: the lifted card and its shadow fit
//   inside it, top and bottom.
// The lift may ease in for a moment, so what is drawn is polled.
test.use({ timezoneId: "Asia/Shanghai" });

const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });
const onDesktop = () => test.info().project.name === "desktop";
const narrowWindow = { width: 820, height: 900 };
const white = "rgb(255, 255, 255)";
/** The days' colors, as a pin is ringed in them (one-map.spec.ts, desktop-cards.spec.ts). */
const dayColors = ["rgb(37, 99, 235)", "rgb(234, 88, 12)", "rgb(13, 148, 136)", "rgb(124, 58, 237)", "rgb(219, 39, 119)"];
/** The long trip's log `lN` is on day floor(N / 8) + 1. */
const longTripDayColor = (id: string) => dayColors[Math.floor(Number(id.slice(1)) / 8)] ?? "";
const LIFT = 1.025;

/** On a desktop, a window narrow enough for the row; a phone is as it is. */
async function narrowOnDesktop(page: Page): Promise<void> {
  if (onDesktop()) await page.setViewportSize(narrowWindow);
}

type Size = "Small" | "Medium" | "Large";
const sizeRow = (page: Page) => page.getByRole("group", { name: "Card size", exact: true });

/** Opens the trip menu, chooses a size and closes it. */
async function chooseSize(page: Page, size: Size): Promise<void> {
  await tripMenu(page).click();
  await sizeRow(page).getByRole("button", { name: size, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(sizeRow(page)).toBeHidden();
  // Focus left on the menu button would ring it in the screenshots.
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
}

/** Scrolls the row so the card is in its middle, and waits for it to settle. */
async function toMiddle(page: Page, selector: string): Promise<void> {
  await page.locator(selector).first().evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  await page.waitForTimeout(800);
}

interface Drawn {
  /** "l20" for a log's card, "group:grp-palace" for a group's. */
  id: string;
  /** How much larger the card is drawn than its own size. */
  scale: number;
  shadow: boolean;
  border: string;
  current: boolean;
}

/** How each card in the row is drawn now. */
const drawn = (page: Page): Promise<Drawn[]> => row(page).evaluate((r) =>
  [...r.querySelectorAll<HTMLElement>("[data-log-id], [data-group-id]")].map((el) => {
    const b = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const scale = el.offsetWidth > 0 ? Math.max(b.width / el.offsetWidth, b.height / el.offsetHeight) : 1;
    return {
      id: el.dataset.logId ?? `group:${el.dataset.groupId ?? ""}`,
      scale,
      shadow: style.boxShadow !== "none" || style.filter.includes("drop-shadow"),
      border: style.borderTopColor,
      current: el.classList.contains("current") || el.getAttribute("aria-current") === "true",
    };
  }));

const isLifted = (d: Drawn) => d.scale > 1.005 || d.shadow;

/**
 * Exactly the card `id` is lifted: about 2.5% larger, shadowed and ringed in `color`; every other
 * card drawn at its size, unshadowed, its border white unless it is `alsoCurrent` (an expanded
 * group's card, marked current without the lift).
 */
async function expectOnlyLifted(page: Page, id: string, color: string, alsoCurrent: string[] = []): Promise<void> {
  await expect.poll(async () => {
    const all = await drawn(page);
    const it = all.find((d) => d.id === id);
    if (!it) return `no card ${id} in the row`;
    const problems: string[] = [];
    if (Math.abs(it.scale - LIFT) > 0.008) problems.push(`${id} is drawn at ${it.scale.toFixed(3)}, not about ${String(LIFT)}`);
    if (!it.shadow) problems.push(`${id} has no shadow`);
    if (it.border !== color) problems.push(`${id}'s ring is ${it.border}, not ${color}`);
    for (const d of all) {
      if (d.id === id) continue;
      if (isLifted(d)) problems.push(`${d.id} is lifted too (scale ${d.scale.toFixed(3)}, shadow ${String(d.shadow)})`);
      if (!alsoCurrent.includes(d.id) && d.border !== white) problems.push(`${d.id}'s border is ${d.border}`);
    }
    return problems.length === 0 ? "only it is lifted" : problems.join("; ");
  }, { message: `only ${id} is lifted`, timeout: 5000 }).toBe("only it is lifted");
}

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

// ---- Which card is lifted

for (const size of ["Small", "Medium", "Large"] as const) {
  test(`at ${size} only the current card is lifted, ringed in its day's color`, async ({ page }) => {
    await narrowOnDesktop(page);
    await openLongTrip(page);
    await toMiddle(page, '[data-log-id="l20"]');
    await chooseSize(page, size);
    await expect(logById(page, "l20")).toHaveClass(/\bcurrent\b/);
    await expect(pin(page, "Stop 20")).toHaveAttribute("aria-current", "location");

    await expectOnlyLifted(page, "l20", longTripDayColor("l20"));
  });
}

// "the row leaves room above and below the cards so that neither the lifted card, its ring nor its
// shadow is cut off", at every size.
for (const size of ["Small", "Medium", "Large"] as const) {
  test(`at ${size} the lifted card and its shadow are not cut off by the row`, async ({ page }) => {
    await narrowOnDesktop(page);
    await openLongTrip(page);
    await toMiddle(page, '[data-log-id="l20"]');
    await chooseSize(page, size);
    await expectOnlyLifted(page, "l20", longTripDayColor("l20"));

    // The card's drawn box, lifted, with a few pixels for its shadow, inside the row's.
    // The shadow, 0 2px 5px, reaches about 7px below the card and 3px above it.
    const shadowRoom = 7;
    const [card, strip] = await Promise.all([logById(page, "l20").boundingBox(), row(page).boundingBox()]);
    if (!card || !strip) throw new Error("the row is not rendered");
    expect(card.y - shadowRoom, "room above the lifted card").toBeGreaterThanOrEqual(strip.y - 0.5);
    expect(card.y + card.height + shadowRoom, "room below the lifted card for its shadow").toBeLessThanOrEqual(strip.y + strip.height + 0.5);
  });
}

// ---- While the row is dragged

/**
 * The page to drag on: a phone's own, or on a desktop a narrow touch-screen window of its own, as
 * Desktop Chrome emulates no touch.
 */
async function touchPage(page: Page, browser: Browser): Promise<{ page: Page; close: () => Promise<void> }> {
  if (!onDesktop()) return { page, close: () => Promise.resolve() };
  const { baseURL } = test.info().project.use;
  if (baseURL === undefined) throw new Error("the project has no base URL");
  const context = await browser.newContext({ viewport: narrowWindow, hasTouch: true, timezoneId: "Asia/Shanghai", baseURL });
  return { page: await context.newPage(), close: () => context.close() };
}

// "while the row is swiped it moves from card to card as they pass the middle, always on the card
// the map would show if the row stopped there".
for (const size of ["Small", "Large"] as const) {
  test(`at ${size} the lift moves to the card at the middle while the finger is still down`, async ({ page: own, browser }) => {
    const { page, close } = await touchPage(own, browser);
    try {
      await openLongTrip(page);
      await toMiddle(page, '[data-log-id="l20"]');
      await chooseSize(page, size);
      await expectOnlyLifted(page, "l20", longTripDayColor("l20"));

      const box = await row(page).boundingBox();
      if (!box) throw new Error("the row is not rendered");
      const at = { x: box.x + box.width / 2 + 60, y: box.y + box.height / 2 };
      // Two cards on, and the few pixels a touch takes to become a drag.
      const by = Math.round((await pitch(page)) * 2) + 15;
      const cdp = await page.context().newCDPSession(page);
      await touchDownAndMove(cdp, at, { x: -by, y: 0 });
      await page.waitForTimeout(300);

      // Finger still down: the lift is already on the card now nearest the middle.
      const { id } = await nearestMiddle(page);
      expect(id, "the row moved under the finger").not.toBe("l20");
      await expectOnlyLifted(page, id, longTripDayColor(id));
      await shot(page, `card-lift-${size.toLowerCase()}-mid-drag.png`);

      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(1000);
      // The row still: the lifted card is the current log's, whose place the map shows.
      const still = await nearestMiddle(page);
      await expect(logById(page, still.id)).toHaveClass(/\bcurrent\b/);
      await expect(pin(page, `Stop ${still.id.slice(1)}`)).toHaveAttribute("aria-current", "location");
      await expectOnlyLifted(page, still.id, longTripDayColor(still.id));
    } finally {
      await close();
    }
  });
}

// "where the current log is not the card at the middle (a marker's log that cannot reach it ...),
// the lift stays on the current log's card". At Large the row has no blank space after its last
// card, so the last log cannot reach the middle. Only in a narrow desktop window: on a phone the
// last card, as wide as half the row, is still the card nearest the middle once the row is at its
// end, and every other card can reach the middle, so there a marker's log is always at the middle.
test("a marker's log that cannot reach the middle keeps the lift, not the card at the middle", async ({ page }) => {
  test.skip(!onDesktop(), "on a phone every marker's log is the card nearest the middle");
  const id = "l39";
  const name = "Stop 39";
  await narrowOnDesktop(page);
  await openLongTrip(page);
  await toMiddle(page, '[data-log-id="l20"]');
  await chooseSize(page, "Large");
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();

  // The row scrolled to Stop 20 centres the map on it, which can leave Stop 39 off the map.
  await zoomOutToSee(page, name);
  const marker = pin(page, name);
  await marker.click();
  await expect(marker).toHaveAttribute("aria-current", "location");
  await expect(logById(page, id)).toHaveClass(/\bcurrent\b/);
  await page.waitForTimeout(1000);
  expect((await nearestMiddle(page)).id, "another card is at the middle").not.toBe(id);

  await expectOnlyLifted(page, id, longTripDayColor(id));
});

// ---- Groups

const palaceCard = (page: Page) => groupCard(page, "Forbidden City");
const day1 = dayColors[0] ?? "";

// "the current log's card (its group's card while the group is collapsed ...)".
test("a collapsed group's card is lifted while one of its stops is current", async ({ page }) => {
  await narrowOnDesktop(page);
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await toMiddle(page, '[data-group-id="grp-palace"]');
  await expect(palaceCard(page)).toHaveAttribute("aria-current", "true");

  await expectOnlyLifted(page, "group:grp-palace", day1);
});

// "an expanded group's card stays marked current, as 'Groups' says, but only its current stop is
// lifted".
test("in an expanded group only the current stop is lifted, the group's card still marked current", async ({ page }) => {
  await narrowOnDesktop(page);
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await toMiddle(page, '[data-group-id="grp-palace"]');
  await expect(palaceCard(page)).toHaveAttribute("aria-current", "true");

  await showStops(palaceCard(page)).click();
  await expect(logById(page, "a")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(logById(page, "a")).toHaveClass(/\bcurrent\b/);
  await expect(palaceCard(page)).toHaveAttribute("aria-current", "true");

  await expectOnlyLifted(page, "a", day1, ["group:grp-palace"]);
});

// ---- Reduced motion, and the desktop's list

// "Where the device reduces motion the card is neither enlarged nor shadowed: the ring alone marks it."
test("where motion is reduced the current card has its ring only, neither enlarged nor shadowed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await narrowOnDesktop(page);
  await openLongTrip(page);
  await toMiddle(page, '[data-log-id="l20"]');
  await expect(logById(page, "l20")).toHaveClass(/\bcurrent\b/);
  // Long enough for a lift that should not come to have come.
  await page.waitForTimeout(500);

  const all = await drawn(page);
  const it = all.find((d) => d.id === "l20");
  expect(it?.border, "the ring in its day's color").toBe(longTripDayColor("l20"));
  expect(it?.scale ?? 0, "not enlarged").toBeCloseTo(1, 2);
  expect(it?.shadow, "not shadowed").toBe(false);
  expect(all.filter(isLifted).map((d) => d.id), "no card is lifted").toEqual([]);
});

// "A desktop's list has no lift: its current card is outlined ('On a desktop')."
test("a desktop's wide list lifts no card, its current card outlined", async ({ page }) => {
  test.skip(!onDesktop(), "the wide list is a desktop's");
  await openLongTrip(page);
  await expect(logById(page, "l0")).toHaveAttribute("aria-current", "true");
  await page.waitForTimeout(500);

  expect((await drawn(page)).filter(isLifted).map((d) => d.id), "no card is lifted").toEqual([]);
  expect(await logById(page, "l0").evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
});
