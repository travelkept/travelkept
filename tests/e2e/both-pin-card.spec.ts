import { expect, test, type Locator, type Page } from "@playwright/test";
import { openAddPlace } from "./add-place-helpers";
import { logById, mainPhoto, titleButton } from "./card-helpers";
import {
  backToTrip, cancelButton, choice, editButton, editTrip, openEdit, openEditTrip, openTodo, pickBar, pickPoint, placeButton, renameStep, save, saveButton, shot, todoHeading, withLogs,
  type EditTrip,
} from "./edit-helpers";
import { fixturePaths, importFiles } from "./import-helpers";
import {
  apart, bareMapPoint, centre, dragMap, inView, isPhone, kyotoDay, makeCurrent, mapArea, openStoredTrip, pierTwice, pin, pinCard, settledCentre, tapMap, zoomInAt,
  marketSixTimes, type StoredTrip,
} from "./map-helpers";
import { pinch, swipe } from "./touch-helpers";

// The card a selected pin shows on the map (spec/features/map.md, "Map and timeline together",
// the bullets after the first: the card is above every other marker; what closes it and what does
// not; the card as a layer for the back button) and spec/features/timeline.md, "Layout", the
// paragraph on the back button (the card is the first layer back closes; its ways of closing take
// its step away).

const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });
const tripHeading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });
const sheet = (page: Page) => page.locator(".sheet");

/** Opens a stored trip from the trip list, so one back from the bare trip returns to the list. */
async function openFromList(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: name }).getByText(name, { exact: true }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

async function expectList(page: Page): Promise<void> {
  await expect(listHeading(page)).toBeVisible();
}

/** Selects a pin and waits for its card. */
async function openCard(page: Page, pinName: string, place = pinName): Promise<void> {
  await pin(page, pinName).click();
  await expect(pinCard(page, place)).toBeVisible();
}

/**
 * Whether the card stands at its pin, above it (or below it, where there is no room above), across
 * its centre, and is drawn over whatever else is there.
 */
async function cardAtPin(page: Page, place: string, pinName: string): Promise<boolean> {
  const card = pinCard(page, place);
  if ((await card.count()) !== 1) return false;
  const [c, p] = [await card.boundingBox(), await pin(page, pinName).boundingBox()];
  if (!c || !p) return false;
  const x = p.x + p.width / 2;
  const across = c.x - 1 <= x && x <= c.x + c.width + 1;
  const gapAbove = p.y - (c.y + c.height);
  const gapBelow = c.y - (p.y + p.height);
  const beside = (gapAbove >= -1 && gapAbove < 40) || (gapBelow >= -1 && gapBelow < 40);
  const onTop = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + 4);
    return !!top && el.contains(top);
  });
  return across && beside && onTop;
}

async function expectCardAtPin(page: Page, place: string, pinName = place): Promise<void> {
  await expect.poll(() => cardAtPin(page, place, pinName), { message: `${place}'s card stands at its pin`, timeout: 10_000 }).toBe(true);
}

/** Long enough for a move of the map, a scroll of the timeline or a resize to have shown. */
const settle = (page: Page) => page.waitForTimeout(1500);

// ---- Trips

const log = (id: string, instant: string, placeId: string) => ({ id, time: { instant, zone: "+09:00", zoneSource: "metadata" }, createdAt: instant, placeId });
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

/** The place of the reported card: no name, so its card shows its coordinates and "Open in maps". */
const nara = "34.684, 135.829";

/**
 * The report this fixes: a week in Nara with many photo spots a few tens of metres apart, a grid of
 * seven rows (one a day, Sun 18 Oct to Sat 24 Oct, the northern rows later) of seven spots (09:00
 * to 15:00, west to east). The middle spot of Day 5, Thu 22 Oct, has no name. At the trip's
 * starting view the pins of the next rows lie under that spot's card.
 */
