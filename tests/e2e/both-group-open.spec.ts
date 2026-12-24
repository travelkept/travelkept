import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { onPhone } from "./edit-helpers";
import {
  anyViewer, beijingTrip, closeViewer, groupCard, groupThumbnails, hideStops, holdsFocus, largePhoto, openGroup, openGroupTrip, palaceGroup, pinAt, ptA, showStops, titles, viewerCount, viewerHead,
} from "./group-helpers";
import { makeCurrent, pin, settledCentre } from "./map-helpers";
import { shot } from "./merge-helpers";
import { swipe } from "./touch-helpers";

// Opening a group and its photos (spec/features/timeline.md, "A group in the timeline": "What a tap
// does" (a tap anywhere but the chevron opens the group), "Opening a group" (as a log opens: on a
// phone the usual sheet, on a desktop its card; titled "<name> · 11:18–13:27"; every photo of its
// stops in order, the large one captioned with its stop; no edit control; its first stop current
// unless one already is; the map frames its stops' places; a layer for back on a phone), "The
// photo viewer" (from the large photo, across every photo, captioned with the stop; the open
// group's photo follows it, the current log does not; closing returns to the open group on the
// last photo, focus on it), "A stop's marker while a group is open" (expands the group and goes to
// that stop; a phone's sheet shows the stop)). The trip is group-helpers.ts's beijingTrip with its
// palace group: six stops, nine photos, the tea break without photos. The plain map drawing of the
// e2e mode draws every place and no group (map.md, "Map provider"), so each stop's place has its
// own pin.
test.use({ timezoneId: "Asia/Shanghai" });

const palace = (page: Page) => groupCard(page, "Forbidden City");
const title = "Forbidden City · 11:18–13:27";
const open = (page: Page) => openGroup(page, palace(page), "Forbidden City", title);

/** The group's nine photos in order: each stop's title and the photo's time. */
const run: [string, string][] = [
  [titles.a, "11:18"],
  [titles.a, "11:25"],
  [titles.hall, "11:42"],
  [titles.hall, "11:50"],
  [titles.hall, "11:55"],
  [titles.c, "12:10"],
  [titles.shop, "12:30"],
  [titles.d, "12:40"],
  [titles.d, "13:27"],
];
const line = (i: number) => {
  const [stop, time] = run[i] ?? ["", ""];
  return `${stop} · ${time} · ${String(i + 1)} / ${String(run.length)}`;
};

/** The open group shows the photo at `i` (from 0) large, with its stop's line. */
async function expectOpenShowing(where: Locator, i: number): Promise<void> {
  await expect(largePhoto(where)).toHaveAccessibleName(new RegExp(`^Photo ${String(i + 1)} of 9, ${run[i]?.[1] ?? ""}`));
  await expect(where).toContainText(line(i));
}

async function nextInViewer(page: Page): Promise<void> {
  if (onPhone()) {
    const b = await anyViewer(page).locator(".viewer-stage").boundingBox();
    if (!b) throw new Error("no stage");
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await swipe(page, { x: c.x + 120, y: c.y }, { x: c.x - 120, y: c.y }, { steps: 12, ms: 200 });
  } else await anyViewer(page).getByRole("button", { name: /^Next( photo)?$/ }).click();
}

/** The viewer shows the photo at `i` (from 0), captioned with its stop. */
async function expectViewerShowing(page: Page, i: number): Promise<void> {
  const [stop, time] = run[i] ?? ["", ""];
  const position = `${String(i + 1)} / ${String(run.length)}`;
  if (onPhone()) await expect(viewerCount(page)).toHaveText(line(i));
  else {
    await expect(anyViewer(page)).toHaveAccessibleName("Forbidden City");
    await expect(viewerHead(page)).toContainText(stop);
    await expect(viewerHead(page)).toContainText("Day 1 · Sat 5 Dec");
    await expect(viewerHead(page)).toContainText(time);
    await expect(viewerHead(page)).toContainText(position);
  }
}

/** Screen distance between the pins of the group's first and last stops' places. */
async function stopsApart(page: Page): Promise<number> {
  const a = await settledCentre(pinAt(page, ptA));
  const d = await settledCentre(pinAt(page, { lat: 39.919, lng: 116.397 }));
  return Math.hypot(a.x - d.x, a.y - d.y);
}

// ---- Opening a group

