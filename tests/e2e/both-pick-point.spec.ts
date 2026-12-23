import { expect, test, type Locator, type Page } from "@playwright/test";
import { addButton, answerSearches, kiyomizu, kyotoAndTokyo, openAddPlace, panel, pasteIntoField, placeField, preview, searchAndPick } from "./add-place-helpers";
import {
  descriptionField, editTrip, formPlace, noPlace, onPhone, openEdit, openEditTrip, openTodo, pickBar, pickCancel, pickPoint, pickingBar, placeButton, save, saved, savedLog,
  surface, todoHeading, useThisPlace, useThisPoint, type EditTrip,
} from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { apart, bareMapPoint, centre, mapArea, openStoredTrip, pin, settledCentre, zoomInAt } from "./map-helpers";
import { answerWhatIsAt, arashiyamaUdon, coordinates, dragBy, mapMenuItem, nameInput, openMapMenuAt, shot, startPicking, tapAt, whatIsAtCalls, type Point } from "./pick-helpers";

// Picking a point: spec/features/map.md, "Picking a point" (the tapped point shows as the red pin
// before it is used), with "Adding a place on the map" ("From the panel", "From the map") and
// "Moving the preview"; spec/features/timeline.md, "Editing a log" (Place, Move: "the pin showing
// the tapped point until 'Use this point'"); spec/features/photo-import.md, "Dealing with the to-do
// list" ("Give it a place": using the picked point saves). edit-helpers.ts says what the picking
// bar offers, by role and name.
//
// The form and the to-do list use edit-helpers.ts's editTrip, a day in Taipei; "Add a place" uses
// add-place-helpers.ts's Kyoto and Tokyo trip, as both-pick-place.spec.ts does.
test.use({ timezoneId: "Asia/Taipei" });

const garden = "Garden, 2 visits";
const temple = "Temple, 2 visits";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point the bar shows, as numbers; undefined while it shows none. */
async function barPoint(page: Page): Promise<{ lat: number; lng: number } | undefined> {
  if ((await pickingBar(page).count()) === 0) return undefined;
  const match = /(-?\d{1,2}\.\d+), (-?\d{1,3}\.\d+)/.exec(await pickingBar(page).innerText());
  return match ? { lat: Number(match[1]), lng: Number(match[2]) } : undefined;
}

/** The bar's point, once it shows one. */
async function shownPoint(page: Page): Promise<{ lat: number; lng: number }> {
  await expect(pickingBar(page)).toContainText(coordinates);
  const point = await barPoint(page);
  if (!point) throw new Error("the bar shows no coordinates");
  return point;
}

/**
 * Whether the red pin marks `at`: its tip is on the point, so the pin sits just above it. Within
 * 40 pixels of its middle, well under the 100 pixels between the points the tests tap.
 */
const pinNear = async (page: Page, at: Point) => distance(await centre(preview(page)), at) < 40;

async function expectPinAt(page: Page, at: Point, message = "the red pin is at the tapped point"): Promise<void> {
  await expect(preview(page)).toBeVisible();
  await expect.poll(() => pinNear(page, at), { message }).toBe(true);
}

/** A bare point of the map, no pin, button or card on it, at least `min` pixels from each of `others`. */
async function bareAwayFrom(page: Page, others: Point[], min = 100): Promise<Point> {
  const map = await mapArea(page).boundingBox();
  if (!map) throw new Error("the map is not rendered");
  for (let fy = 0.3; fy <= 0.85; fy += 0.05) {
    for (let fx = 0.15; fx <= 0.85; fx += 0.05) {
      const point = { x: map.x + map.width * fx, y: map.y + map.height * fy };
      if (others.some((o) => distance(o, point) < min)) continue;
      const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, point);
      if (bare) return point;
    }
  }
  throw new Error("no bare spot of the map far enough from the others");
}

/** Whether the red pin is what a tap at its middle reaches: nothing, the bar included, covers it. */
const pinUncovered = (page: Page) =>
  preview(page).evaluate((el) => {
    const b = el.getBoundingClientRect();
    const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return top !== null && (top === el || el.contains(top));
  });

