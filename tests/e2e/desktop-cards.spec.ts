import { expect, test, type Locator, type Page } from "@playwright/test";
import { isMarkedShown, logById, mainPhoto, shownImage, storeTrip, thumbnails, titleButton, viewer, type StoredPhoto } from "./card-helpers";
import { dropFiles, dropOverlay } from "./drop-helpers";
import { apart, expectInView, inView, mapArea, pin, zoomInAt } from "./map-helpers";
import { swipe } from "./touch-helpers";

// On a desktop every log is a card shown in full, with a main photo, previous and next, a row of
// thumbnails, and a photo viewer over the whole window (spec/features/timeline.md, "Layout",
// "Logs in the timeline", "Following the map"; spec/features/map.md, "Map and timeline together";
// spec/features/photo-import.md, "Marks in the timeline").
test.use({ timezoneId: "Asia/Taipei" });

const list = (page: Page) => page.getByRole("region", { name: "Logs by day" });
const button = (where: Locator, name: string | RegExp) => where.getByRole("button", { name, exact: typeof name === "string" });
const previous = (where: Locator) => button(where, /^Previous( photo)?$/);
const next = (where: Locator) => button(where, /^Next( photo)?$/);
const notLoaded = (where: Locator) => where.getByText(/not loaded/i);

const at = (minute: number) => ({ instant: new Date(Date.UTC(2026, 9, 1, 2, minute)).toISOString(), zone: "+08:00", zoneSource: "metadata" });
const photo = (id: string, logId: string, minute: number, extra: Record<string, unknown> = {}): StoredPhoto => ({
  id,
  logId,
  // A made-up SHA-256, unique to the photo's id, in its first 12 characters too.
  contentHash: Buffer.from(id).toString("hex").padEnd(64, "0"),
  time: at(minute),
  timeSource: "metadata",
  coords: { kind: "present", lat: 25.033, lng: 121.5 },
  ...extra,
});
const log = (id: string, minute: number, extra: Record<string, unknown> = {}) => ({ id, time: at(minute), createdAt: at(minute).instant, ...extra });

/**
 * A day in Taipei, 1 Oct 2026, with one log for each kind of card (times at +08:00):
 * - "visit" at the Temple, 10:00 – 10:20: three photos, the first estimated, so the cover is the
 *   second; a description.
 * - "tea" at the Teahouse, 11:00 – 11:10: two photos, the second without a copy on the device.
 * - "bridge" at the Bridge, 12:00: one photo.
 * - "note" at 13:00: no place, no photos, a description.
 * - "lost" at 14:00: on the to-do list, one photo with no location.
 */
const templeDay = {
  schemaVersion: 1,
  trip: { id: "temple-day", name: "Temple day", homeZone: "Asia/Taipei" },
  places: [
    { id: "temple", lat: 25.033, lng: 121.5, name: "Temple", source: "search" },
    { id: "teahouse", lat: 25.05, lng: 121.55, name: "Teahouse", source: "search" },
    { id: "bridge", lat: 25.07, lng: 121.52, name: "Bridge", source: "search" },
  ],
  logs: [
    log("visit", 0, { placeId: "temple", description: "Bells at noon." }),
    log("tea", 60, { placeId: "teahouse" }),
    log("bridge", 120, { placeId: "bridge" }),
    log("note", 180, { description: "Lunch somewhere" }),
    log("lost", 240, { todo: ["no-place"] }),
  ],
  photos: [
    photo("v1", "visit", 0, { coords: { kind: "absent" }, estimated: "neighbours" }),
    photo("v2", "visit", 10),
    photo("v3", "visit", 20),
    photo("t1", "tea", 60),
    photo("t2", "tea", 70),
    photo("b1", "bridge", 120),
    photo("l1", "lost", 240, { coords: { kind: "absent" } }),
  ],
};
// t2 has no copy: a photo whose copy did not load.
const templeCopies = { v1: "gps-and-zone.jpg", v2: "large.jpg", v3: "rotated.jpg", t1: "gps-and-zone.jpg", b1: "rotated.jpg", l1: "gps-and-zone.jpg" };
const openTempleDay = (page: Page) => storeTrip(page, templeDay, templeCopies);