type LoosePlace = Omit<StoredTrip["places"][number], "name"> & { name?: string };
const closeSpots = (() => {
  const places: LoosePlace[] = [];
  const logs: StoredTrip["logs"] = [];
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const id = `p${String(r)}${String(c)}`;
      const unnamed = r === 4 && c === 3;
      places.push({ id, lat: 34.684 + (r - 4) * 0.0004, lng: 135.829 + (c - 3) * 0.0005, ...(unnamed ? {} : { name: `Spot ${String(r)}${String(c)}` }), source: "manual" });
      logs.push(log(id, iso(Date.UTC(2026, 9, 18 + r, c)), id));
    }
  }
  // A place with no name is written without one, as spec/trip-format.md allows.
  return { trip: { id: "nara-week", name: "Nara week", homeZone: "Asia/Tokyo" }, places, logs } as StoredTrip;
})();

/** Kyoto, a temple and a garden 45 km apart, then Tokyo the next day: far enough to fly to once zoomed in. */
const kyotoThenTokyo: StoredTrip = {
  trip: { id: "kyoto-tokyo", name: "Kyoto then Tokyo", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "garden", lat: 35.0, lng: 136.2, name: "Garden", source: "manual" },
    { id: "tower", lat: 35.6586, lng: 139.7454, name: "Tokyo Tower", source: "manual" },
    { id: "station", lat: 35.6812, lng: 139.7671, name: "Tokyo Station", source: "manual" },
  ],
  logs: [
    log("temple", "2026-10-22T00:00:00Z", "temple"),
    log("garden", "2026-10-22T03:00:00Z", "garden"),
    log("tower", "2026-10-23T01:00:00Z", "tower"),
    log("station", "2026-10-23T03:00:00Z", "station"),
  ],
};

/** Twelve stops along a coast, one a hour, far enough apart that every pin is clear of the others. */
const twelveStops: StoredTrip = {
  trip: { id: "coast", name: "Along the coast", homeZone: "Asia/Tokyo" },
  places: Array.from({ length: 12 }, (_, i) => ({ id: `stop-${String(i + 1)}`, lat: 34.6 + i * 0.01, lng: 135.4 + i * 0.03, name: `Stop ${String(i + 1)}`, source: "manual" })),
  logs: Array.from({ length: 12 }, (_, i) => log(`stop-${String(i + 1)}`, iso(Date.UTC(2026, 9, 22, i)), `stop-${String(i + 1)}`)),
};

// ---- Above every other marker

// The reported bug: the card of the Day 5 spot, its pin no longer the current one after the next
// log was made current (which moves nothing: its place is already in view), had the pins of the
// next rows drawn over it, covering "Rename", so a tap there opened another spot instead.
test("a tap on the card's Rename reaches it even where another pin lies under it", async ({ page }) => {
  await openStoredTrip(page, closeSpots);
  await openCard(page, nara);
  await expect(pinCard(page, nara)).toContainText("Day 5 · Thu 22 Oct");
  // Once the selection's own scroll of the timeline has ended.
  await settle(page);
  // The next log, the spot just east, made current: its place is in view, so the card stays.
  await makeCurrent(page, "p44");
  await expect(pin(page, "Spot 44")).toHaveAttribute("aria-current", "location");
  await settle(page);
  await expect(pinCard(page, nara)).toBeVisible();

  const at = await centre(renameOnCard(page));
  // Another spot's pin lies under the middle of "Rename".
  const under: string[] = [];
  for (const other of await mapArea(page).getByRole("button", { name: /^Spot \d\d$/ }).all()) {
    const b = await other.boundingBox();
    if (b && b.x <= at.x && at.x <= b.x + b.width && b.y <= at.y && at.y <= b.y + b.height) under.push((await other.getAttribute("aria-label")) ?? "");
  }
  expect(under, "pins under the card's Rename").not.toEqual([]);
  await shot(page, "pin-card-over-close-pins.png");

  const reached = await pinCard(page, nara).evaluate((card, p) => card.contains(document.elementFromPoint(p.x, p.y)), at);
  expect(reached, "what is drawn at Rename's middle is the card").toBe(true);
  if (isPhone()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);

  await expect(renameStep(page)).toContainText("Renames it in 1 log.");
});