/** Opens the log's form and starts picking from its Move, once the drawn map offers it. */
async function pickForForm(page: Page, logId = "burst", title = "Note"): Promise<Locator> {
  const form = await openEdit(page, logId, title);
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  // On a phone the sheet has just stepped aside and the map is still growing to fill the screen.
  await settledCentre(pin(page, temple));
  return form;
}

const giveItAPlace = (page: Page, hhmm: string) =>
  noPlace(page).getByRole("listitem").filter({ hasText: hhmm }).getByRole("button", { name: "Give it a place", exact: true });

/** Opens the to-do list and starts picking a point for the 15:20 row with no place. */
async function pickForRow(page: Page): Promise<void> {
  await openTodo(page);
  await giveItAPlace(page, "15:20").click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  // On a phone the list has just stepped aside and the map is still growing to fill the screen.
  await settledCentre(pin(page, temple));
}

/** Nothing was saved: the trip in storage is still the one the test wrote. */
async function expectNothingSaved(page: Page, trip: EditTrip = editTrip): Promise<void> {
  // Long enough for a save that was going to happen to have been written.
  await page.waitForTimeout(500);
  expect(await saved(page)).toEqual(trip);
}

/** The place made since the trip was written, read from storage. */
async function madePlace(page: Page) {
  await expect.poll(async () => (await saved(page)).places.length, { message: "the new place is saved" }).toBe(editTrip.places.length + 1);
  return (await saved(page)).places.find((p) => !editTrip.places.some((q) => q.id === p.id));
}

// ---- The edit form's Move

test("a tap shows the red pin at the tapped point and the bar its coordinates; the form is unchanged until Use this point", async ({ page }) => {
  await openEditTrip(page);
  const form = await pickForForm(page);
  const at = await bareMapPoint(page);

  await tapAt(page, at);

  await expectPinAt(page, at);
  await expect(pickingBar(page)).toContainText(coordinates);
  await expect(useThisPoint(page)).toBeVisible();
  await expect(pickCancel(page)).toBeVisible();
  // Still picking: on a phone the sheet stays hidden, so the pin can be seen; on a desktop the form
  // beside the map has not taken the point.
  if (onPhone()) await expect(surface(page, "burst", "Note")).toBeHidden();
  else await expect(formPlace(form)).toContainText("No place");
  await shot(page, "pick-point-form.png");

  const shown = await shownPoint(page);
  await useThisPoint(page).click();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText(coordinates);
  await save(form);
  const made = await madePlace(page);
  expect(made?.lat).toBeCloseTo(shown.lat, 4);
  expect(made?.lng).toBeCloseTo(shown.lng, 4);
  expect((await savedLog(page, "burst"))?.placeId).toBe(made?.id);
});

// "The bar's words are read out as they change."
test("the bar's point is in a polite live region, so it is read out", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  await tapAt(page, await bareMapPoint(page));

  const live = pickingBar(page).locator('[aria-live="polite"], [role="status"]').or(pickingBar(page).and(page.locator('[aria-live="polite"], [role="status"]')));
  await expect(live.filter({ hasText: coordinates }).first()).toBeVisible();
});

test("another tap moves the pin and the coordinates, and the map stays where it is", async ({ page }) => {
  await openEditTrip(page);
  const form = await pickForForm(page);
  const first = await bareMapPoint(page);
  await tapAt(page, first);
  await expectPinAt(page, first);
  const before = await shownPoint(page);
  const mapBefore = await settledCentre(pin(page, temple));
  const second = await bareAwayFrom(page, [first, await centre(preview(page))]);

  await tapAt(page, second);

  await expectPinAt(page, second, "the red pin moved to the second tap");
  await expect.poll(() => barPoint(page), { message: "the bar shows the new point" }).not.toEqual(before);
  // "Neither moves the map."
  const mapAfter = await settledCentre(pin(page, temple));
  expect(distance(mapAfter, mapBefore), "pixels the map moved").toBeLessThan(2);

  const shown = await shownPoint(page);
  await useThisPoint(page).click();
  await save(form);
  const made = await madePlace(page);
  expect(made?.lat).toBeCloseTo(shown.lat, 4);
  expect(made?.lng).toBeCloseTo(shown.lng, 4);
});