/** Whether focus is inside `where`. */
const holdsFocus = (where: Locator) => where.evaluate((el) => el.contains(document.activeElement));

// ---- Cards ("Layout", "On a desktop").

test("lays the list over about two fifths of the window and the map over the rest", async ({ page }) => {
  await page.goto("/?demo");
  const [listBox, mapBox] = [await list(page).boundingBox(), await mapArea(page).boundingBox()];
  if (!listBox || !mapBox) throw new Error("list or map is not rendered");
  const width = page.viewportSize()?.width ?? 0;
  expect(listBox.width / width).toBeGreaterThan(0.35);
  expect(listBox.width / width).toBeLessThan(0.45);
  expect(Math.abs(mapBox.x - (listBox.x + listBox.width))).toBeLessThan(2);
  expect(Math.abs(mapBox.x + mapBox.width - width)).toBeLessThan(2);
});

test("shows each log as a card with its title, time, marks, description and photos", async ({ page }) => {
  await openTempleDay(page);

  const visit = logById(page, "visit");
  await expect(titleButton(visit, "Temple")).toBeVisible();
  await expect(visit).toContainText("10:00 – 10:20");
  await expect(visit).toContainText("3 photos");
  await expect(visit).toContainText("1 of 3 estimated");
  await expect(visit).toContainText("Bells at noon.");
  await expect(mainPhoto(visit)).toBeVisible();
  await expect(thumbnails(visit)).toHaveCount(3);

  const lost = logById(page, "lost");
  await expect(lost).toContainText("To do");
  await expect(lost).toContainText("14:00");
  await expect(logById(page, "note")).toContainText("Lunch somewhere");
  // Nothing is opened to see any of it.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("desktop-cards.png"), animations: "disabled" });
});

test("shows a log's date shift on its card", async ({ page }) => {
  await page.goto("/?demo");
  await expect(logById(page, "arrive")).toContainText("Wed 21 Oct · -1");
  await expect(logById(page, "arrive")).toContainText("4 photos");
});

test("starts each card on its cover photo, with its own time and position", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");

  // The first photo was estimated, so the cover is the second.
  await expect(visit).toContainText("10:10 · 2 / 3");
  await expect(mainPhoto(visit)).toHaveAccessibleName(/^Photo 2 of 3, 10:10/);
  expect(await isMarkedShown(button(visit, "Show photo 2, 10:10"))).toBe(true);
  expect(await isMarkedShown(button(visit, "Show photo 1, 10:00, estimated"))).toBe(false);
});