// ---- What closes it: the map moved by hand

test.describe("closes when the map is moved by hand", () => {
  test("by a drag", async ({ page }) => {
    await openStoredTrip(page, kyotoDay);
    await openCard(page, "Temple");
    await dragMap(page, -80, 40);
    await expect(pinCard(page, "Temple")).toHaveCount(0);
  });

  test("by a wheel", async ({ page }) => {
    await openStoredTrip(page, kyotoDay);
    await openCard(page, "Temple");
    await zoomInAt(page, "Temple", 1);
    await expect(pinCard(page, "Temple")).toHaveCount(0);
  });

  test("by a pinch", async ({ page }) => {
    test.skip(!isPhone(), "A desktop is not pinched");
    await openStoredTrip(page, kyotoDay);
    await openCard(page, "Temple");
    await pinch(page, await bareMapPoint(page), 60, 180);
    await expect(pinCard(page, "Temple")).toHaveCount(0);
  });

  test("by an arrow key on the map", async ({ page }) => {
    await openStoredTrip(page, kyotoDay);
    await openCard(page, "Temple");
    await mapArea(page).locator("canvas").focus();
    await page.keyboard.press("ArrowRight");
    await expect(pinCard(page, "Temple")).toHaveCount(0);
  });
});

// "keys pressed in the card are the card's, not the map's".
test("arrow keys in a card's list of visits leave the card open and the map where it is", async ({ page }) => {
  await openStoredTrip(page, pierTwice);
  await openCard(page, "Ferry Pier, 2 visits", "Ferry Pier");
  const before = await settledCentre(pin(page, "Ferry Pier, 2 visits"));
  await mapArea(page).getByRole("list", { name: "Ferry Pier", exact: true }).getByRole("button").first().focus();

  for (const key of ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"]) await page.keyboard.press(key);

  await settle(page);
  await expect(pinCard(page, "Ferry Pier")).toBeVisible();
  const after = await settledCentre(pin(page, "Ferry Pier, 2 visits"));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not pan").toBeLessThan(3);
});

// ---- What closes it: the map moved to show something else, and what does not

test("stays for a log made current whose place is in view, and closes when the map flies to one off screen", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openCard(page, "Garden");
  await expect(pin(page, "Garden")).toHaveAttribute("aria-current", "location");
  // Once the selection's own scroll of the timeline has ended.
  await settle(page);

  await makeCurrent(page, "temple");
  await expect(pin(page, "Temple")).toHaveAttribute("aria-current", "location");
  await settle(page);
  await expectCardAtPin(page, "Garden");

  // Zoomed in until Tokyo is off screen; the wheel closes the card, so it is opened again.
  await zoomInAt(page, "Garden", async () => !(await inView(page, "Tokyo Tower")));
  await expect(pinCard(page, "Garden")).toHaveCount(0);
  await openCard(page, "Garden");
  await settle(page);

  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await expect(pinCard(page, "Garden")).toHaveCount(0);
});

test("stays open while the phone's row scrolls to the pin's log, and moves to another pin when it is selected", async ({ page }) => {
  test.skip(!isPhone(), "Only a phone's row scrolls to make the log current");
  await openStoredTrip(page, twelveStops);
  await openCard(page, "Stop 10");
  await expect(pin(page, "Stop 10")).toHaveAttribute("aria-current", "location");
  await expect(logById(page, "stop-10")).toBeInViewport();
  await settle(page);
  await expectCardAtPin(page, "Stop 10");

  await pin(page, "Stop 3").click();
  await expect(pinCard(page, "Stop 3")).toBeVisible();
  await expect(pinCard(page, "Stop 10")).toHaveCount(0);
  await settle(page);
  await expectCardAtPin(page, "Stop 3");
});