test("dragging the pin moves the point, and Use this point uses where it was dragged", async ({ page }) => {
  await openEditTrip(page);
  const form = await pickForForm(page);
  const at = await bareMapPoint(page);
  await tapAt(page, at);
  await expectPinAt(page, at);
  const before = await shownPoint(page);
  const mapBefore = await settledCentre(pin(page, temple));

  await dragBy(page, preview(page), 60, 0);

  await expect.poll(async () => (await barPoint(page))?.lng ?? 0, { message: "the bar follows the pin east" }).toBeGreaterThan(before.lng);
  await expectPinAt(page, { x: at.x + 60, y: at.y }, "the pin is where it was dropped");
  const mapAfter = await settledCentre(pin(page, temple));
  expect(distance(mapAfter, mapBefore), "pixels the map moved").toBeLessThan(2);

  const shown = await shownPoint(page);
  await useThisPoint(page).click();
  await save(form);
  const made = await madePlace(page);
  expect(made?.lat).toBeCloseTo(shown.lat, 4);
  expect(made?.lng).toBeCloseTo(shown.lng, 4);
});

test("a tap on the pin itself leaves it where it is", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  const at = await bareMapPoint(page);
  await tapAt(page, at);
  await expectPinAt(page, at);
  const shown = await shownPoint(page);
  const pinBefore = await settledCentre(preview(page));

  await tapAt(page, pinBefore);
  await page.waitForTimeout(500);

  expect(distance(await centre(preview(page)), pinBefore), "pixels the pin moved").toBeLessThan(2);
  expect(await barPoint(page)).toEqual(shown);
  await expect(useThisPoint(page)).toBeVisible();
});

// "A quick second tap moves the pin and does not zoom: the map's double-tap zoom is off while a
// point is being picked."
test("two quick taps move the pin and do not zoom the map", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  const first = await bareMapPoint(page);
  await tapAt(page, first);
  await expectPinAt(page, first);
  await settledCentre(pin(page, temple));
  const scale = await apart(page, temple, garden);
  const second = await bareAwayFrom(page, [first, await centre(preview(page))]);

  if (onPhone()) {
    await page.touchscreen.tap(second.x, second.y);
    await page.touchscreen.tap(second.x + 6, second.y);
  } else {
    await page.mouse.dblclick(second.x, second.y);
  }

  await expectPinAt(page, second, "the pin moved to the quick taps");
  await settledCentre(pin(page, temple));
  expect(Math.abs((await apart(page, temple, garden)) / scale - 1), "how much the map zoomed").toBeLessThan(0.02);
});

/**
 * Zooms in on the garden until a pixel is well under a metre, then taps a bare point just beside its
 * pin, so the point is within a few metres of the garden. Returns the point tapped.
 */
async function tapBesideGarden(page: Page): Promise<Point> {
  // The garden and the temple are 3.7 km apart: 6000 pixels makes a pixel about 0.6 m.
  await zoomInAt(page, garden, async () => (await apart(page, garden, temple)) > 6000);
  const g = await settledCentre(pin(page, garden));
  for (const [dx, dy] of [[-17, 17], [17, 17], [0, 25], [-25, 0], [25, 0], [-17, -17]] as const) {
    const at = { x: g.x + dx, y: g.y + dy };
    const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, at);
    if (bare) {
      await tapAt(page, at);
      return at;
    }
  }
  throw new Error("no bare spot just beside the garden's pin");
}

