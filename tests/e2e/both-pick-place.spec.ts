import { expect, test, type Page } from "@playwright/test";
import {
  addButton, answerSearches, holdWrites, installWriteGate, kiyomizu, kyotoAndTokyo, openAddPlace, panel, pasteIntoField, placeField, preview, releaseWrites, searchAndPick,
  suggestion, withPlace, type FakeResult, type Stored,
} from "./add-place-helpers";
import { chooseImport, expectAddingWaits, fixturePaths, holdReads, installReadGate, releaseReads, savedTrip } from "./import-helpers";
import { apart, bareMapPoint, centre, goOffline, mapArea, openStoredTrip, pin, settledCentre, tapMap, zoomInAt } from "./map-helpers";
import {
  answerWhatIsAt, arashiyamaUdon, coordinates, dragBy, failWhatIsAt, focusOnMap, gestures, longPressAt, mapMenuItem, nameInput, openMapMenuAt, pickButton, relativeTo,
  rightClickAt, shot, startPicking, tapAt, twoFingerPressAt, unnamedPin, useThisName, whatIsAtCalls, type Gesture, type Point,
} from "./pick-helpers";

// Picking a place on the map: spec/features/map.md, "Adding a place on the map" (the map's menu,
// "Pick on the map", "What is there", where picking is offered) and "Moving the preview";
// "Map provider" ("What is sent"); spec/features/trips.md, "Menus"; spec/platform.md, "Working
// offline"; spec/concepts.md, "Place" (a picked place is hand-placed). The map is MapLibre drawing
// the plain base style the e2e mode selects, which counts as the drawn base map. Search and
// reverse geocoding are the fakes the e2e mode selects (add-place-helpers.ts and pick-helpers.ts
// say how they are reached); the recorded Photon answers are checked in
// src/providers/reverse-geocoder.test.ts, and the fallback that turns picking off in
// src/ui/map-drawing.test.ts.
//
// As in both-add-place.spec.ts, the device's clock is in Los Angeles and the trip in Japan; the
// clock stands still at 14:30 on 22 October 2026 in Japan (Day 1), and timers still run.
test.use({ timezoneId: "America/Los_Angeles" });

const duringTrip = new Date("2026-10-22T05:30:00Z");

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await expect(pin(page, "Temple")).toBeVisible();
}

/** The saved trip's places and logs, read straight from the browser's file storage. */
const saved = async (page: Page) => (await savedTrip(page)).tripJson;

/**
 * Opens the map's menu at `at`. The base map may still be loading when the trip shows, and picking
 * waits for it, so the gesture is repeated until the menu shows.
 */