test("shows the photo of a clicked thumbnail, with its time and position", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await expect(visit).toContainText("10:10 · 2 / 3");
  // Photos fill in after the trip shows (timeline.md, "Photos at both sizes").
  await expect.poll(() => shownImage(visit)).toMatch(/^blob:/);
  const before = await shownImage(visit);

  await button(visit, "Show photo 3, 10:20").click();

  await expect(visit).toContainText("10:20 · 3 / 3");
  await expect(mainPhoto(visit)).toHaveAccessibleName(/^Photo 3 of 3, 10:20/);
  await expect.poll(() => shownImage(visit)).toMatch(/^blob:/);
  expect(await shownImage(visit)).not.toBe(before);
  expect(await isMarkedShown(button(visit, "Show photo 3, 10:20"))).toBe(true);
  expect(await isMarkedShown(button(visit, "Show photo 2, 10:10"))).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("moves through the photos with previous and next, hiding each at its end", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await expect(visit).toContainText("10:10 · 2 / 3");
  await expect(previous(visit)).toBeVisible();
  await expect(next(visit)).toBeVisible();

  await next(visit).click();
  await expect(visit).toContainText("10:20 · 3 / 3");
  await expect(next(visit)).toBeHidden();
  await expect(previous(visit)).toBeVisible();

  await previous(visit).click();
  await expect(visit).toContainText("10:10 · 2 / 3");
  await previous(visit).click();
  await expect(visit).toContainText("10:00 · 1 / 3");
  await expect(previous(visit)).toBeHidden();
  await expect(next(visit)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("shows a one-photo log's photo with no thumbnails or arrows", async ({ page }) => {
  await openTempleDay(page);
  const bridge = logById(page, "bridge");

  await expect(mainPhoto(bridge)).toBeVisible();
  await expect(mainPhoto(bridge)).toHaveAccessibleName(/^Photo 1 of 1, 12:00/);
  await expect(thumbnails(bridge)).toHaveCount(0);
  await expect(previous(bridge)).toHaveCount(0);
  await expect(next(bridge)).toHaveCount(0);
});

test("shows no photo area on a log without photos", async ({ page }) => {
  await openTempleDay(page);
  const note = logById(page, "note");

  await expect(note).toContainText("13:00");
  await expect(note.locator("img")).toHaveCount(0);
  await expect(thumbnails(note)).toHaveCount(0);
  await expect(previous(note)).toHaveCount(0);
  await expect(next(note)).toHaveCount(0);
  await expect(note).not.toContainText(/\d \/ \d/);
});

// "A photo whose copy did not load shows a plain tile saying so and still counts."
test("shows a photo whose copy did not load as a tile that still counts", async ({ page }) => {
  await openTempleDay(page);
  const tea = logById(page, "tea");
  await expect(tea).toContainText("2 photos");
  // The cover is the photo that loaded.
  await expect(tea).toContainText("11:00 · 1 / 2");
  await expect(notLoaded(tea)).toHaveCount(0);

  await button(tea, "Show photo 2, 11:10").click();

  await expect(tea).toContainText("11:10 · 2 / 2");
  await expect(notLoaded(tea).first()).toBeVisible();
  await expect(thumbnails(tea)).toHaveCount(2);
});

test("shows a photo whose copy did not load as a tile in the viewer too", async ({ page }) => {
  await openTempleDay(page);
  const tea = logById(page, "tea");
  await mainPhoto(tea).click();
  const shown = viewer(page, "Teahouse");
  await expect(shown).toContainText("1 / 2");

  await next(shown).click();

  await expect(shown).toContainText("11:10");
  await expect(shown).toContainText("2 / 2");
  await expect(notLoaded(shown).first()).toBeVisible();
});

// "The card's title is a button that makes the log current, and a click anywhere on the card
// outside its photo controls does too." timeline.md, "Following the map"; map.md, "Map and
// timeline together": the map pans to the current log's place.
test("makes a clicked card current and pans the map to its pin", async ({ page }) => {
  // Zooming in notch by notch takes a while.
  test.slow();
  await page.goto("/?demo");
  await expect(logById(page, "nara")).toHaveAttribute("aria-current", "true");
  // Zoomed in on Nara until Uji, 23 km north, is out of view.
  await zoomInAt(page, "Nara Park", async () => !(await inView(page, "Uji")) && (await apart(page, "Nara Park", "Uji")) > 600);

  await logById(page, "uji").getByText("Old wooden house above the river.").click();

  await expect(logById(page, "uji")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "nara")).not.toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Nara Park")).not.toHaveAttribute("aria-current", "location");
  await expectInView(page, "Uji");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("makes a card current from the keyboard with its title", async ({ page }) => {
  await page.goto("/?demo");

  await titleButton(logById(page, "waimea"), "Waimea Bay").focus();
  await page.keyboard.press("Enter");
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");

  await titleButton(logById(page, "kasuga"), "Kasuga-taisha").focus();
  await page.keyboard.press("Space");
  await expect(logById(page, "kasuga")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "waimea")).not.toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Kasuga-taisha")).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// "On a desktop ... scrolling the list does not change the current log."
test("keeps the current card when the list is scrolled", async ({ page }) => {
  await page.goto("/?demo");
  await titleButton(logById(page, "uji"), "Uji").click();
  await expect(logById(page, "uji")).toHaveAttribute("aria-current", "true");

  await list(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(500);

  await expect(logById(page, "uji")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Uji")).toHaveAttribute("aria-current", "location");
  await expect(page.locator('[data-log-id][aria-current="true"]')).toHaveCount(1);
});

// ---- The photo viewer.

// photo-import.md, "Choosing photos": a drop does nothing while the photo viewer is open, and the
// browser still never gets it.
test("ignores a file dropped while the photo viewer is open", async ({ page }) => {
  await openTempleDay(page);
  await mainPhoto(logById(page, "visit")).click();
  const shown = viewer(page, "Temple");
  await expect(shown).toBeVisible();

  const cancelled = await dropFiles(page, shown, ["gps-and-zone.jpg"]);

  expect(cancelled).toEqual({ over: true, drop: true });
  await expect(dropOverlay(page)).toBeHidden();
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toHaveCount(0);
  await expect(shown).toBeVisible();
});

test("opens the viewer on the card's photo, with the log's title, day, date, time and position", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await expect(visit).toContainText("10:10 · 2 / 3");

  await mainPhoto(visit).click();

  const shown = viewer(page, "Temple");
  await expect(shown).toBeVisible();
  await expect(shown).toHaveAttribute("aria-modal", "true");
  await expect(shown).toContainText("Day 1 · Thu 1 Oct");
  await expect(shown).toContainText("10:10");
  await expect(shown).toContainText("2 / 3");
  await expect(shown.getByRole("img", { name: /^Photo 2 of 3, 10:10/ })).toBeVisible();
  // It covers the map and the timeline.
  const box = await shown.boundingBox();
  const size = page.viewportSize();
  expect(box && size && box.width >= size.width - 1 && box.height >= size.height - 1).toBe(true);
  await page.screenshot({ path: test.info().outputPath("photo-viewer.png"), animations: "disabled" });
});

// The demo's Honolulu arrival is in Day 3 but on its own date, the day before ("-1").
test("dates the viewer with the log's own date across the date line", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.getByRole("region", { name: "Day 3", exact: true }).locator('[data-log-id="arrive"]')).toHaveCount(1);

  await mainPhoto(logById(page, "arrive")).click();

  const shown = viewer(page, "Honolulu Airport");
  // Its date shift is marked, as on the card ("with its date shift").
  await expect(shown).toContainText(/Day 3 · Wed 21 Oct\s*·?\s*-1/);
  await expect(shown).toContainText("23:00");
  await expect(shown).toContainText("1 / 4");
});

test("moves through the photos in the viewer with its buttons and the arrow keys, and the card follows", async ({ page }) => {
  await page.goto("/?demo");
  const arrive = logById(page, "arrive");
  await mainPhoto(arrive).click();
  const shown = viewer(page, "Honolulu Airport");
  await expect(shown).toContainText("1 / 4");

  await next(shown).click();
  await expect(shown).toContainText("2 / 4");
  await page.keyboard.press("ArrowRight");
  await expect(shown).toContainText("3 / 4");
  await page.keyboard.press("ArrowLeft");
  await expect(shown).toContainText("2 / 4");
  await next(shown).click();
  await expect(shown).toContainText("3 / 4");
  await previous(shown).click();
  await expect(shown).toContainText("2 / 4");

  await button(shown, "Close").click();
  await expect(shown).toHaveCount(0);
  await expect(arrive).toContainText("23:00 · 2 / 4");
  await expect(mainPhoto(arrive)).toHaveAccessibleName(/^Photo 2 of 4, 23:00/);
});

test("closes the viewer with Escape or Close, returning focus to the card's title", async ({ page }) => {
  await page.goto("/?demo");
  const arrive = logById(page, "arrive");

  await mainPhoto(arrive).click();
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(titleButton(arrive, "Honolulu Airport")).toBeFocused();

  await mainPhoto(arrive).click();
  await button(viewer(page, "Honolulu Airport"), "Close").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(titleButton(arrive, "Honolulu Airport")).toBeFocused();
});

test("keeps focus inside the viewer while it is open", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  const shown = viewer(page, "Honolulu Airport");
  await expect(shown).toBeVisible();
  await expect.poll(() => holdsFocus(shown)).toBe(true);

  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await holdsFocus(shown), `after Tab ${String(i + 1)}`).toBe(true);
  }
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await holdsFocus(shown), `after Shift+Tab ${String(i + 1)}`).toBe(true);
  }
});