// "A point within a few meters of one of the trip's places that has a log is that place: the bar
// says 'At <name>' ... with 'Use this place'."
test("a tap a few metres from a place says At its name, and Use this place moves the log there", async ({ page }) => {
  // Zooming in that far by wheel takes a while.
  test.setTimeout(120_000);
  await openEditTrip(page);
  const form = await pickForForm(page);

  const at = await tapBesideGarden(page);

  await expectPinAt(page, at);
  await expect(pickingBar(page)).toContainText("At Garden");
  await expect(useThisPlace(page)).toBeVisible();
  await expect(useThisPoint(page)).toHaveCount(0);
  await useThisPlace(page).click();

  await expect(formPlace(form)).toContainText("Garden");
  await save(form);
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

// "A tap on a marker means that place. In the edit form and the to-do list it becomes the choice,
// shown by the pin on that place and 'At <name>' with 'Use this place'; it is not used before that."
test("a marker tapped while picking shows the pin on it and At its name, used only on Use this place", async ({ page }) => {
  await openEditTrip(page);
  const form = await pickForForm(page);
  const at = await settledCentre(pin(page, garden));

  await tapAt(page, at);

  await expectPinAt(page, at, "the red pin is on the garden");
  await expect(pickingBar(page)).toContainText("At Garden");
  await expect(useThisPlace(page)).toBeVisible();
  await shot(page, "pick-point-place.png");
  if (!onPhone()) await expect(formPlace(form)).toContainText("No place");
  await useThisPlace(page).click();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Garden");
  await save(form);
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

// "A later tap or drag replaces it."
test("after a marker, a tap on the map or a drag of the pin makes it a point again", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  const g = await settledCentre(pin(page, garden));
  await tapAt(page, g);
  await expect(pickingBar(page)).toContainText("At Garden");

  const away = await bareAwayFrom(page, [g]);
  await tapAt(page, away);
  await expectPinAt(page, away);
  await expect(pickingBar(page)).toContainText(coordinates);
  await expect(pickingBar(page)).not.toContainText("At Garden");
  await expect(useThisPoint(page)).toBeVisible();

  await tapAt(page, await settledCentre(pin(page, garden)));
  await expect(pickingBar(page)).toContainText("At Garden");
  await dragBy(page, preview(page), 80, 60);
  await expect(pickingBar(page)).toContainText(coordinates);
  await expect(pickingBar(page)).not.toContainText("At Garden");
  await expect(useThisPoint(page)).toBeVisible();
});

// "... or 'At the place at <coordinates>' for one with no name, with 'Use this place'."
test("a marker of a place with no name says At the place at its coordinates", async ({ page }) => {
  const unnamedGarden: EditTrip = {
    ...editTrip,
    places: editTrip.places.map((p) => (p.id === "garden" ? { id: p.id, lat: p.lat, lng: p.lng, source: p.source } : p)),
  };
  await openEditTrip(page, unnamedGarden);
  const form = await pickForForm(page);
  const gardenPin = mapArea(page).getByRole("button", { name: /^25\.06\d*, 121\.5/ });

  await tapAt(page, await settledCentre(gardenPin));

  await expect(pickingBar(page)).toContainText(new RegExp(`At the place at ${coordinates.source}`));
  await useThisPlace(page).click();
  await save(form);
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
});

// "Cancel, Escape and back stop picking and leave no pin and no change: the form ... comes back as it was."
for (const how of ["Cancel", "Escape"] as const) {
  test(`${how} after a tap leaves no pin and the form as it was`, async ({ page }) => {
    await openEditTrip(page);
    const form = await openEdit(page, "morning", "Temple");
    await descriptionField(form).fill("Typed before picking");
    await placeButton(form).click();
    await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
    await pickPoint(page).click();
    await tapAt(page, await bareMapPoint(page));
    await expect(useThisPoint(page)).toBeVisible();

    if (how === "Cancel") await pickCancel(page).click();
    else await page.keyboard.press("Escape");

    await expect(pickingBar(page)).toHaveCount(0);
    await expect(preview(page)).toHaveCount(0);
    await expect(formPlace(form)).toContainText("Temple");
    await expect(descriptionField(form)).toHaveValue("Typed before picking");
    await expectNothingSaved(page);
  });
}

const tripName = editTrip.trip.name;

/** Writes the trip and opens it from the trip list, so the page has a back step to take. */
async function openFromList(page: Page): Promise<void> {
  await openEditTrip(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(page.getByRole("heading", { name: tripName, exact: true })).toBeVisible();
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

test("back after a tap stops picking, leaving no pin and the form as it was", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Kept through back");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await tapAt(page, await bareMapPoint(page));
  await expect(useThisPoint(page)).toBeVisible();

  await page.goBack();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Temple");
  await expect(descriptionField(form)).toHaveValue("Kept through back");
  await expect(page.getByRole("heading", { name: tripName, exact: true })).toBeVisible();
  await expectNothingSaved(page);
});

// The bar, with the point, Use this point and Cancel, fits the screen, and the pin is not under it.
test("the bar with a point and its two buttons fits the screen, and the pin is not under it", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  await tapAt(page, await bareMapPoint(page));
  await expect(pickingBar(page)).toContainText(coordinates);

  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  for (const control of [pickingBar(page), useThisPoint(page), pickCancel(page)]) {
    const box = await control.boundingBox();
    expect(box, "on screen").not.toBeNull();
    if (!box) continue;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  }
  // The coordinates are shown whole, not cut off.
  const cut = await pickingBar(page).evaluate((bar) =>
    [bar, ...bar.querySelectorAll("*")].some((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible"));
  expect(cut, "nothing in the bar is cut off").toBe(false);
  await expect.poll(() => pinUncovered(page), { message: "the pin is not covered" }).toBe(true);
  await shot(page, "pick-point-bar.png");
});

// ---- The to-do list's "Give it a place"

// photo-import.md: "Choosing a place offered, or using the picked point, saves at once."
test("on the to-do list a tap shows the pin and saves nothing; Use this point saves the row there", async ({ page }) => {
  await openEditTrip(page);
  await pickForRow(page);
  const at = await bareMapPoint(page);

  await tapAt(page, at);

  await expectPinAt(page, at);
  await expect(pickingBar(page)).toContainText(coordinates);
  // On a phone the list stays hidden while the point is being picked.
  if (onPhone()) await expect(todoHeading(page)).toBeHidden();
  await shot(page, "pick-point-todo.png");
  await expectNothingSaved(page);

  const shown = await shownPoint(page);
  await useThisPoint(page).click();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
  const made = await madePlace(page);
  expect(made?.lat).toBeCloseTo(shown.lat, 4);
  expect(made?.lng).toBeCloseTo(shown.lng, 4);
  await expect.poll(async () => (await savedLog(page, "late"))?.placeId).toBe(made?.id);
});

test("on the to-do list a marker tapped saves nothing until Use this place", async ({ page }) => {
  await openEditTrip(page);
  await pickForRow(page);
  const at = await settledCentre(pin(page, garden));

  await tapAt(page, at);

  await expectPinAt(page, at, "the red pin is on the garden");
  await expect(pickingBar(page)).toContainText("At Garden");
  await expectNothingSaved(page);
  await useThisPlace(page).click();

  await expect(todoHeading(page)).toBeVisible();
  await expect.poll(async () => (await savedLog(page, "late"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

// photo-import.md: "A picked point within a few meters of one of the trip's places that has a log
// is that place, as in the edit form's Move."
test("on the to-do list a point a few metres from a place is that place", async ({ page }) => {
  test.setTimeout(120_000);
  await openEditTrip(page);
  await pickForRow(page);

  await tapBesideGarden(page);

  await expect(pickingBar(page)).toContainText("At Garden");
  await useThisPlace(page).click();
  await expect.poll(async () => (await savedLog(page, "late"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

for (const how of ["Cancel", "Escape", "back"] as const) {
  test(`on the to-do list ${how} after a tap leaves no pin, the list as it was and nothing saved`, async ({ page }) => {
    if (how === "back") await openFromList(page);
    else await openEditTrip(page);
    await pickForRow(page);
    await tapAt(page, await bareMapPoint(page));
    await expect(useThisPoint(page)).toBeVisible();

    if (how === "Cancel") await pickCancel(page).click();
    else if (how === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();

    await expect(pickingBar(page)).toHaveCount(0);
    await expect(preview(page)).toHaveCount(0);
    await expect(todoHeading(page)).toBeVisible();
    await expect(noPlace(page).getByRole("listitem")).toHaveCount(2);
    await expectNothingSaved(page);
  });
}

// ---- "Add a place": its confirm step is where a picked point is confirmed. "On that step a tap on
// the map moves the pin, as a drag does, once the point is the user's own: picked on the map (from
// the panel or 'Add a place here') or dragged. A search result's or pasted point's pin is not moved
// by a stray tap until it has been dragged."

test.describe("Add a place", () => {
  // As in both-pick-place.spec.ts: the device's clock in Los Angeles, the trip in Japan, the clock
  // standing still at 14:30 on 22 October 2026 in Japan (Day 1).
  test.use({ timezoneId: "America/Los_Angeles" });

  async function openTrip(page: Page): Promise<void> {
    await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
    await openStoredTrip(page, kyotoAndTokyo);
    await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
    await expect(pin(page, "Temple")).toBeVisible();
  }

  /** The coordinates the panel shows, as numbers. */
  async function panelPoint(page: Page): Promise<{ lat: number; lng: number } | undefined> {
    const match = /(-?\d{1,2}\.\d+), (-?\d{1,3}\.\d+)/.exec(await panel(page).innerText());
    return match ? { lat: Number(match[1]), lng: Number(match[2]) } : undefined;
  }

  /** Taps a bare point well away from the pin and checks the pin, the coordinates and "What is there" follow it. */
  async function expectTapMoves(page: Page): Promise<void> {
    const pinAt = await settledCentre(preview(page));
    const before = await panelPoint(page);
    const asked = (await whatIsAtCalls(page)).length;
    const at = await bareAwayFrom(page, [pinAt]);
    const mapBefore = await settledCentre(pin(page, "Tokyo Tower"));

    await tapAt(page, at);

    await expectPinAt(page, at, "the tap moved the pin");
    await expect.poll(() => panelPoint(page), { message: "the panel shows the new point" }).not.toEqual(before);
    // "What is there" is asked again, for the new point.
    await expect.poll(async () => (await whatIsAtCalls(page)).length, { message: "what is there was asked again" }).toBe(asked + 1);
    const shown = await panelPoint(page);
    const last = (await whatIsAtCalls(page)).at(-1);
    expect(last?.point.lat).toBeCloseTo(shown?.lat ?? NaN, 4);
    expect(last?.point.lng).toBeCloseTo(shown?.lng ?? NaN, 4);
    const mapAfter = await settledCentre(pin(page, "Tokyo Tower"));
    expect(distance(mapAfter, mapBefore), "pixels the map moved").toBeLessThan(2);
  }

  test("after Pick on the map, the tap shows the pin, and another tap moves it, keeping the name", async ({ page }) => {
    await openTrip(page);
    await answerWhatIsAt(page, arashiyamaUdon);
    await openAddPlace(page);
    await answerSearches(page, []);
    await placeField(page).fill("Ozuru udon");
    await expect(panel(page)).toContainText(/nothing found/i);
    await startPicking(page);
    const first = await bareMapPoint(page);

    await tapAt(page, first);
    await expectPinAt(page, first);
    await expect(nameInput(page)).toHaveValue("Ozuru udon");

    await expectTapMoves(page);
    await expect(nameInput(page)).toHaveValue("Ozuru udon");
    const shown = await panelPoint(page);
    await addButton(page).click();

    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await savedTrip(page)).tripJson.places.length).toBe(kyotoAndTokyo.places.length + 1);
    const place = (await savedTrip(page)).tripJson.places.find((p) => p.name === "Ozuru udon");
    expect(place?.lat).toBeCloseTo(shown?.lat ?? NaN, 4);
    expect(place?.lng).toBeCloseTo(shown?.lng ?? NaN, 4);
  });

  test("after Add a place here, a tap moves the pin", async ({ page }) => {
    await openTrip(page);
    await answerWhatIsAt(page, arashiyamaUdon);
    const at = await bareMapPoint(page);
    await expect(async () => {
      await openMapMenuAt(page, at, onPhone() ? "long press" : "right-click");
      await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await mapMenuItem(page).click();
    await expectPinAt(page, at);

    await expectTapMoves(page);
  });

  test("two quick taps on the confirm step move the pin and do not zoom the map", async ({ page }) => {
    await openTrip(page);
    await openAddPlace(page);
    await startPicking(page);
    const first = await bareMapPoint(page);
    await tapAt(page, first);
    await expectPinAt(page, first);
    await settledCentre(pin(page, "Temple"));
    const scale = await apart(page, "Temple", "Tokyo Tower");
    const second = await bareAwayFrom(page, [first, await centre(preview(page))]);

    if (onPhone()) {
      await page.touchscreen.tap(second.x, second.y);
      await page.touchscreen.tap(second.x + 6, second.y);
    } else {
      await page.mouse.dblclick(second.x, second.y);
    }

    await expectPinAt(page, second, "the pin moved to the quick taps");
    await settledCentre(pin(page, "Temple"));
    expect(Math.abs((await apart(page, "Temple", "Tokyo Tower")) / scale - 1), "how much the map zoomed").toBeLessThan(0.02);
  });

  for (const what of ["a search result", "pasted coordinates"] as const) {
    test(`the pin of ${what} is not moved by a tap until it has been dragged`, async ({ page }) => {
      await openTrip(page);
      await answerWhatIsAt(page, arashiyamaUdon);
      await openAddPlace(page);
      if (what === "a search result") {
        await answerSearches(page, [kiyomizu]);
        await searchAndPick(page, "清水寺", "京都市");
        await expect(panel(page)).toContainText("音羽道, 京都市, 日本");
      } else {
        await pasteIntoField(page, "34.9671, 135.7727");
      }
      await expect(preview(page)).toBeVisible();
      const pinAt = await settledCentre(preview(page));
      const shown = await panelPoint(page);

      await tapAt(page, await bareAwayFrom(page, [pinAt]));
      await page.waitForTimeout(500);

      expect(distance(await centre(preview(page)), pinAt), "pixels the pin moved").toBeLessThan(2);
      expect(await panelPoint(page)).toEqual(shown);
      if (what === "a search result") await expect(panel(page)).toContainText("音羽道, 京都市, 日本");
      expect(await whatIsAtCalls(page)).toEqual([]);

      // Once dragged, the point is the user's own, and a tap moves it.
      await dragBy(page, preview(page), 50, -30);
      await expect.poll(async () => (await whatIsAtCalls(page)).length).toBe(1);
      await expectTapMoves(page);
    });
  }
});

// The bar keeps its size once a point is tapped, so a point tapped just below it is not then hidden
// under it (the user's report: a tap that leaves no visible mark).
test("a point tapped just below the bar stays in sight once the bar shows it", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  const before = await pickingBar(page).boundingBox();
  if (!before) throw new Error("no bar");
  const y = before.y + before.height + 14;
  // A bare spot of the map along that line, well clear of any pin.
  const below = await page.evaluate(({ from, to, y }) => {
    const pins = [...document.querySelectorAll(".marker")].map((m) => m.getBoundingClientRect());
    for (let x = from; x <= to; x += 8) {
      const clear = pins.every((r) => x < r.left - 40 || x > r.right + 40 || y < r.top - 40 || y > r.bottom + 40);
      if (clear && document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas")) return { x, y };
    }
    return undefined;
  }, { from: before.x + 20, to: before.x + before.width - 20, y });
  if (!below) throw new Error("no bare spot just below the bar");
  await tapAt(page, below);
  await expect(pickingBar(page)).toContainText(coordinates);
  const after = await pickingBar(page).boundingBox();
  expect(after?.height, "the bar keeps its height").toBeCloseTo(before.height, 0);
  await expect.poll(() => pinUncovered(page), { message: "the pin is not under the bar" }).toBe(true);
});