test("stays open when a visit is chosen on it, the map staying where it is", async ({ page }) => {
  await openStoredTrip(page, marketSixTimes);
  await openCard(page, "Night Market, 6 visits", "Night Market");
  await mapArea(page).getByRole("list", { name: "Night Market", exact: true }).getByRole("button").nth(4).click();
  await settle(page);
  await expectCardAtPin(page, "Night Market", "Night Market, 6 visits");
});

test("stays when the window is resized, at its pin", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openCard(page, "Temple");
  await page.setViewportSize(isPhone() ? { width: 380, height: 720 } : { width: 1000, height: 640 });
  await settle(page);
  await expectCardAtPin(page, "Temple");
});

// "a preview while adding a place" moves the map too, but no card can be open then: opening Add a
// place closes it, and pins take no tap while a place is being added. So only its opening is tested.
test("closes when Add a place opens", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openCard(page, "Temple");
  await openAddPlace(page);
  await expect(pinCard(page, "Temple")).toHaveCount(0);
});

test("closes when the map moves to an import's frame", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openCard(page, "Temple");
  // The fixture is in Taipei, far from every place of the trip.
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect(pin(page, "25.033, 121.500")).toBeVisible();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
});

// ---- The back button (map.md, "Map and timeline together"; timeline.md, "Layout")

test("back closes the card and the trip stays; the next back leaves the trip", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openFromList(page, kyotoDay.trip.name);
  await openCard(page, "Temple");

  await page.goBack();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await expect(tripHeading(page, kyotoDay.trip.name)).toBeVisible();

  await page.goBack();
  await expectList(page);
});

const otherWays = [
  ["a tap on the map outside it", (page: Page) => tapMap(page)],
  ["its pin selected again", (page: Page) => pin(page, "Temple").click()],
  ["the map dragged", (page: Page) => dragMap(page, -80, 40)],
] as const;

for (const [way, close] of otherWays) {
  test(`leaves the trip with one back after the card is closed by ${way}`, async ({ page }) => {
    await openStoredTrip(page, kyotoDay);
    await openFromList(page, kyotoDay.trip.name);
    await openCard(page, "Temple");

    await close(page);
    await expect(pinCard(page, "Temple")).toHaveCount(0);

    await page.goBack();
    await expectList(page);
  });
}

test("back after choosing a visit closes the card, then leaves the trip", async ({ page }) => {
  await openStoredTrip(page, marketSixTimes);
  await openFromList(page, marketSixTimes.trip.name);
  await openCard(page, "Night Market, 6 visits", "Night Market");
  await mapArea(page).getByRole("list", { name: "Night Market", exact: true }).getByRole("button").nth(2).click();

  await page.goBack();
  await expect(pinCard(page, "Night Market")).toHaveCount(0);
  await expect(tripHeading(page, marketSixTimes.trip.name)).toBeVisible();
  await page.goBack();
  await expectList(page);
});

// "anything else that opens over the trip ... closes it as it opens".
test.describe("closes as another layer opens, and back then closes that layer", () => {
  test.beforeEach(async ({ page }) => {
    await openEditTrip(page);
    await openFromList(page, editTrip.trip.name);
    await openCard(page, "Temple, 2 visits", "Temple");
  });

  // The exception: "A log's sheet on a phone ... only" leaves the card open; back closes the card first, then the sheet.
  test("a log's sheet leaves the card open, and back closes the card, then the sheet", async ({ page }) => {
    test.skip(!isPhone(), "Only a phone opens a log in a sheet");
    await logById(page, "lunch").click();
    await expect(page.getByRole("dialog", { name: "Garden", exact: true })).toBeVisible();
    await settle(page);
    await expectCardAtPin(page, "Temple", "Temple, 2 visits");

    await page.goBack();
    await expect(pinCard(page, "Temple")).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
    await page.goBack();
    await expectList(page);
  });

  test("the to-do list", async ({ page }) => {
    await openTodo(page);
    await expect(pinCard(page, "Temple")).toHaveCount(0);

    await page.goBack();
    await expect(todoHeading(page)).toHaveCount(0);
    await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
    await page.goBack();
    await expectList(page);
  });

  test("the photo viewer", async ({ page }) => {
    test.skip(isPhone(), "A phone opens the viewer from a sheet, itself a layer");
    await mainPhoto(logById(page, "morning")).click();
    await expect(page.locator(".viewer")).toBeVisible();
    await expect(pinCard(page, "Temple")).toHaveCount(0);

    await page.goBack();
    await expect(page.locator(".viewer")).toHaveCount(0);
    await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
    await page.goBack();
    await expectList(page);
  });
});