test("a tap on the group's card opens it like a log, titled with its name and time, with all its photos", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
  const before = await stopsApart(page);

  const where = await open(page);
  // "titled with its name and its time".
  if (!onPhone()) await expect(where).toContainText(title);
  // "holds every photo of its stops ..., the one shown large with its stop's title, its own time and its position".
  await expectOpenShowing(where, 0);
  await expect(groupThumbnails(where)).toHaveCount(9);
  // "It has no edit control and no stops of its own to tap".
  await expect(where.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(logById(page, "a")).toBeHidden();
  // "Opening it makes its first stop current".
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(palace(page)).toHaveAttribute("aria-current", "true");
  // "the map frames the places of its stops": zoomed in on them from the whole trip.
  expect(await stopsApart(page), "the map zoomed in on the stops").toBeGreaterThan(before * 1.5);
  await shot(page, "group-open.png");
});

test("the open group's thumbnails show each photo large with its stop's line", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await groupThumbnails(where).nth(2).click();
  await expectOpenShowing(where, 2);
  await groupThumbnails(where).nth(6).click();
  await expectOpenShowing(where, 6);
  if (!onPhone()) {
    await where.getByRole("button", { name: /^Next( photo)?$/ }).click();
    await expectOpenShowing(where, 7);
  }
});

// "Opening it makes its first stop current, unless a stop of it already is".
test("opening the group keeps a stop that is already current", async ({ page }) => {
  // On a phone, tapping the card scrolls the row, and the row's scrolling decides the current log.
  test.skip(onPhone(), "a desktop's click does not scroll the current log away");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await showStops(palace(page)).click();
  await makeCurrent(page, "hall");
  await expect(pinAt(page, { lat: 39.915, lng: 116.397 })).toHaveAttribute("aria-current", "location");
  await open(page);
  await expect(pinAt(page, { lat: 39.915, lng: 116.397 })).toHaveAttribute("aria-current", "location");
});

test("on a phone, back closes the open group's sheet", async ({ page }) => {
  test.skip(!onPhone(), "the sheet is a phone's");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await page.goBack();
  await expect(where).toHaveCount(0);
  await expect(palace(page)).toBeVisible();
});

// ---- The photo viewer

test("the open group's large photo opens the viewer across all its photos, each captioned with its stop, and closing returns to the open group on the last photo", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await largePhoto(where).click();
  await expect(anyViewer(page)).toBeVisible();
  await expectViewerShowing(page, 0);
  await shot(page, "group-viewer.png");
  for (let i = 1; i < run.length; i++) {
    await nextInViewer(page);
    await expectViewerShowing(page, i);
  }
  if (!onPhone()) await expect(anyViewer(page).getByRole("button", { name: /^Next( photo)?$/ })).toBeHidden();

  await closeViewer(page).click();
  await expect(anyViewer(page)).toHaveCount(0);
  // "Closing it returns to the open group on the last photo shown, with focus on that photo."
  await expect(where).toBeVisible();
  await expectOpenShowing(where, 8);
  expect(await holdsFocus(largePhoto(where)), "focus is on the open group's photo").toBe(true);
});

test("the viewer opens on the photo the open group shows", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await groupThumbnails(where).nth(2).click();
  await largePhoto(where).click();
  await expectViewerShowing(page, 2);
});

// "The open group's photo follows the viewer, as a log's does; the current log does not."
test("moving through the group's photos in the viewer leaves the current log as it was", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await largePhoto(where).click();
  for (let i = 0; i < 4; i++) await nextInViewer(page);
  await expectViewerShowing(page, 4);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await page.keyboard.press("Escape");
  await expect(anyViewer(page)).toHaveCount(0);
  await expectOpenShowing(where, 4);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
});

// "Layout": back closes the photo viewer first.
test("back closes the group's viewer, leaving the group open", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await largePhoto(where).click();
  await expect(anyViewer(page)).toBeVisible();
  await page.goBack();
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(where).toBeVisible();
});

// ---- A stop's marker while the group is open

test("selecting a stop's marker while the group is open expands it and goes to that stop", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await open(page);
  const hallPin = pinAt(page, { lat: 39.915, lng: 116.397 });
  await hallPin.click();
  await expect(hallPin).toHaveAttribute("aria-current", "location");
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeInViewport();
  // "on a phone the sheet shows that stop instead of the group".
  if (onPhone()) {
    await expect(page.getByRole("dialog", { name: titles.hall, exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toHaveCount(0);
  } else await expect(logById(page, "hall")).toHaveAttribute("aria-current", "true");
});