async function openMapMenu(page: Page, at: Point, gesture: Gesture = "right-click"): Promise<void> {
  await expect(async () => {
    await openMapMenuAt(page, at, gesture);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

/** Waits long enough for a menu that was going to open to have opened. */
const settle = (page: Page) => page.waitForTimeout(1000);

/** Shows the map's menu works here first, so a later "no menu" is down to what the test changed. */
async function menuWorks(page: Page): Promise<void> {
  await openMapMenu(page, await bareMapPoint(page));
  await page.keyboard.press("Escape");
  await expect(mapMenuItem(page)).toHaveCount(0);
}

/** Chooses "Add a place here" at a bare point of the map, and returns the point. */
async function addHere(page: Page, gesture: Gesture = "right-click"): Promise<Point> {
  const at = await bareMapPoint(page);
  await openMapMenu(page, at, gesture);
  await mapMenuItem(page).click();
  await expect(panel(page)).toBeVisible();
  return at;
}

/** The coordinates the panel shows, as numbers. */
async function shownCoordinates(page: Page): Promise<{ lat: number; lng: number }> {
  const match = /(-?\d{1,2}\.\d+), (-?\d{1,3}\.\d+)/.exec(await panel(page).innerText());
  if (!match) throw new Error("the panel shows no coordinates");
  return { lat: Number(match[1]), lng: Number(match[2]) };
}

/** The place added since the trip was opened, read from storage. */
async function addedPlace(page: Page, stored: Stored = kyotoAndTokyo) {
  await expect.poll(async () => (await saved(page)).places.length, { message: "the place is saved" }).toBe(stored.places.length + 1);
  return (await saved(page)).places.find((p) => !stored.places.some((s) => s.id === p.id));
}

/** Checks that the pin is what a tap at its centre reaches, with no other pin over it. */
async function expectUncovered(page: Page, name: string): Promise<void> {
  const at = await centre(pin(page, name));
  expect(await pin(page, name).evaluate((el, p) => {
    const top = document.elementFromPoint(p.x, p.y);
    return top !== null && (top === el || el.contains(top));
  }, at), `${name}'s pin is not covered`).toBe(true);
}

// map.md's example, the line in full as a search suggestion's.
const nearUdon = "Near 嵐山烏冬, 宇多野嵐山山田線, 京都市, 日本";

// ---- The map's menu: "a right-click, or a long press on a touch screen, on the map (not on a
// marker) opens a small menu at that spot with 'Add a place here' ... Choosing it opens the confirm
// step at that point." "A place picked on the map is hand-placed (manual)."

for (const gesture of gestures) {
  test(`a ${gesture} on the map offers "Add a place here", which adds a hand-placed place at that point`, async ({ page }) => {
    await openTrip(page);
    // Read once the map has stopped, so the pins and the point are read from one view.
    await settledCentre(pin(page, "Temple"));
    const at = await bareMapPoint(page);
    const where = await relativeTo(page, at, pin(page, "Temple"), pin(page, "Tokyo Tower"));

    await openMapMenu(page, at, gesture);
    // "... a small menu at that spot".
    const item = await mapMenuItem(page).boundingBox();
    expect(item && Math.hypot(item.x + item.width / 2 - at.x, item.y + item.height / 2 - at.y)).toBeLessThan(200);
    if (gesture === "right-click") await shot(page, "pick-menu.png");
    await mapMenuItem(page).click();

    // The confirm step, with an empty name and the point's coordinates as its line.
    await expect(nameInput(page)).toHaveValue("");
    await expect(panel(page)).toContainText(coordinates);
    await expect(placeField(page)).toHaveCount(0);
    await expect(preview(page)).toBeVisible();
    await addButton(page).click();

    await expect(panel(page)).toHaveCount(0);
    await expect(unnamedPin(page)).toHaveCount(1);
    const place = await addedPlace(page);
    // Saved without a name, it is owed a lookup (spec/features/photo-import.md, "Looking up names").
    expect(place).toEqual({ id: expect.any(String), lat: expect.any(Number), lng: expect.any(Number), source: "manual", lookUp: true });
    // At the point under the pointer: where the new pin sits against two others is where the click
    // was. The map may still be going to the new log, so it is read once it has stopped.
    await settledCentre(unnamedPin(page));
    const now = await relativeTo(page, await centre(unnamedPin(page)), pin(page, "Temple"), pin(page, "Tokyo Tower"));
    const scale = Math.hypot((await centre(pin(page, "Tokyo Tower"))).x - (await centre(pin(page, "Temple"))).x, (await centre(pin(page, "Tokyo Tower"))).y - (await centre(pin(page, "Temple"))).y);
    expect(Math.hypot(now.x - where.x, now.y - where.y) * scale, "pixels from where the menu was opened").toBeLessThan(20);
  });
}

// "... a long press that moves pans and opens nothing."
test("a long press that moves pans the map and opens no menu", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  const before = await settledCentre(pin(page, "Temple"));

  await longPressAt(page, await bareMapPoint(page), { move: { x: 60, y: 40 } });

  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
  const after = await settledCentre(pin(page, "Temple"));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map panned").toBeGreaterThan(30);
});

test("two fingers held on the map open no menu", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);

  await twoFingerPressAt(page, await bareMapPoint(page));

  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
});

for (const gesture of gestures) {
  test(`a ${gesture} on a marker opens no map menu`, async ({ page }) => {
    await openTrip(page);
    await menuWorks(page);

    await openMapMenuAt(page, await centre(pin(page, "Garden")), gesture);

    await settle(page);
    await expect(mapMenuItem(page)).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
  });
}