// "Choosing "Rename" on the card closes it as the rename dialog opens, so back never closes a card
// hidden under that dialog."
test("Rename on the card closes the card as its dialog opens, leaving no step behind", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openFromList(page, kyotoDay.trip.name);
  await openCard(page, "Temple");

  await renameOnCard(page).click();
  await expect(renameStep(page)).toBeVisible();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await renameStep(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(renameStep(page)).toHaveCount(0);
  await expect(pinCard(page, "Temple")).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});

// "A card opened over a layer that is already open (a desktop edit form, a log's sheet) closes
// first on back, then that layer."
test("a card opened over an open form or sheet closes first on back, then that layer", async ({ page }) => {
  await openEditTrip(page);
  await openFromList(page, editTrip.trip.name);
  const form = await openEdit(page, "morning", "Temple");
  if (isPhone()) {
    // The phone's form covers the map: a sheet is what is open under the card there.
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(saveButton(form)).toHaveCount(0);
  }
  await openCard(page, "Garden, 2 visits", "Garden");
  await shot(page, "pin-card-over-layer.png");

  await page.goBack();
  await expect(pinCard(page, "Garden")).toHaveCount(0);
  if (isPhone()) await expect(sheet(page)).toBeVisible();
  else await expect(saveButton(form)).toBeVisible();

  await page.goBack();
  if (isPhone()) await expect(sheet(page)).toHaveCount(0);
  else await expect(saveButton(form)).toHaveCount(0);
  await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();

  await page.goBack();
  await expectList(page);
});

// "the phone's sheet closing" keeps the card above its marker; the sheet's step goes, the card's stays.
test.describe("a card opened over a phone's sheet", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!isPhone(), "Only a phone opens a log in a sheet");
    await openEditTrip(page);
    await openFromList(page, editTrip.trip.name);
    await logById(page, "morning").click();
    await expect(sheet(page)).toBeVisible();
    await openCard(page, "Garden, 2 visits", "Garden");
  });

  const closings = [
    ["Close", async (page: Page) => { await sheet(page).getByRole("button", { name: "Close", exact: true }).click(); }],
    ["a swipe down", async (page: Page) => {
      const handle = await centre(page.locator(".sheet .sheet-handle"));
      await swipe(page, handle, { x: handle.x, y: handle.y + 400 }, { steps: 20, ms: 1000 });
    }],
  ] as const;

  for (const [way, close] of closings) {
    test(`stays at its pin when the sheet closes by ${way}, and back then closes it`, async ({ page }) => {
      await close(page);
      await expect(sheet(page)).toHaveCount(0);
      await settle(page);
      await expectCardAtPin(page, "Garden", "Garden, 2 visits");

      await page.goBack();
      await expect(pinCard(page, "Garden")).toHaveCount(0);
      await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
      await page.goBack();
      await expectList(page);
    });
  }

  test("closes when the to-do list opens after the sheet has closed", async ({ page }) => {
    await sheet(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(pinCard(page, "Garden")).toBeVisible();

    await openTodo(page);
    await expect(pinCard(page, "Garden")).toHaveCount(0);

    await page.goBack();
    await expect(todoHeading(page)).toHaveCount(0);
    await page.goBack();
    await expectList(page);
  });

  test("stays when a visit is chosen on it, the sheet moving to that visit", async ({ page }) => {
    await mapArea(page).getByRole("list", { name: "Garden", exact: true }).getByRole("button").nth(1).click();
    await expect(sheet(page)).toContainText("18:00");
    await settle(page);
    await expect(pinCard(page, "Garden")).toBeVisible();

    await page.goBack();
    await expect(pinCard(page, "Garden")).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await page.goBack();
    await expectList(page);
  });
});

