import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, viewer } from "./card-helpers";
import { editButton, openEditTrip, saveButton, withLogs } from "./edit-helpers";
import { doubleTap, pinch, swipe, tap, type Point } from "./touch-helpers";

// The phone's photo viewer and dragging its sheet down (spec/features/timeline.md, "Layout", "On
// a phone"), with the demo trip (tests/demo-trip.ts): Honolulu Airport ("arrive") has four photos,
// the first at 23:00. Gestures are sent as the browser's own touch input (touch-helpers.ts).
//
// The sheet and the viewer are both dialogs named by the log's title; the sheet is `.sheet` and
// the viewer `.viewer`. The viewer's photo is `.viewer-stage .large-photo`, and the stage carries
// data-zoomed="true" while the photo is zoomed in.

const title = "Honolulu Airport";
const sheetOf = (page: Page) => page.locator(".sheet");
const phoneViewer = (page: Page) => viewer(page, title).and(page.locator(".viewer"));
const stage = (page: Page) => page.locator(".viewer-stage");
const stagePhoto = (page: Page) => page.locator(".viewer-stage .large-photo");
/** The photo the sheet shows large: its text alternative reads "Photo 2 of 4, 23:05". */
const sheetPhoto = (sheet: Locator, n?: number) => sheet.getByRole("img", { name: n === undefined ? /^Photo \d+ of \d+/ : new RegExp(`^Photo ${String(n)} of \\d+`) });

async function box(target: Locator) {
  const b = await target.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

async function openArriveSheet(page: Page): Promise<Locator> {
  await page.goto("/?demo");
  await logById(page, "arrive").click();
  const sheet = sheetOf(page);
  await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  await expect(sheet).toContainText("1 / 4");
  return sheet;
}

/** Opens the arrive sheet and taps its large photo, returning the viewer. */
async function openViewer(page: Page): Promise<Locator> {
  const sheet = await openArriveSheet(page);
  await sheetPhoto(sheet, 1).click();
  const shown = phoneViewer(page);
  await expect(shown).toBeVisible();
  // Let the opening settle before gestures.
  await expect(stagePhoto(page)).toBeVisible();
  return shown;
}

/** A swipe across the middle of the viewer's stage by `dx`, `dy`. */
async function swipeStage(page: Page, dx: number, dy: number, ms = 200): Promise<void> {
  const c = centre(await box(stage(page)));
  await swipe(page, { x: c.x - dx / 2, y: c.y - dy / 2 }, { x: c.x + dx / 2, y: c.y + dy / 2 }, { steps: 12, ms });
}

/**
 * The bits of text inside `where` matching `pattern` that are drawn where a person can see them:
 * larger than a pixel each way, not clipped away, not hidden. Text kept only for assistive
 * technology (a 1px clipped box) does not count.
 */
const seenText = (where: Locator, pattern: RegExp) =>
  where.evaluate((root, source) => {
    const re = new RegExp(source);
    const seen: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      if (!re.test(text) || !node.parentElement) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      let visible = rect.width > 1 && rect.height > 1;
      for (let el: Element | null = node.parentElement; visible && el; el = el.parentElement) {
        const style = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) visible = false;
        else if (style.overflow !== "visible" && (r.width <= 1 || r.height <= 1)) visible = false;
        else if (style.getPropertyValue("clip") === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)") visible = false;
      }
      if (visible) seen.push(text);
    }
    return seen;
  }, pattern.source);

const count = (shown: Locator) => shown.locator(".viewer-count");
const zoomed = (page: Page) => expect(stage(page)).toHaveAttribute("data-zoomed", "true");
const notZoomed = (page: Page) => expect(stage(page)).not.toHaveAttribute("data-zoomed", "true");

// ---- The viewer.