// "A plain click or tap stays what it is (closing a marker's card), so panning never starts adding by accident."
test("a plain click on the map still closes a pin's card, and opens no menu", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  // Tokyo Tower stands alone at both sizes; the Kyoto pins overlap on a phone.
  await expectUncovered(page, "Tokyo Tower");
  const card = mapArea(page).getByText("Day 2 · Fri 23 Oct", { exact: true });
  await pin(page, "Tokyo Tower").click();
  await expect(card).toBeVisible();

  await tapMap(page);

  await expect(card).toHaveCount(0);
  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

// trips.md, "Menus": "a tap outside only closes it".
test("the map's menu closes on a tap outside it, which does nothing else", async ({ page }) => {
  await openTrip(page);
  await openMapMenu(page, await bareMapPoint(page));
  const addMenu = page.getByRole("button", { name: "Add to this trip" });

  await addMenu.click();

  await expect(mapMenuItem(page)).toHaveCount(0);
  await expect(addMenu).toHaveAttribute("aria-expanded", "false");
  await expect(panel(page)).toHaveCount(0);
});

// "... closes on ... Escape ..., and focus returns to the map."
test("the map's menu closes on Escape, with the focus back on the map", async ({ page }) => {
  await openTrip(page);
  await openMapMenu(page, await bareMapPoint(page));

  await page.keyboard.press("Escape");

  await expect(mapMenuItem(page)).toHaveCount(0);
  await expect.poll(() => focusOnMap(page), { message: "the focus is on the map" }).toBe(true);
  await expect(panel(page)).toHaveCount(0);
});

// "... closes on ... the map moving".
test("the map's menu closes when the map moves", async ({ page }) => {
  await openTrip(page);
  const at = await bareMapPoint(page);
  await openMapMenu(page, at);

  await page.mouse.move(at.x + 40, at.y + 40);
  await page.mouse.wheel(0, -300);

  await expect(mapMenuItem(page)).toHaveCount(0);
});

// trips.md, "Menus": "one is open at a time".
test("opening the map's menu closes the add menu: one menu at a time", async ({ page }) => {
  await openTrip(page);
  const addMenu = page.getByRole("button", { name: "Add to this trip" });
  await addMenu.click();
  await expect(addMenu).toHaveAttribute("aria-expanded", "true");

  await openMapMenu(page, await bareMapPoint(page));

  await expect(addMenu).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Add a place", exact: true })).toHaveCount(0);
  await expect(mapMenuItem(page)).toHaveCount(1);
});

// "Back from there goes to an empty field."
test("Back from a point chosen on the map goes to an empty field", async ({ page }) => {
  await openTrip(page);
  await addHere(page);

  await panel(page).getByRole("button", { name: "Back" }).click();

  await expect(placeField(page)).toHaveValue("");
  await expect(panel(page).getByRole("option")).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
});

// ---- Where the map's menu is not offered: "Like 'Add a place', it is not offered in the read-only
// view or the demo, or while the trip has work running. The map's menu is not offered while the
// 'Add a place' panel is open"; "it is not offered on the plain drawing shown without WebGL".

test("offers no map menu in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.locator("[data-day]").first()).toBeVisible();

  await rightClickAt(page, await bareMapPoint(page));

  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
});

test("offers no map menu while photos are being imported", async ({ page }) => {
  await installReadGate(page);
  await openTrip(page);
  await menuWorks(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expectAddingWaits(page);

  await rightClickAt(page, await bareMapPoint(page));

  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
  await releaseReads(page);
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click({ timeout: 30_000 });
});

test("offers no map menu while the Add a place panel is open", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  await openAddPlace(page);

  await rightClickAt(page, await bareMapPoint(page));
  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);

  // On the confirm step too: there the preview is dragged instead.
  await pasteIntoField(page, "34.9671, 135.7727");
  await expect(addButton(page)).toBeVisible();
  await rightClickAt(page, await bareMapPoint(page));
  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
  await expect(nameInput(page)).toBeVisible();
});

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

  test("offers neither the map menu nor Pick on the map on the plain drawing", async ({ page }) => {
    await page.clock.setFixedTime(duringTrip);
    await openStoredTrip(page, kyotoAndTokyo);
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    const map = await mapArea(page).boundingBox();
    if (!map) throw new Error("the map is not rendered");

    await rightClickAt(page, { x: map.x + map.width * 0.15, y: map.y + map.height * 0.35 });
    await settle(page);
    await expect(mapMenuItem(page)).toHaveCount(0);

    await openAddPlace(page);
    await expect(placeField(page)).toBeVisible();
    await expect(pickButton(page)).toHaveCount(0);

    // "... the plain drawing shows it but does not drag it."
    await pasteIntoField(page, "34.9671, 135.7727");
    await expect(preview(page)).toBeVisible();
    const before = await shownCoordinates(page);
    await dragBy(page, preview(page), 60, 0);
    await page.waitForTimeout(500);
    expect(await shownCoordinates(page)).toEqual(before);
  });
});

// ---- "Pick on the map", in the field step "whatever the search found".

test("offers Pick on the map in the field step, whatever the search found", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await expect(pickButton(page)).toBeVisible();

  await answerSearches(page, [kiyomizu]);
  await placeField(page).fill("清水寺");
  await expect(suggestion(page, "京都市")).toBeVisible();
  await expect(pickButton(page)).toBeVisible();

  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await expect(pickButton(page)).toBeVisible();
});

// "... the next tap on the map picks the point ... when the place is new, a name read from it
// becomes the place's name."
test("after a search finds nothing, picks the point on the map, keeping the typed name", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);

  await startPicking(page);
  await shot(page, "pick-mode.png");
  await tapAt(page, await bareMapPoint(page));

  await expect(nameInput(page)).toHaveValue("Ozuru udon");
  await expect(panel(page)).toContainText(coordinates);
  await expect(preview(page)).toBeVisible();
  await addButton(page).click();

  await expect(pin(page, "Ozuru udon")).toBeVisible();
  // "A place picked on the map is hand-placed (manual)", with no provider identifier.
  expect(await addedPlace(page)).toEqual({ id: expect.any(String), lat: expect.any(Number), lng: expect.any(Number), name: "Ozuru udon", source: "manual" });
});