// ---- Places changing under it (desktop: the phone's form covers the map)

/** Moves a desktop log to another place in its open form, without saving yet. */
async function choosePlace(page: Page, logId: string, place: string) {
  const form = await openEdit(page, logId, "");
  await placeButton(form).click();
  await choice(page, place).click();
  return form;
}

test("stays at its pin when another log's place changes and is saved", async ({ page }) => {
  test.skip(isPhone(), "On a phone the edit form covers the map");
  await openEditTrip(page);
  await openFromList(page, editTrip.trip.name);
  // The burst, with no place, goes to the Garden; the Temple's card is open over the form.
  const form = await choosePlace(page, "burst", "Garden");
  await openCard(page, "Temple, 2 visits", "Temple");

  await save(form);
  await expect(pin(page, "Garden, 3 visits")).toBeVisible();
  await settle(page);
  await expectCardAtPin(page, "Temple", "Temple, 2 visits");

  await page.goBack();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await expect(tripHeading(page, editTrip.trip.name)).toBeVisible();
  await page.goBack();
  await expectList(page);
});

// "When its place has no marker any more (it was removed, or its last log moved away), the card
// goes with it", and its step with it.
test("goes when its place loses its pin, leaving no step behind", async ({ page }) => {
  test.skip(isPhone(), "On a phone the edit form covers the map");
  const oneGarden: EditTrip = withLogs({ filetime: { placeId: "temple" } });
  await openEditTrip(page, oneGarden);
  await openFromList(page, oneGarden.trip.name);
  // The Garden's only log goes to the Temple; the Garden's card is open over the form.
  const form = await choosePlace(page, "lunch", "Temple");
  await openCard(page, "Garden");

  await save(form);
  await expect(pin(page, "Garden")).toHaveCount(0);
  await expect(pinCard(page, "Garden")).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});

// ---- Coverage of the cases a first pass left out

// "Selecting another marker moves the card to that marker rather than only closing it", at both
// sizes (the phone's own case, with its row scrolling, is above).
test("moves to another pin when it is selected", async ({ page }) => {
  await openStoredTrip(page, twelveStops);
  await openCard(page, "Stop 10");
  await settle(page);

  await pin(page, "Stop 3").click();
  await expect(pinCard(page, "Stop 3")).toBeVisible();
  await expect(pinCard(page, "Stop 10")).toHaveCount(0);
  await settle(page);
  await expectCardAtPin(page, "Stop 3");
});

// Its ways of closing take its step away (timeline.md, "Layout"): a wheel, and a flight to a log.
test("leaves the trip with one back after the card is closed by a wheel", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  await openFromList(page, kyotoDay.trip.name);
  await openCard(page, "Temple");

  await zoomInAt(page, "Temple", 1);
  await expect(pinCard(page, "Temple")).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});

test("leaves the trip with one back after the card is closed by the map flying to a log", async ({ page }) => {
  await openStoredTrip(page, kyotoThenTokyo);
  await openFromList(page, kyotoThenTokyo.trip.name);
  await zoomInAt(page, "Garden", async () => !(await inView(page, "Tokyo Tower")));
  await openCard(page, "Garden");
  await settle(page);

  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await expect(pinCard(page, "Garden")).toHaveCount(0);

  await page.goBack();
  await expectList(page);
});