test("opens the viewer full screen on black from the sheet's photo, with only the time, position and Close", async ({ page }) => {
  const shown = await openViewer(page);

  await expect(shown).toHaveAttribute("aria-modal", "true");
  const b = await box(shown);
  const size = page.viewportSize();
  expect(size).not.toBeNull();
  expect(b.width).toBeGreaterThanOrEqual((size?.width ?? 0) - 1);
  expect(b.height).toBeGreaterThanOrEqual((size?.height ?? 0) - 1);
  const background = await shown.evaluate((el) => getComputedStyle(el).backgroundColor);
  const [r = 255, g = 255, bl = 255, a = 1] = (/rgba?\(([^)]+)\)/.exec(background)?.[1] ?? "").split(",").map(Number);
  expect(Math.max(r, g, bl), background).toBeLessThanOrEqual(20);
  expect(a, background).toBeGreaterThan(0.9);

  await expect(count(shown)).toHaveText("23:00 · 1 / 4");
  await expect(shown.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  // Swiping takes the place of previous and next.
  await expect(shown.getByRole("button", { name: /^(Previous|Next)( photo)?$/ })).toHaveCount(0);
  await expect(shown.getByRole("img", { name: /^Photo 1 of 4, 23:00/ })).toBeVisible();
  // No day or date on screen, and the title names the dialog without being seen.
  expect(await seenText(shown, /\bDay \d+\b|Wed 21 Oct/)).toEqual([]);
  expect(await seenText(shown, /Honolulu Airport/)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("phone-viewer.png"), animations: "disabled" });
});

test("opens the viewer from the sheet's photo with Enter", async ({ page }) => {
  const sheet = await openArriveSheet(page);
  await page.screenshot({ path: test.info().outputPath("phone-sheet.png"), animations: "disabled" });

  await sheetPhoto(sheet, 1).focus();
  await page.keyboard.press("Enter");

  await expect(phoneViewer(page)).toBeVisible();
});

test("opens the viewer on the photo the sheet shows", async ({ page }) => {
  const sheet = await openArriveSheet(page);
  await sheet.getByRole("button", { name: /^Show photo 3\b/ }).click();

  await sheetPhoto(sheet, 3).click();

  await expect(count(phoneViewer(page))).toHaveText(/ · 3 \/ 4$/);
});

test("swipes left and right through the photos, doing nothing past the first or the last", async ({ page }) => {
  const shown = await openViewer(page);

  await swipeStage(page, -240, 0);
  await expect(count(shown)).toHaveText(/ · 2 \/ 4$/);
  await swipeStage(page, 240, 0);
  await expect(count(shown)).toHaveText(/ · 1 \/ 4$/);
  await swipeStage(page, 240, 0);
  await page.waitForTimeout(400);
  await expect(count(shown)).toHaveText(/ · 1 \/ 4$/);

  for (const n of [2, 3, 4]) {
    await swipeStage(page, -240, 0);
    await expect(count(shown)).toHaveText(new RegExp(` · ${String(n)} / 4$`));
  }
  await swipeStage(page, -240, 0);
  await page.waitForTimeout(400);
  await expect(count(shown)).toHaveText(/ · 4 \/ 4$/);
  await expect(shown).toBeVisible();
});

test("springs back from a short slow sideways move without changing the photo", async ({ page }) => {
  const shown = await openViewer(page);

  await swipeStage(page, -30, 0, 800);

  await page.waitForTimeout(400);
  await expect(count(shown)).toHaveText(/ · 1 \/ 4$/);
});

test("moves through the photos with the arrow keys too", async ({ page }) => {
  const shown = await openViewer(page);

  await page.keyboard.press("ArrowRight");
  await expect(count(shown)).toHaveText(/ · 2 \/ 4$/);
  await page.keyboard.press("ArrowLeft");
  await expect(count(shown)).toHaveText(/ · 1 \/ 4$/);
});

test("double-tapping zooms in where it was tapped, and double-tapping again zooms back out", async ({ page }) => {
  await openViewer(page);
  await notZoomed(page);
  const whole = await box(stagePhoto(page));

  await doubleTap(page, centre(whole));
  await zoomed(page);
  await expect.poll(async () => (await box(stagePhoto(page))).width).toBeGreaterThan(whole.width * 1.5);

  await doubleTap(page, centre(await box(stage(page))));
  await notZoomed(page);
  await expect.poll(async () => Math.round((await box(stagePhoto(page))).width)).toBe(Math.round(whole.width));
});

test("pinching zooms in, up to four times, and a swipe then does not change the photo", async ({ page }) => {
  const shown = await openViewer(page);
  const whole = await box(stagePhoto(page));

  await pinch(page, centre(whole), 40, 380);

  await zoomed(page);
  const zoomedBox = await box(stagePhoto(page));
  expect(zoomedBox.width).toBeGreaterThan(whole.width * 1.2);
  expect(zoomedBox.width).toBeLessThanOrEqual(whole.width * 4 + 2);

  await swipeStage(page, -240, 0);
  await page.waitForTimeout(400);
  await expect(count(shown)).toHaveText(/ · 1 \/ 4$/);
  await zoomed(page);
});