// "... and an address shared beside a link stays the line."
test("picks the point for a name and address a map app shared, keeping both", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, []);
  await pasteIntoField(page, "北京中关村理工大学亚朵S酒店\n高档型\n紫竹园街道北三环西路甲66-1号\nhttps://surl.amap.com/cID0bto14dkD");
  await expect(panel(page)).toContainText(/nothing found/i);

  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));

  await expect(nameInput(page)).toHaveValue("北京中关村理工大学亚朵S酒店");
  await expect(panel(page)).toContainText("紫竹园街道北三环西路甲66-1号");
  await addButton(page).click();

  expect(await addedPlace(page)).toMatchObject({ name: "北京中关村理工大学亚朵S酒店", source: "manual" });
});

for (const [what, link] of [
  ["a short link that cannot be read here", "https://maps.app.goo.gl/C8V9dHyUJfCiH6eG7"],
  ["a link the app does not read", "https://www.openstreetmap.org/#map=17/35.01470/135.67800"],
] as const) {
  test(`picks the point on the map after ${what}`, async ({ page, context }) => {
    await context.route("https://maps.app.goo.gl/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Google Maps (test)</p>" }));
    await openTrip(page);
    await openAddPlace(page);
    await pasteIntoField(page, link);
    await expect(panel(page).getByRole("alert")).toBeVisible();

    await startPicking(page);
    await tapAt(page, await bareMapPoint(page));

    await expect(nameInput(page)).toHaveValue("");
    await expect(panel(page)).toContainText(coordinates);
    await addButton(page).click();
    await expect(unnamedPin(page)).toHaveCount(1);
  });
}

// spec/platform.md, "Working offline": "a place added from ... a point picked on the map needs none
// beyond the base map it was picked on."
test("offline, picks the point on the map with the typed name", async ({ page, context }) => {
  await openTrip(page);
  await goOffline(page, context);
  await openAddPlace(page);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/network/i);

  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));

  await expect(nameInput(page)).toHaveValue("Ozuru udon");
  await addButton(page).click();
  await expect(pin(page, "Ozuru udon")).toBeVisible();
  expect(await addedPlace(page)).toMatchObject({ name: "Ozuru udon", source: "manual" });
});

// "Cancel or Escape stops picking and returns to the field as it was."
for (const how of ["Escape", "Cancel"] as const) {
  test(`${how} while picking returns to the field as it was, with the panel open`, async ({ page }) => {
    await openTrip(page);
    await openAddPlace(page);
    await answerSearches(page, []);
    await placeField(page).fill("Ozuru udon");
    await expect(panel(page)).toContainText(/nothing found/i);
    await startPicking(page);

    if (how === "Escape") await page.keyboard.press("Escape");
    else await panel(page).getByRole("button", { name: "Cancel" }).click();

    await expect(panel(page)).toBeVisible();
    await expect(panel(page)).not.toContainText("Tap the map where it is");
    await expect(placeField(page)).toHaveValue("Ozuru udon");
    await expect(panel(page)).toContainText(/nothing found/i);
    // Picking has stopped: a tap on the map picks nothing.
    await tapAt(page, await bareMapPoint(page));
    await page.waitForTimeout(500);
    await expect(preview(page)).toHaveCount(0);
    await expect(nameInput(page)).toHaveCount(0);
  });
}

// "A tap on a marker picks that place, adding another visit to it, with no offer of a new place";
// "When the point uses a place the trip already has, what is there is not asked: that place's name is shown."
test("a tap on a marker while picking uses that place, with no offer of a new one", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await openAddPlace(page);
  await startPicking(page);

  // Tokyo Tower stands alone at both sizes; the Kyoto pins overlap on a phone.
  await expectUncovered(page, "Tokyo Tower");
  await tapAt(page, await centre(pin(page, "Tokyo Tower")));

  await expect(panel(page)).toContainText("Tokyo Tower");
  await expect(nameInput(page)).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await whatIsAtCalls(page)).toEqual([]);
  await expect(panel(page)).not.toContainText("Near");
  await addButton(page).click();

  await expect.poll(async () => (await saved(page)).logs.length).toBe(5);
  const trip = await saved(page);
  expect(trip.places).toHaveLength(4);
  expect(trip.logs.filter((l) => l.placeId === "tower")).toHaveLength(2);
});