// "Arrow keys handled only by the viewer."
test("leaves cards alone when the arrow keys are pressed with no viewer open", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await titleButton(visit, "Temple").click();
  await expect(visit).toContainText("10:10 · 2 / 3");

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");

  await expect(visit).toContainText("10:10 · 2 / 3");
  await expect(logById(page, "tea")).toContainText("11:00 · 1 / 2");
  await expect(visit).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// ---- Marks (spec/features/photo-import.md, "Marks in the timeline").

test("marks the estimated photo in the thumbnails and explains its Estimated tag on request", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await expect(button(visit, /^Show photo \d+, \d\d:\d\d, estimated$/)).toHaveCount(1);
  // The cover was placed from its own coordinates: no tag.
  await expect(button(visit, "Estimated")).toHaveCount(0);

  await button(visit, "Show photo 1, 10:00, estimated").click();

  await expect(visit).toContainText("10:00 · 1 / 3");
  const tag = button(visit, "Estimated");
  await expect(tag).toBeVisible();
  const why = visit.getByText(/^This photo had no location\./);
  await expect(why).toHaveCount(0);
  await tag.click();
  await expect(why).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// "The to-do list takes the list's place, at the same width."
test("opens the to-do list in the list's place, at the same width", async ({ page }) => {
  await openTempleDay(page);
  const listBox = await list(page).boundingBox();
  if (!listBox) throw new Error("the list is not rendered");

  await page.getByRole("button", { name: /^To do · / }).click();

  const todo = page.getByRole("heading", { name: "To do", exact: true }).locator("xpath=ancestor::*[.//button[@aria-label='Back to the trip' or normalize-space()='Back to the trip']][1]");
  await expect(todo).toBeVisible();
  const todoBox = await todo.boundingBox();
  if (!todoBox) throw new Error("the to-do list is not rendered");
  expect(Math.abs(todoBox.x - listBox.x)).toBeLessThan(2);
  expect(Math.abs(todoBox.width - listBox.width)).toBeLessThan(2);
  await expect(mapArea(page)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("todo-desktop.png"), animations: "disabled" });
});

// ---- Loading ("Performance" in the plan: photos load as their cards come near the view).

test("does not load the photos of cards far down the list until they come near", async ({ page }) => {
  const n = 40;
  const many = {
    schemaVersion: 1,
    trip: { id: "long-day", name: "Long day", homeZone: "Asia/Taipei" },
    places: [{ id: "street", lat: 25.033, lng: 121.5, name: "Street", source: "search" }],
    logs: Array.from({ length: n }, (_, i) => log(`stop${String(i)}`, i * 10, { placeId: "street", description: "Another shop along the street." })),
    photos: Array.from({ length: n }, (_, i) => photo(`s${String(i)}`, `stop${String(i)}`, i * 10)),
  };
  await storeTrip(page, many, Object.fromEntries(many.photos.map((p) => [p.id, "gps-and-zone.jpg"])));

  const loadedWidth = (id: string) => mainPhoto(logById(page, id)).evaluate((img) => (img as HTMLImageElement).naturalWidth);
  await expect.poll(() => loadedWidth("stop0")).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await loadedWidth(`stop${String(n - 1)}`)).toBe(0);

  await logById(page, `stop${String(n - 1)}`).scrollIntoViewIfNeeded();
  await expect.poll(() => loadedWidth(`stop${String(n - 1)}`)).toBeGreaterThan(0);
});