test("moves a zoomed photo with a finger, kept within its edges", async ({ page }) => {
  await openViewer(page);
  const area = await box(stage(page));
  await doubleTap(page, centre(area));
  await zoomed(page);
  const before = await box(stagePhoto(page));

  // Far to the right, in strokes a finger can make on the screen: the photo's left edge stops at
  // the stage's left edge.
  for (let i = 0; i < 3; i++) await swipeStage(page, 360, 0, 600);
  await expect.poll(async () => (await box(stagePhoto(page))).x).not.toBeCloseTo(before.x, 0);
  let moved = await box(stagePhoto(page));
  expect(moved.x).toBeLessThanOrEqual(area.x + 1);
  expect(moved.x + moved.width).toBeGreaterThanOrEqual(area.x + area.width - 1);

  // And far to the left.
  for (let i = 0; i < 5; i++) await swipeStage(page, -360, 0, 600);
  moved = await box(stagePhoto(page));
  expect(moved.x).toBeLessThanOrEqual(area.x + 1);
  expect(moved.x + moved.width).toBeGreaterThanOrEqual(area.x + area.width - 1);
  await zoomed(page);
});

test("shows another photo whole after moving to it from a zoomed one", async ({ page }) => {
  const shown = await openViewer(page);
  await doubleTap(page, centre(await box(stage(page))));
  await zoomed(page);

  await page.keyboard.press("ArrowRight");

  await expect(count(shown)).toHaveText(/ · 2 \/ 4$/);
  await notZoomed(page);
});

test("closes with a swipe down, returning to the sheet on the last photo shown, focus on it", async ({ page }) => {
  const shown = await openViewer(page);
  await swipeStage(page, -240, 0);
  await expect(count(shown)).toHaveText(/ · 2 \/ 4$/);

  await swipeStage(page, 0, 260);

  await expect(page.locator(".viewer")).toHaveCount(0);
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("2 / 4");
  await expect(sheetPhoto(sheet, 2)).toBeFocused();
});

test("does not close for a swipe up", async ({ page }) => {
  const shown = await openViewer(page);

  await swipeStage(page, 0, -260);

  await page.waitForTimeout(400);
  await expect(shown).toBeVisible();
});

test("closes with Close or Escape, focus on the sheet's photo", async ({ page }) => {
  const shown = await openViewer(page);
  await page.keyboard.press("ArrowRight");
  await expect(count(shown)).toHaveText(/ · 2 \/ 4$/);

  await shown.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".viewer")).toHaveCount(0);
  const sheet = sheetOf(page);
  await expect(sheet).toContainText("2 / 4");
  await expect(sheetPhoto(sheet, 2)).toBeFocused();

  await sheetPhoto(sheet, 2).click();
  await expect(phoneViewer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".viewer")).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(sheetPhoto(sheet, 2)).toBeFocused();
});

test("closes with a tap on the dark area around the photo", async ({ page }) => {
  await openViewer(page);
  const area = await box(stage(page));
  const photo = await box(stagePhoto(page));
  const above = photo.y - area.y;
  const below = area.y + area.height - (photo.y + photo.height);
  expect(Math.max(above, below), "the photo leaves dark area above or below it").toBeGreaterThan(20);
  const y = above > below ? area.y + above / 2 : photo.y + photo.height + below / 2;

  await tap(page, { x: area.x + area.width / 2, y });

  await expect(page.locator(".viewer")).toHaveCount(0);
  await expect(sheetOf(page)).toBeVisible();
});

// ---- Dragging the sheet down: "from the handle at its top at any time, and from its content when
// the content is scrolled to the top and the drag starts downward (otherwise the content scrolls).
// Let go past a quarter of the sheet's height, or flicked down, it closes; otherwise it springs back."

// A flick (ms 0) is sent in a few touch moves: each move is a round trip to the browser, and twenty
// of them on a busy machine can take long enough that the "quick" flick is read as a slow drag.
async function dragHandle(page: Page, dy: number, ms: number): Promise<void> {
  const from = centre(await box(page.locator(".sheet .sheet-handle")));
  await swipe(page, from, { x: from.x, y: from.y + dy }, { steps: ms === 0 ? 3 : 20, ms });
}

test("closes the sheet when its handle is dragged down past a quarter of its height", async ({ page }) => {
  const sheet = await openArriveSheet(page);
  const height = (await box(sheet)).height;

  await dragHandle(page, height / 4 + 40, 1200);

  await expect(sheetOf(page)).toHaveCount(0);
  await expect(logById(page, "arrive")).toBeVisible();
});