// ---- What is there: "the confirm step asks the reverse-geocoding service ... and shows the
// nearest thing with a name ... with 'Use this name' to take its name. The name field stays as it
// was until the user takes it."

test("shows what is near a point chosen on the map, and Use this name takes its name", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await addHere(page);

  await expect(panel(page)).toContainText(nearUdon);
  await expect(nameInput(page)).toHaveValue("");
  await shot(page, "pick-confirm-nearby.png");
  await useThisName(page).click();
  await expect(nameInput(page)).toHaveValue("嵐山烏冬");
  await addButton(page).click();

  await expect(pin(page, "嵐山烏冬")).toBeVisible();
  const place = await addedPlace(page);
  // Still the user's own point: hand-placed, with no provider identifier.
  expect(place).toEqual({ id: expect.any(String), lat: expect.any(Number), lng: expect.any(Number), name: "嵐山烏冬", source: "manual" });
  // "What is sent": the exact point where the user is putting the place.
  const calls = await whatIsAtCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.point.lat).toBeCloseTo(place?.lat ?? NaN, 6);
  expect(calls[0]?.point.lng).toBeCloseTo(place?.lng ?? NaN, 6);
});

// map.md, "By name": "So do a suggestion's line ... and the line saying what is at a picked point":
// the place's own names, whatever the device's language. On a device set to English, so asking in
// the device's language would be told apart.
test.describe("on a device set to English", () => {
  test.use({ locale: "en-US" });

  test("asks what is at the point for the place's own names, and shows them", async ({ page }) => {
    await openTrip(page);
    expect(await page.evaluate(() => navigator.language)).toBe("en-US");
    await answerWhatIsAt(page, arashiyamaUdon);
    await addHere(page);

    await expect(panel(page)).toContainText(nearUdon);
    const calls = await whatIsAtCalls(page);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.options.names).toBe("local");
  });
});

test("leaves a name read from the field as it is when what is near answers", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon, 500);
  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await startPicking(page);

  await tapAt(page, await bareMapPoint(page));

  await expect(panel(page)).toContainText(nearUdon);
  await expect(nameInput(page)).toHaveValue("Ozuru udon");
});

// "Nothing within 50 m, or offline, shows only the coordinates."
test("offline, shows only the coordinates, with no error", async ({ page, context }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await goOffline(page, context);

  await addHere(page);

  await expect(panel(page)).toContainText(coordinates);
  await page.waitForTimeout(1000);
  await expect(panel(page)).not.toContainText("Near");
  await expect(useThisName(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(panel(page)).not.toContainText(/couldn.t/i);
  await addButton(page).click();
  await expect(unnamedPin(page)).toHaveCount(1);
});

test("shows only the coordinates when nothing with a name is near", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, undefined);

  await addHere(page);

  await expect.poll(async () => (await whatIsAtCalls(page)).length, { message: "what is there was asked" }).toBe(1);
  await page.waitForTimeout(500);
  await expect(panel(page)).toContainText(coordinates);
  await expect(panel(page)).not.toContainText("Near");
  await expect(useThisName(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// "A failed lookup says so quietly, with its details one tap away, and does not stop the user adding the place."
test("says quietly when the lookup fails, with its details, and still adds the place", async ({ page }) => {
  await openTrip(page);
  await failWhatIsAt(page, "Photon answered 502 (test)");

  await addHere(page);

  await expect(panel(page)).toContainText(/couldn.t/i);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await panel(page).getByRole("button", { name: "View details" }).click();
  await expect(panel(page)).toContainText("Photon answered 502 (test)");
  await addButton(page).click();

  await expect(unnamedPin(page)).toHaveCount(1);
  expect(await addedPlace(page)).toMatchObject({ source: "manual" });
});

// "Only the latest answer counts."
test("shows only the answer for the latest point after two quick moves", async ({ page }) => {
  const tea: FakeResult = { id: "osm:N2", name: "Tea house", line: "清水坂, 京都市", lat: 34.97, lng: 135.78 };
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "34.9671, 135.7727");
  await expect(preview(page)).toBeVisible();

  await answerWhatIsAt(page, arashiyamaUdon, 2000);
  await dragBy(page, preview(page), 40, 0);
  await expect.poll(async () => (await whatIsAtCalls(page)).length).toBe(1);
  await answerWhatIsAt(page, tea, 0);
  await dragBy(page, preview(page), 0, 40);

  await expect(panel(page)).toContainText("Near Tea house");
  await page.waitForTimeout(2500);
  await expect(panel(page)).toContainText("Near Tea house");
  await expect(panel(page)).not.toContainText("嵐山烏冬");
});

// ---- Moving the preview: "whatever the point came from, the red preview pin can be dragged on
// the drawn map ... the place is manual and keeps no provider identifier ... the line becomes the
// new point's coordinates. 'What is there' is asked again for the new point."

test("dragging a search result's preview adds a hand-placed place at the new point, keeping its name", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await expect(panel(page)).toContainText("音羽道, 京都市, 日本");
  // A searched place is not looked up: only a picked or moved point is.
  await page.waitForTimeout(500);
  expect(await whatIsAtCalls(page)).toEqual([]);

  await dragBy(page, preview(page), 50, -30);

  await expect(panel(page)).not.toContainText("音羽道, 京都市, 日本");
  await expect(panel(page)).toContainText(coordinates);
  await expect(nameInput(page)).toHaveValue("清水寺");
  await expect(panel(page)).toContainText(nearUdon);
  await addButton(page).click();

  const place = await addedPlace(page);
  expect(place).toEqual({ id: expect.any(String), lat: expect.any(Number), lng: expect.any(Number), name: "清水寺", source: "manual" });
  expect(Math.abs((place?.lng ?? 0) - kiyomizu.lng), "the place is at the moved point").toBeGreaterThan(0.0005);
  const calls = await whatIsAtCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.point.lat).toBeCloseTo(place?.lat ?? NaN, 6);
  expect(calls[0]?.point.lng).toBeCloseTo(place?.lng ?? NaN, 6);
});

// "The map does not move for it."
test("the map stays where it is when the preview is dragged", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "34.9671, 135.7727");
  await expect(preview(page)).toBeVisible();
  const before = await settledCentre(pin(page, "Temple"));

  await dragBy(page, preview(page), 50, -30);

  const after = await settledCentre(pin(page, "Temple"));
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
});