// "anything else that opens over the trip ... closes it as it opens": also when the layer it was
// opened over has closed in the meantime and another of its kind opens (desktop: the form and the
// list leave the map in view).
test.describe("closes when a layer of the kind it was opened over opens again", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(isPhone(), "On a phone the edit form and the to-do list cover the map");
    await openEditTrip(page);
    await openFromList(page, editTrip.trip.name);
  });

  test("another log's edit form, after the first was cancelled", async ({ page }) => {
    const form = await openEdit(page, "morning", "Temple");
    await openCard(page, "Garden, 2 visits", "Garden");
    await cancelButton(form).click();
    await expect(saveButton(form)).toHaveCount(0);
    await expect(pinCard(page, "Garden")).toBeVisible();

    await openEdit(page, "note", "Temple");
    await expect(pinCard(page, "Garden")).toHaveCount(0);
  });

  test("the to-do list, after it was closed", async ({ page }) => {
    await openTodo(page);
    await openCard(page, "Garden, 2 visits", "Garden");
    await backToTrip(page);
    await expect(todoHeading(page)).toHaveCount(0);
    await expect(pinCard(page, "Garden")).toBeVisible();

    await openTodo(page);
    await expect(pinCard(page, "Garden")).toHaveCount(0);
  });
});

// "a point being picked" closes it as it opens: here picked from a desktop edit form's place.
test("closes as a point starts being picked from an edit form", async ({ page }) => {
  test.skip(isPhone(), "On a phone the edit form covers the map");
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "");
  await openCard(page, "Garden, 2 visits", "Garden");

  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await expect(pinCard(page, "Garden")).toHaveCount(0);
});

/** Drags the map until the pin stands at `to`, in a few drags since each starts on a bare spot. */
async function bringPinTo(page: Page, pinName: string, to: { x: number; y: number }): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const at = await settledCentre(pin(page, pinName));
    if (Math.hypot(to.x - at.x, to.y - at.y) < 4) return;
    await dragMap(page, to.x - at.x, to.y - at.y);
  }
}

/** What is drawn at a point: inside the card, inside `over`, or something else. */
async function drawnAt(page: Page, place: string, over: Locator, p: { x: number; y: number }): Promise<"card" | "over" | "other"> {
  const inCard = await pinCard(page, place).evaluate((el, q) => el.contains(document.elementFromPoint(q.x, q.y)), p);
  if (inCard) return "card";
  const inOver = await over.evaluate((el, q) => el.contains(document.elementFromPoint(q.x, q.y)), p);
  return inOver ? "over" : "other";
}

type Box = { x: number; y: number; width: number; height: number };
const middleOfOverlap = (a: Box, b: Box) => {
  const [l, r, t, bt] = [Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width), Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)];
  return l < r && t < bt ? { x: (l + r) / 2, y: (t + bt) / 2 } : undefined;
};

// "It is still below what floats over the map (the title, the tools, ...)". On a phone the trip's
// name and its round buttons float over the top of the map (timeline.md, "Layout"). With a log's
// sheet open the map is a strip under them, and a card opened before the sheet stays above its
// marker there, reaching up over them. (On the full map the card keeps clear of them; on a desktop
// the title, tools and menus are in the timeline's column beside the map, not over it.)
test.describe("in the strip above a phone's sheet, stays below what floats over the map", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!isPhone(), "Only a phone opens a log in a sheet; nothing floats over a desktop's map");
    await openEditTrip(page);
    // The Temple's pin near the top right corner, where a strip's card has least room.
    await bringPinTo(page, "Temple, 2 visits", { x: 370, y: 160 });
    await openCard(page, "Temple, 2 visits", "Temple");
    await settle(page);
    await logById(page, "morning").click();
    await expect(sheet(page)).toBeVisible();
    await settle(page);
    await expect(pinCard(page, "Temple")).toBeVisible();
  });

  const floating = [
    ["the trip's name", (page: Page) => page.locator(".trip-title")],
    ["the back button", (page: Page) => page.getByRole("button", { name: "Back to trips", exact: true })],
  ] as const;

  for (const [what, locate] of floating) {
    test(what, async ({ page }) => {
      const over = locate(page);
      const [c, t] = [await pinCard(page, "Temple").boundingBox(), await over.boundingBox()];
      if (!c || !t) throw new Error(`no card or no ${what} on screen`);
      const at = middleOfOverlap(c, t);
      expect(at, `the card reaches over ${what}`).toBeDefined();
      if (!at) return;
      await shot(page, "pin-card-in-strip.png");
      expect(await drawnAt(page, "Temple", over, at), `what is drawn where the card and ${what} meet`).toBe("over");
    });
  }
});