test("closes the sheet when its handle is flicked down a short way", async ({ page }) => {
  await openArriveSheet(page);

  await dragHandle(page, 80, 0);

  await expect(sheetOf(page)).toHaveCount(0);
});

test("springs the sheet back after a short slow drag", async ({ page }) => {
  const sheet = await openArriveSheet(page);
  const top = (await box(sheet)).y;

  await dragHandle(page, 40, 800);

  await page.waitForTimeout(500);
  await expect(sheet).toBeVisible();
  await expect.poll(async () => Math.round((await box(sheet)).y)).toBe(Math.round(top));
});

const long = Array.from({ length: 40 }, (_, i) => `Line ${String(i + 1)} of a long note about the temple and its gardens.`).join(" ");

/** Opens the morning's sheet, whose long note makes its content scroll, and returns its content. */
async function openLongSheet(page: Page): Promise<Locator> {
  await openEditTrip(page, withLogs({ morning: { description: long } }));
  await logById(page, "morning").click();
  await expect(page.getByRole("dialog", { name: "Temple", exact: true })).toBeVisible();
  const body = sheetOf(page).locator(".sheet-body");
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight + 200), "the sheet's content is long enough to scroll").toBe(true);
  return body;
}

const scrollTop = (body: Locator) => body.evaluate((el) => el.scrollTop);

/** A slow finger stroke on the content, `dy` down (negative: up), from near its top (down) or bottom (up). */
async function strokeContent(page: Page, body: Locator, dy: number): Promise<void> {
  const area = await box(body);
  const x = area.x + area.width / 2;
  const y = dy > 0 ? area.y + 40 : area.y + area.height - 40;
  await swipe(page, { x, y }, { x, y: y + dy }, { steps: 20, ms: 1000 });
}

/** Scrolls the content down by finger, as far as one slow stroke takes it, and waits for it to settle. */
async function scrollDownByFinger(page: Page, body: Locator): Promise<number> {
  await strokeContent(page, body, -300);
  await expect.poll(() => scrollTop(body)).toBeGreaterThan(0);
  return settledScroll(body);
}

/** The content's scroll position once it has stopped moving. */
async function settledScroll(body: Locator): Promise<number> {
  let last = -1;
  await expect.poll(async () => {
    const now = await scrollTop(body);
    const still = now === last;
    last = now;
    return still;
  }, { intervals: [150] }).toBe(true);
  return last;
}

test("scrolls the sheet's content back up when it is scrolled, and closes once it is at the top", async ({ page }) => {
  const body = await openLongSheet(page);
  await scrollDownByFinger(page, body);
  await scrollDownByFinger(page, body);
  const scrolled = await settledScroll(body);

  // Dragging the content down scrolls it; the sheet stays, however many strokes it takes.
  await strokeContent(page, body, 250);
  await expect.poll(() => scrollTop(body)).toBeLessThan(scrolled);
  await expect(sheetOf(page)).toBeVisible();
  for (let i = 0; i < 15 && (await settledScroll(body)) > 0; i++) {
    await strokeContent(page, body, 250);
    await expect(sheetOf(page)).toBeVisible();
  }
  expect(await settledScroll(body), "the content is back at the top").toBe(0);
  await expect(sheetOf(page)).toBeVisible();

  // Scrolled to the top, the same drag closes the sheet.
  await strokeContent(page, body, 250);
  await expect(sheetOf(page)).toHaveCount(0);
});

test("closes the sheet by its handle even with its content scrolled down", async ({ page }) => {
  const body = await openLongSheet(page);
  expect(await scrollDownByFinger(page, body)).toBeGreaterThan(0);
  const height = (await box(sheetOf(page))).height;

  await dragHandle(page, height / 4 + 40, 1200);

  await expect(sheetOf(page)).toHaveCount(0);
});

test("does not close the sheet by dragging while its edit form is open", async ({ page }) => {
  await openEditTrip(page);
  await logById(page, "morning").click();
  const sheet = sheetOf(page);
  await editButton(sheet).click();
  await expect(saveButton(sheet)).toBeVisible();
  const height = (await box(sheet)).height;

  await dragHandle(page, height / 2, 1200);
  await dragHandle(page, 100, 0);

  await page.waitForTimeout(500);
  await expect(sheet).toBeVisible();
  await expect(saveButton(sheet)).toBeVisible();
});