test("dragging the preview of pasted coordinates shows the new point's coordinates", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "34.9671, 135.7727");
  const before = await shownCoordinates(page);

  await dragBy(page, preview(page), 60, 0);

  await expect.poll(async () => (await shownCoordinates(page)).lng, { message: "the line follows the point east" }).toBeGreaterThan(before.lng);
  await addButton(page).click();
  const place = await addedPlace(page);
  expect(place?.lng).toBeGreaterThan(before.lng);
  expect(place?.source).toBe("manual");
});

// "Back after a move returns to the field and forgets the moved point."
test("Back after a move returns to the field and forgets the moved point", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "34.9671, 135.7727");
  await dragBy(page, preview(page), 60, 0);
  await expect.poll(async () => (await shownCoordinates(page)).lng).toBeGreaterThan(135.7727);

  await panel(page).getByRole("button", { name: "Back" }).click();
  await expect(placeField(page)).toHaveValue("34.9671, 135.7727");
  await panel(page).getByRole("option").first().click();

  expect(await shownCoordinates(page)).toEqual({ lat: 34.9671, lng: 135.7727 });
});

/** Web Mercator's northing of a latitude, in the same units as degrees of longitude. */
const northing = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

// "Moving it keeps what the user entered: the name, the date and the time (the zone shown follows
// the new point) ... The date and time keep the values shown and are read in the new point's zone."
// From China (+08:00) across the Amur to Russia (Asia/Yakutsk, +09:00).
test("dragging keeps the name, date and time, read in the new point's zone", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "50.0, 127.0");
  await nameInput(page).fill("Border walk");
  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-22");
  await panel(page).getByLabel("Time", { exact: true }).fill("10:00");
  await expect(panel(page)).toContainText(/Shanghai|China|GMT\+8|UTC\+8|CST/);
  await settledCentre(preview(page));

  // Screen pixels per degree of longitude, from two pins a known distance apart.
  const [temple, tower] = [await centre(pin(page, "Temple")), await centre(pin(page, "Tokyo Tower"))];
  const perDegree = (tower.x - temple.x) / (139.7454 - 135.7);
  await dragBy(page, preview(page), perDegree * (128.0 - 127.0), -perDegree * (northing(50.5) - northing(50.0)));

  await expect(panel(page)).toContainText(/Yakutsk|GMT\+9|UTC\+9|YAKT/);
  await expect(panel(page)).not.toContainText(/Shanghai|GMT\+8|UTC\+8/);
  await expect(nameInput(page)).toHaveValue("Border walk");
  await expect(panel(page).getByLabel("Date", { exact: true })).toHaveValue("2026-10-22");
  await expect(panel(page).getByLabel("Time", { exact: true })).toHaveValue("10:00");
  await panel(page).getByRole("button", { name: /^Add( anyway)?$/ }).click();

  await expect(pin(page, "Border walk")).toBeVisible();
  const trip = await saved(page);
  const place = trip.places.find((p) => p.name === "Border walk");
  expect(place?.source).toBe("manual");
  expect(trip.logs.find((l) => l.placeId === place?.id)?.time).toMatchObject({ instant: "2026-10-22T01:00:00Z", zone: "Asia/Yakutsk" });
});