// ---- Crossing the width ("Layout": which arrangement is shown is decided by the window's width).

test("shows the phone's row with nothing broken when the window narrows with a card current", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?demo");
  await titleButton(logById(page, "waimea"), "Waimea Bay").click();
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");

  await page.setViewportSize({ width: 412, height: 839 });

  // The cards lie side by side in a row.
  await expect.poll(async () => {
    const [a, b] = [await logById(page, "nara").boundingBox(), await logById(page, "kasuga").boundingBox()];
    return !!a && !!b && Math.abs(a.y - b.y) < 2 && b.x > a.x;
  }).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // A phone card opens its sheet.
  await logById(page, "uji").click();
  await expect(page.getByRole("dialog", { name: "Uji" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("keeps the viewer open when the window narrows to a phone's width", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();

  await page.setViewportSize({ width: 412, height: 839 });

  await expect(viewer(page, "Honolulu Airport")).toBeVisible();
  await expect(viewer(page, "Honolulu Airport")).toContainText("1 / 4");
});

test("closes an open phone sheet when the window widens, keeping its log current", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto("/?demo");
  await logById(page, "waimea").click();
  await expect(page.getByRole("dialog", { name: "Waimea Bay" })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
});

// ---- Gaps found by the coverage audit.

// "Each log is a card ... the current card is outlined in its day's color." Uji is Day 2's first
// log, whose color is the second of the palette (#ea580c).
test("outlines the current card in its day's color", async ({ page }) => {
  await page.goto("/?demo");
  const uji = logById(page, "uji");
  await titleButton(uji, "Uji").click();

  await expect(uji).toHaveAttribute("aria-current", "true");
  await expect(uji).toHaveCSS("outline-color", "rgb(234, 88, 12)");
  expect(await uji.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
});

// "The card's title is a button that makes the log current, and a click anywhere on the card
// outside its photo controls does too": the photo controls themselves do not.
test("leaves a card not current when its thumbnails, arrows or main photo are clicked", async ({ page }) => {
  await openTempleDay(page);
  const tea = logById(page, "tea");
  await expect(logById(page, "visit")).toHaveAttribute("aria-current", "true");

  await button(tea, "Show photo 2, 11:10").click();
  await expect(tea).toContainText("11:10 · 2 / 2");
  await previous(tea).click();
  await expect(tea).toContainText("11:00 · 1 / 2");
  await next(tea).click();
  await previous(tea).click();
  await mainPhoto(tea).click();
  await expect(viewer(page, "Teahouse")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(tea).not.toHaveAttribute("aria-current", "true");
  await expect(logById(page, "visit")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Teahouse")).not.toHaveAttribute("aria-current", "location");
});

// "about two fifths of the window and kept within a readable width"
test("keeps the list within its readable width on a very wide window", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await page.goto("/?demo");
  const [listBox, mapBox] = [await list(page).boundingBox(), await mapArea(page).boundingBox()];
  if (!listBox || !mapBox) throw new Error("list or map is not rendered");

  expect(listBox.width).toBeLessThan(2400 * 0.35);
  expect(listBox.width).toBeGreaterThan(320);
  expect(Math.abs(mapBox.x - (listBox.x + listBox.width))).toBeLessThan(2);
  expect(Math.abs(mapBox.x + mapBox.width - 2400)).toBeLessThan(2);
});

// "A row longer than the card scrolls sideways."
test("scrolls a row of thumbnails longer than the card sideways", async ({ page }) => {
  const n = 14;
  const many = {
    schemaVersion: 1,
    trip: { id: "busy-stop", name: "Busy stop", homeZone: "Asia/Taipei" },
    places: [{ id: "market", lat: 25.033, lng: 121.5, name: "Market", source: "search" }],
    logs: [log("market", 0, { placeId: "market" })],
    photos: Array.from({ length: n }, (_, i) => photo(`m${String(i)}`, "market", i)),
  };
  await storeTrip(page, many, Object.fromEntries(many.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  const card = logById(page, "market");
  await expect(thumbnails(card)).toHaveCount(n);

  const row = thumbnails(card).first().locator("xpath=..");
  const [scrollWidth, clientWidth] = await row.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  expect((await row.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual((await card.boundingBox())?.width ?? 0);
  await row.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await expect(button(card, `Show photo ${String(n)}, 10:${String(n - 1)}`)).toBeInViewport();
});

// "Previous and next ... are hidden at the first and the last", in the viewer too; focus stays
// inside it when the pressed button hides.
test("hides the viewer's previous and next at the ends, keeping focus inside", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  const shown = viewer(page, "Honolulu Airport");
  await expect(shown).toContainText("1 / 4");
  await expect(previous(shown)).toHaveCount(0);
  await expect(next(shown)).toBeVisible();

  for (const at of ["2 / 4", "3 / 4", "4 / 4"]) {
    await next(shown).click();
    await expect(shown).toContainText(at);
  }
  await expect(next(shown)).toHaveCount(0);
  await expect(previous(shown)).toBeVisible();
  // Focus was on Next, which hid at the last photo.
  await expect.poll(() => holdsFocus(shown)).toBe(true);
  await page.keyboard.press("Tab");
  expect(await holdsFocus(shown)).toBe(true);

  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(shown).toContainText("1 / 4");
  await expect(previous(shown)).toHaveCount(0);
  await expect(next(shown)).toBeVisible();
});

test("keeps focus inside the viewer when the pressed previous hides at the first photo", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  const shown = viewer(page, "Honolulu Airport");
  await next(shown).click();
  await expect(shown).toContainText("2 / 4");

  await previous(shown).click();

  await expect(shown).toContainText("1 / 4");
  await expect(previous(shown)).toHaveCount(0);
  await expect.poll(() => holdsFocus(shown)).toBe(true);
  await page.keyboard.press("Tab");
  expect(await holdsFocus(shown)).toBe(true);
});

// spec/features/photo-import.md, "Marks in the timeline": the shown photo carries the "Estimated"
// tag, in the viewer as on the card.
test("shows the Estimated tag on an estimated photo in the viewer and explains it", async ({ page }) => {
  await openTempleDay(page);
  const visit = logById(page, "visit");
  await mainPhoto(visit).click();
  const shown = viewer(page, "Temple");
  await expect(shown).toContainText("2 / 3");
  await expect(button(shown, "Estimated")).toHaveCount(0);

  await previous(shown).click();

  await expect(shown).toContainText("10:00 · 1 / 3");
  const tag = button(shown, "Estimated");
  await expect(tag).toBeVisible();
  const why = shown.getByText(/^This photo had no location\./);
  await expect(why).toHaveCount(0);
  await tag.click();
  await expect(why).toBeVisible();
  await expect(shown).toBeVisible();
});

// "Notices stay above it."
test("keeps a notice raised while the viewer is open above it", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("photo decoder crashed");
    });
  });

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  const box = await notice.boundingBox();
  if (!box) throw new Error("the notice is not on screen");
  const onTop = await notice.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(onTop).toBe(true);
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();
});

// "returns focus to the card's title": after narrowing to a phone's row, the card itself.
test("returns focus to the phone card when the viewer is closed after narrowing", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();
  await page.setViewportSize({ width: 412, height: 839 });
  await expect(viewer(page, "Honolulu Airport")).toBeVisible();

  await page.keyboard.press("Escape");

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(logById(page, "arrive")).toBeFocused();
});

// "Close (Escape, or a click on the dark area around the photo, too)": the photo and the viewer's
// controls do not close it.
test("closes the viewer on a click on the dark area around the photo, not on the photo or its controls", async ({ page }) => {
  await page.goto("/?demo");
  const arrive = logById(page, "arrive");
  await mainPhoto(arrive).click();
  const shown = viewer(page, "Honolulu Airport");
  await expect(shown).toContainText("1 / 4");

  const photo = shown.getByRole("img", { name: /^Photo \d+ of 4/ });
  await photo.click();
  await next(shown).click();
  await expect(shown).toContainText("2 / 4");
  await previous(shown).click();
  await expect(shown).toContainText("1 / 4");
  await shown.getByRole("heading", { name: "Honolulu Airport" }).click();
  await shown.getByText(/Day 3 · Wed 21 Oct/).click();
  await expect(shown).toBeVisible();

  // Left of the photo, clear of the step button halfway down.
  const box = await photo.boundingBox();
  if (!box) throw new Error("the photo is not on screen");
  expect(box.x).toBeGreaterThan(80);
  await page.mouse.click(box.x / 2, box.y + 10);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(titleButton(arrive, "Honolulu Airport")).toBeFocused();
});

// The viewer shows the whole photo: a large one is shrunk to fit inside the window, with dark area
// left around it to click.
test("fits a large photo inside the viewer", async ({ page }) => {
  await openTempleDay(page);
  await mainPhoto(logById(page, "visit")).click();
  const shown = viewer(page, "Temple");
  const photo = shown.getByRole("img", { name: /^Photo 2 of 3/ });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(1280);

  const box = await photo.boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("the photo is not on screen");
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  // Its own shape, not stretched to the space.
  const ratio = await photo.evaluate((img) => (img as HTMLImageElement).naturalWidth / (img as HTMLImageElement).naturalHeight);
  expect(Math.abs(box.width / box.height - ratio)).toBeLessThan(0.02);
});

// "Touch gestures are the phone's": the desktop's viewer keeps its title, day and date, and its
// previous and next, which the phone's viewer leaves out.
test("keeps the desktop viewer's title, date, and previous and next", async ({ page }) => {
  await page.goto("/?demo");
  await mainPhoto(logById(page, "arrive")).click();
  const shown = viewer(page, "Honolulu Airport");
  await next(shown).click();
  await expect(shown).toContainText("2 / 4");

  const heading = shown.getByRole("heading", { name: "Honolulu Airport", exact: true });
  await expect(heading).toBeVisible();
  expect((await heading.boundingBox())?.width ?? 0).toBeGreaterThan(20);
  await expect(shown).toContainText(/Day 3 · Wed 21 Oct/);
  await expect(previous(shown)).toBeVisible();
  await expect(next(shown)).toBeVisible();
  await expect(shown).not.toHaveClass(/\bphone\b/);
});

// "Touch gestures are the phone's: a desktop's viewer moves with its buttons, the arrow keys and
// its thumbnails' card." A touch screen at a desktop's width does not swipe it.
test.describe("on a desktop with a touch screen", () => {
  test.use({ hasTouch: true });

  test("does not change or close the viewer's photo for a swipe", async ({ page }) => {
    await page.goto("/?demo");
    await mainPhoto(logById(page, "arrive")).click();
    const shown = viewer(page, "Honolulu Airport");
    await expect(shown).toContainText("1 / 4");
    const photo = await shown.getByRole("img", { name: /^Photo 1 of 4/ }).boundingBox();
    if (!photo) throw new Error("the viewer's photo is not on screen");
    const c = { x: photo.x + photo.width / 2, y: photo.y + photo.height / 2 };

    await swipe(page, { x: c.x + 150, y: c.y }, { x: c.x - 150, y: c.y }, { steps: 12, ms: 200 });
    await swipe(page, { x: c.x, y: c.y - 100 }, { x: c.x, y: c.y + 150 }, { steps: 12, ms: 200 });

    await page.waitForTimeout(400);
    await expect(shown).toBeVisible();
    await expect(shown).toContainText("1 / 4");
    await expect(next(shown)).toBeVisible();
  });
});