/**
 * A point on the card's own words (not a button or link of it) under which another pin lies, with
 * that pin's name; undefined when there is none.
 */
async function wordsOverPin(page: Page, place: string): Promise<{ x: number; y: number; pin: string } | undefined> {
  const words: Box[] = await pinCard(page, place).evaluate((card) => {
    const rects: { x: number; y: number; width: number; height: number }[] = [];
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim() || n.parentElement?.closest("button, a")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) rects.push({ x: r.x, y: r.y, width: r.width, height: r.height });
    }
    return rects;
  });
  const card = pinCard(page, place);
  for (const other of await mapArea(page).getByRole("button").all()) {
    if (await card.evaluate((el, o) => el.contains(o), await other.elementHandle())) continue;
    const name = (await other.getAttribute("aria-label")) ?? "";
    if (!name) continue;
    const b = await other.boundingBox();
    if (!b) continue;
    for (const w of words) {
      const at = middleOfOverlap(w, b);
      if (at) return { ...at, pin: name };
    }
  }
  return undefined;
}

// "a pin near the selected one never covers the card or takes a tap meant for it", for a card with
// nothing to press where the tap lands: its words. Rename is not offered in the demo, nor while a
// desktop edit form is open (map.md, "Editing a place").
test("a tap on a card's words where another pin lies under them leaves the card open, at its pin", async ({ page }) => {
  test.setTimeout(180_000);
  let place: string;
  let target: { x: number; y: number; pin: string } | undefined;
  if (isPhone()) {
    // The demo: Haneda Airport's card, the map zoomed in on it until Tsukiji, just north, lies
    // under the card's words.
    await page.goto("/?demo");
    await expect(page.locator("[data-log-id]").first()).toBeVisible();
    place = "Haneda Airport";
    await zoomInAt(page, place, async () => (await apart(page, place, "Tsukiji Outer Market")) >= 40);
    for (let notches = 0; notches < 10 && !target; notches++) {
      if (notches > 0) await zoomInAt(page, place, 1);
      await openCard(page, place);
      await settle(page);
      target = await wordsOverPin(page, place);
    }
  } else {
    // The Nara week, with the edit form of its first log open.
    await openStoredTrip(page, closeSpots);
    await titleButton(logById(page, "p00")).click();
    await editButton(logById(page, "p00")).click();
    await expect(saveButton(logById(page, "p00"))).toBeVisible();
    place = nara;
    await openCard(page, place);
    await settle(page);
    target = await wordsOverPin(page, place);
  }
  await expect(renameOnCard(page)).toHaveCount(0);
  expect(target, "another pin lies under the card's words").toBeDefined();
  if (!target) return;
  await shot(page, "pin-card-words-over-pin.png");

  const before = await pinCard(page, place).boundingBox();
  if (isPhone()) await page.touchscreen.tap(target.x, target.y);
  else await page.mouse.click(target.x, target.y);
  await settle(page);

  await expect(pinCard(page, place)).toBeVisible();
  await expect(mapArea(page).getByText(target.pin.replace(/, \d+ visits$/, ""), { exact: true })).toHaveCount(0);
  const after = await pinCard(page, place).boundingBox();
  expect(after && before && Math.hypot(after.x - before.x, after.y - before.y), "the card stays where it was").toBeLessThan(3);
});