// "... the reuse check ('The same place is not added twice') runs again: a choice of 'Add as a new
// place' holds while the new point still matches the place it was made against, and is offered
// afresh when the point now matches another; a name typed is never dropped, and shows again with
// the new place." A tea house stands 300 m north of the garden.
test("dragging next to a place offers it again, and Add as a new place holds while it still matches", async ({ page }) => {
  // Zooming in that far by wheel takes a while.
  test.setTimeout(120_000);
  const stored = withPlace({ id: "teahouse", lat: 35.1027, lng: 135.8, name: "Tea house", source: "manual" });
  await openTrip(page, stored);
  // Close enough that a pixel is a few metres, well under the 25 m a match allows.
  await zoomInAt(page, "Garden", async () => (await apart(page, "Garden", "Temple")) > 3000);
  const garden = await settledCentre(pin(page, "Garden"));
  const teahouse = await centre(pin(page, "Tea house"));
  const at = await bareBeside(page, garden);

  await openMapMenu(page, at);
  await mapMenuItem(page).click();
  await nameInput(page).fill("Tea stall");
  const asked = (await whatIsAtCalls(page)).length;

  // Onto the garden: the preview starts where the menu was opened, wherever the map has gone since.
  await dragBy(page, preview(page), garden.x - at.x, garden.y - at.y);
  await expect(panel(page)).toContainText("Garden");
  await expect(nameInput(page)).toHaveCount(0);
  const asNew = panel(page).getByRole("button", { name: "Add as a new place" });
  await expect(asNew).toBeVisible();
  // A point that uses a place the trip has is not looked up.
  await page.waitForTimeout(500);
  expect(await whatIsAtCalls(page)).toHaveLength(asked);

  await asNew.click();
  await expect(nameInput(page)).toHaveValue("Tea stall");
  // Now a new place, no longer the garden's: what is there is asked for the point.
  await expect.poll(async () => (await whatIsAtCalls(page)).length, { message: "what is there was asked" }).toBe(asked + 1);

  // A small move, still on the garden: the choice holds.
  await dragBy(page, preview(page), 2, 0);
  await page.waitForTimeout(500);
  await expect(nameInput(page)).toHaveValue("Tea stall");
  await expect(asNew).toHaveCount(0);

  // Onto the tea house: that place is offered afresh.
  await dragBy(page, preview(page), teahouse.x - garden.x - 2, teahouse.y - garden.y);
  await expect(panel(page)).toContainText("Tea house");
  await expect(nameInput(page)).toHaveCount(0);
  await expect(asNew).toBeVisible();
  await asNew.click();
  await expect(nameInput(page)).toHaveValue("Tea stall");
  await addButton(page).click();

  const place = await addedPlace(page, stored);
  expect(place).toMatchObject({ name: "Tea stall", source: "manual" });
  expect(Math.abs((place?.lat ?? 0) - 35.1027) * 111_000, "metres from the tea house").toBeLessThan(25);
  await expect(pin(page, "Tea house")).toBeVisible();
  await expect(pin(page, "Garden")).toBeVisible();
});

/** A bare point of the map a little way from `near`, clear of its pin. */
async function bareBeside(page: Page, near: Point): Promise<Point> {
  for (const [dx, dy] of [[-90, 30], [90, 30], [-90, -30], [90, -30], [0, 90]] as const) {
    const at = { x: near.x + dx, y: near.y + dy };
    const bare = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas") ?? false, at);
    if (bare) return at;
  }
  throw new Error("no bare spot beside the pin");
}

// "While the place is being saved the pin does not move."
test("the preview does not move while the place is being saved", async ({ page }) => {
  await installWriteGate(page);
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, "34.9671, 135.7727");
  await nameInput(page).fill("Saved spot");
  await settledCentre(preview(page));
  await holdWrites(page);
  await addButton(page).click();
  await expect(addButton(page)).toBeDisabled();

  // The preview stays on the map while saving, and a drag leaves it, and the point, where they were.
  const before = await centre(preview(page));
  const shown = await shownCoordinates(page);
  await dragBy(page, preview(page), 60, 0);
  await page.waitForTimeout(500);
  const after = await centre(preview(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "pixels the preview moved").toBeLessThan(2);
  expect(await shownCoordinates(page)).toEqual(shown);
  await releaseWrites(page);

  expect(await addedPlace(page)).toMatchObject({ name: "Saved spot", lat: 34.9671, lng: 135.7727 });
});

// "Map provider", "What is sent": "What a map app shares, and coordinates, are read on the device
// and sent nowhere"; what is there is asked only once a point is picked on the map or moved.
for (const [what, text] of [
  ["coordinates", "34.9671, 135.7727"],
  ["a Google Maps link with a point", "https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7826289,17z/data=!3m1!4b1!8m2!3d34.9948561!4d135.7850392"],
] as const) {
  test(`sends a pasted point, from ${what}, to no lookup of what is there`, async ({ page }) => {
    await openTrip(page);
    await answerWhatIsAt(page, arashiyamaUdon);
    await openAddPlace(page);

    await pasteIntoField(page, text);

    await expect(addButton(page)).toBeVisible();
    await page.waitForTimeout(1000);
    expect(await whatIsAtCalls(page)).toEqual([]);
    await expect(panel(page)).not.toContainText("Near");
  });
}

test("sends a pasted link it cannot read to no lookup of what is there", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await openAddPlace(page);

  await pasteIntoField(page, "https://www.openstreetmap.org/#map=17/35.01470/135.67800");

  await expect(panel(page).getByRole("alert")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await whatIsAtCalls(page)).toEqual([]);
});

// "The map never rotates (neither a right-drag nor a two-finger turn), so a right-drag cannot be
// mistaken for a right-click."
test("a right-drag on the map neither turns it nor opens the menu", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  const at = await bareMapPoint(page);
  /** Which way the line from Temple to Tokyo Tower points on screen: a turn of the map turns it. */
  const bearing = async () => {
    const [temple, tower] = [await centre(pin(page, "Temple")), await centre(pin(page, "Tokyo Tower"))];
    return Math.atan2(tower.y - temple.y, tower.x - temple.x);
  };
  const before = await bearing();

  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(at.x + 120, at.y + 60, { steps: 12 });
  await page.mouse.up({ button: "right" });

  await settle(page);
  await expect(mapMenuItem(page)).toHaveCount(0);
  expect(Math.abs((await bearing()) - before), "radians the map turned").toBeLessThan(0.01);
});

// "The map never rotates": nor from the keyboard, where Shift and an arrow would turn it.
test("the keyboard does not turn the map", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  const bearing = async () => {
    const [temple, tower] = [await centre(pin(page, "Temple")), await centre(pin(page, "Tokyo Tower"))];
    return Math.atan2(tower.y - temple.y, tower.x - temple.x);
  };
  const before = await bearing();
  await page.locator(".maplibregl-canvas").focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");

  await settle(page);
  expect(Math.abs((await bearing()) - before), "radians the map turned").toBeLessThan(0.01);
});

// A pin is round: inside its marker's square but outside the circle is the map's, so a click there
// closes a pin's card and a right-click there opens the map's menu.
test("a click or right-click just outside a round pin, inside its square, reaches the map", async ({ page }) => {
  await openTrip(page);
  await menuWorks(page);
  await expectUncovered(page, "Tokyo Tower");
  const card = mapArea(page).getByText("Day 2 · Fri 23 Oct", { exact: true });
  await pin(page, "Tokyo Tower").click();
  await expect(card).toBeVisible();
  const box = await pin(page, "Tokyo Tower").boundingBox();
  if (!box) throw new Error("the pin is not rendered");
  const corner = { x: box.x + 2, y: box.y + box.height - 2 };

  await page.mouse.click(corner.x, corner.y);
  // The map's click, which closes the card, not the pin's, which would keep it open.
  await expect(card).toHaveCount(0);

  await rightClickAt(page, corner);
  await expect(mapMenuItem(page)).toBeVisible();
});

// "... after a choice or Escape, focus returns to the map."
test("choosing Add a place here returns the focus to the map", async ({ page }) => {
  await openTrip(page);
  await addHere(page);

  await expect(nameInput(page)).toBeVisible();
  await expect.poll(() => focusOnMap(page), { message: "the focus is on the map" }).toBe(true);
});

// "Cancel or Escape stops picking and returns to the field as it was. Whatever was typed or pasted is kept."
test("Back after a point picked from the panel returns to the field with what was typed", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));
  await expect(nameInput(page)).toHaveValue("Ozuru udon");

  await panel(page).getByRole("button", { name: "Back" }).click();

  await expect(placeField(page)).toHaveValue("Ozuru udon");
  await expect(preview(page)).toHaveCount(0);
});

// An unnamed point is shown by its coordinates, once: the step names it unnamed and places it by them.
test("shows a picked point with no name by its coordinates once", async ({ page }) => {
  await openTrip(page);
  await addHere(page);

  await expect(panel(page)).toContainText(coordinates);
  const found = (await panel(page).innerText()).match(new RegExp(coordinates.source, "g")) ?? [];
  expect(found).toHaveLength(1);
});
