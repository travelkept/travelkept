import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { runInApp } from "./android-helpers";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { backToTrip, expectButtonsOnOwnLine, onPhone, openTodo, renameTo, shot, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { makeCurrent, mapArea } from "./map-helpers";

// "Open in maps", which opens a place with no name at its point in a map app, for the user to read
// its name there and come back to name it:
// - spec/features/photo-import.md, "Dealing with the to-do list" (not offered in the read-only
//   view or the demo; unlike the list's other actions it does not wait while the trip has work
//   running) and "Name places" (beside "Type a name" on every row, with candidates or without; in
//   mainland China Amap's own androidamap: link in the Android app and Amap's marker page in a new
//   tab in a browser; elsewhere a geo: link in the Android app and Google Maps in a new tab in a
//   browser; the point to six
//   decimals; the list stays as it was; it changes nothing in the trip);
// - spec/features/map.md, "Editing a place" (the pin card of a place with no name offers it beside
//   "Rename"; not in the read-only view or the demo, or while a log's edit form is open; it does
//   not wait while the trip has work running);
// - spec/platform.md, "The Android app" (a geo: link is handed to Android, which offers the map apps;
//   an androidamap: link goes to the Amap app).
// How the link is built for every point is in src/platform/map-link.test.ts.
//
// What the screens are expected to offer: a link (role link) named "Open in maps", never disabled.
// A web page opens with target="_blank" and rel holding "noopener"; a geo: link has no target.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- The trip: two days in Shanghai, December 2026 (as in both-name-unnamed.spec.ts)

interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}
const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const dec3 = "2026-12-03";
const dec4 = "2026-12-04";

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
}
const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

let hashes = 0;
const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "7").padEnd(64, "d"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};
const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: lane, unnamed, no candidates, 14:20, two photos; corner, unnamed, with two
 *   candidates, 16:05, one photo; The Bund, named, 18:30, one photo;
 * - Day 2, Fri 4 Dec: alley, a point picked by hand and never named, 11:10, one photo (visited
 *   once); back at the lane at 15:00, one photo (so the lane is visited twice).
 */
const shanghai = {
  schemaVersion: 1,
  trip: { id: "shanghai-maps", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
  places: [lane, corner, bund, alley],
  logs: [
    { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
    { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
    { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
    { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
    { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
  ],
  photos: [
    photo("l1", "lane-1", dec3, "14:20", lane),
    photo("l2", "lane-1", dec3, "14:25", lane),
    photo("c1", "corner-1", dec3, "16:05", corner),
    photo("b1", "bund-1", dec3, "18:30", bund),
    photo("a1", "alley-1", dec4, "11:10", alley),
    photo("l3", "lane-2", dec4, "15:00", lane),
  ],
} satisfies StoredTripJson;

async function openShanghai(page: Page): Promise<void> {
  await storeTrip(page, shanghai, Object.fromEntries(shanghai.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

const tripNow = async (page: Page) => (await savedTrip(page)).tripJson;

// ---- What the links are

const pair = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const googleHref = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${pair(p)}`;
const geoHref = (p: { lat: number; lng: number }) => `geo:${pair(p)}?q=${pair(p)}`;
/** Amap's own Android link to the places around the point, of the kinds a trip visits, the point marked as GPS's (dev=1) for Amap to convert. */
const amapAppHref = (p: { lat: number; lng: number }) =>
  `androidamap://arroundpoi?sourceApplication=TravelKept&keywords=${encodeURIComponent("美食|景点|购物|咖啡|酒店|交通")}&lat=${p.lat.toFixed(6)}&lon=${p.lng.toFixed(6)}&dev=1`;
/** Amap's marker page, longitude first, the point marked as GPS's for Amap to convert. */
const amapHref = (p: { lat: number; lng: number }) =>
  `https://uri.amap.com/marker?position=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&coordinate=wgs84&callnative=1&src=TravelKept`;

/** Answers every Google and Amap page with a stub, so following a link needs no network. */
async function stubMaps(page: Page): Promise<void> {
  for (const site of ["https://www.google.com/**", "https://uri.amap.com/**"]) {
    await page.context().route(site, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Map stub</title><p>Map stub</p>" }));
  }
}

/** Follows `link` and gives the tab it opened, once loaded. */
async function followToNewTab(page: Page, link: Locator): Promise<Page> {
  await expect(link).toBeVisible();
  const opened = page.waitForEvent("popup");
  await link.click();
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
}

// ---- What the screens offer

const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });
const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const laneRow = (page: Page) => rowAt(page, "14:20");
const cornerRow = (page: Page) => rowAt(page, "16:05");
const alleyRow = (page: Page) => rowAt(page, "11:10");
const typeANameIn = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
/** A place's pin, by the start of its name ("31.208, 121.464, 2 visits"). */
const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });

/** Whether two controls sit beside each other: on the same line, their middles within half a control's height. */
async function expectBeside(a: Locator, b: Locator): Promise<void> {
  const [boxA, boxB] = [await a.boundingBox(), await b.boundingBox()];
  if (!boxA || !boxB) throw new Error("a control is not on screen");
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(Math.abs(middle(boxA) - middle(boxB)), "on the same line").toBeLessThan(Math.max(boxA.height, boxB.height) / 2);
}

/**
 * The link wears the look of the button beside it: same height, same corners, and its words
 * centred top to bottom as the button's are.
 */
async function expectSameLook(link: Locator, button: Locator): Promise<void> {
  const look = (el: Locator) => el.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(node);
    const words = range.getBoundingClientRect();
    return {
      height: Math.round(box.height),
      radius: getComputedStyle(node).borderTopLeftRadius,
      wordsOffCentre: Math.abs(words.top + words.height / 2 - (box.top + box.height / 2)),
    };
  });
  const [a, b] = [await look(link), await look(button)];
  expect(a.height, "same height").toBe(b.height);
  expect(a.radius, "same corners").toBe(b.radius);
  expect(a.wordsOffCentre, "words centred").toBeLessThan(1.5);
  expect(b.wordsOffCentre, "words centred on the button").toBeLessThan(1.5);
}

async function expectAmapLink(link: Locator, place: { lat: number; lng: number }): Promise<void> {
  await expectWebLink(link, amapHref(place));
}

async function expectGoogleLink(link: Locator, place: { lat: number; lng: number }): Promise<void> {
  await expectWebLink(link, googleHref(place));
}

async function expectWebLink(link: Locator, href: string): Promise<void> {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /(^|\s)noopener(\s|$)/);
}

// ---- The to-do list's "Name places"

// "Name places": "'Open in maps', beside 'Type a name' on every row, with candidates or without";
// "in a browser it opens Google Maps at the point in a new tab"; "the point is the place's own ...
// to six decimals".
test("every row of 'Name places' offers 'Open in maps' beside 'Type a name', at the place's own point", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await expect(placeRows(page)).toHaveCount(3);
  await expect(candidateButtons(cornerRow(page))).toHaveCount(2);

  for (const [row, place] of [[laneRow(page), lane], [cornerRow(page), corner], [alleyRow(page), alley]] as const) {
    await expectAmapLink(openInMaps(row), place);
    await expect(openInMaps(row)).toHaveCount(1);
    await expectBeside(openInMaps(row), typeANameIn(row));
  }
  await expectSameLook(openInMaps(cornerRow(page)), candidateButtons(cornerRow(page)).first());
  await shot(page, "open-in-maps-todo.png");
});

// "Either way ... the list stays as it was"; "It changes nothing in the trip".
test("'Open in maps' on a row without candidates opens the point in a new tab, the list open and the trip unchanged", async ({ page }) => {
  await stubMaps(page);
  await openShanghai(page);
  await openTodo(page);
  const before = await tripNow(page);
  const address = page.url();

  const tab = await followToNewTab(page, openInMaps(laneRow(page)));
  expect(tab.url()).toBe(amapHref(lane));
  await expect(tab.getByText("Map stub")).toBeVisible();

  expect(page.url()).toBe(address);
  await expect(todoHeading(page)).toBeVisible();
  await expect(placeRows(page)).toHaveCount(3);
  await expect(laneRow(page)).toContainText("No nearby place found");
  await page.waitForTimeout(300);
  expect(await tripNow(page)).toEqual(before);
});

test("'Open in maps' on a row with candidates opens that place's point, its candidates still offered", async ({ page }) => {
  await stubMaps(page);
  await openShanghai(page);
  await openTodo(page);
  const before = await tripNow(page);

  const tab = await followToNewTab(page, openInMaps(cornerRow(page)));
  expect(tab.url()).toBe(amapHref(corner));

  await expect(todoHeading(page)).toBeVisible();
  await expect(candidateButtons(cornerRow(page))).toHaveCount(2);
  await page.waitForTimeout(300);
  expect(await tripNow(page)).toEqual(before);
});

// "In the Android app it is a geo: link to the point (geo:<lat>,<lng>?q=<lat>,<lng>), so Android
// offers the phone's map apps"; spec/platform.md, "The Android app". Not followed here: the
// browser under test has no app for geo: links.
// "In the Android app it opens the Amap app itself on its list of places around the point".
test("in the Android app, 'Open in maps' for a point in mainland China is Amap's list of places around it, opened in place", async ({ page }) => {
  await runInApp(page);
  await openShanghai(page);
  await openTodo(page);

  for (const [row, place] of [[laneRow(page), lane], [cornerRow(page), corner], [alleyRow(page), alley]] as const) {
    await expect(openInMaps(row)).toHaveAttribute("href", amapAppHref(place));
    await expect(openInMaps(row)).not.toHaveAttribute("target");
  }
  await backToTrip(page);
  await pinStarting(page, "31.208, 121.464").click();
  await expect(openInMaps(mapArea(page))).toHaveAttribute("href", amapAppHref(lane));
  await expect(openInMaps(mapArea(page))).not.toHaveAttribute("target");
});

// "all of it waits while the trip has work running, except 'Open in maps'"; map.md: "unlike it, it
// does not wait while the trip has work running". The work: a save of the trip held on its way to
// the disk, after a candidate names the corner.
test("'Open in maps' is still followed while the trip has work running, on the list and on the pin card", async ({ page }) => {
  await installWriteGate(page);
  await stubMaps(page);
  await openShanghai(page);
  await openTodo(page);
  await expect(typeANameIn(laneRow(page))).toBeEnabled();

  await holdWrites(page);
  await candidateButtons(cornerRow(page)).first().click();
  // Work is running: the list's other actions wait.
  await expect(typeANameIn(laneRow(page))).toBeDisabled();
  await expect(typeANameIn(alleyRow(page))).toBeDisabled();

  await expect(openInMaps(laneRow(page))).toBeEnabled();
  await expect(openInMaps(laneRow(page))).not.toHaveAttribute("aria-disabled", "true");
  await expect(openInMaps(laneRow(page))).toHaveAttribute("href", amapHref(lane));
  const fromList = await followToNewTab(page, openInMaps(laneRow(page)));
  expect(fromList.url()).toBe(amapHref(lane));
  await fromList.close();

  await backToTrip(page);
  await pinStarting(page, "31.208, 121.464").click();
  await expect(renameOnCard(page)).toBeDisabled();
  await expect(openInMaps(mapArea(page))).toBeEnabled();
  await expect(openInMaps(mapArea(page))).not.toHaveAttribute("aria-disabled", "true");
  const fromCard = await followToNewTab(page, openInMaps(mapArea(page)));
  expect(fromCard.url()).toBe(amapHref(lane));

  await releaseWrites(page);
  await expect(renameOnCard(page)).toBeEnabled();
});

// ---- The pin card (map.md, "Editing a place")

// "The pin card of a place with no name offers 'Open in maps' beside 'Rename'".
test("the pin card of an unnamed place visited twice offers 'Open in maps' beside 'Rename'", async ({ page }) => {
  await stubMaps(page);
  await openShanghai(page);
  await pinStarting(page, "31.208, 121.464, 2 visits").click();
  await expect(renameOnCard(page)).toBeVisible();
  await expectAmapLink(openInMaps(mapArea(page)), lane);
  await expectBeside(openInMaps(mapArea(page)), renameOnCard(page));
  await expectSameLook(openInMaps(mapArea(page)), renameOnCard(page));
  await shot(page, "open-in-maps-pin-card.png");

  const before = await tripNow(page);
  const tab = await followToNewTab(page, openInMaps(mapArea(page)));
  expect(tab.url()).toBe(amapHref(lane));
  await expect(renameOnCard(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await tripNow(page)).toEqual(before);
});

test("the pin card of an unnamed place visited once offers 'Open in maps' beside 'Rename'", async ({ page }) => {
  await openShanghai(page);
  const pin = pinStarting(page, "31.224, 121.446");
  await expect(pin).toHaveAccessibleName(/^31\.224, 121\.446$/);
  await pin.click();
  await expect(renameOnCard(page)).toBeVisible();
  await expectAmapLink(openInMaps(mapArea(page)), alley);
  await expectBeside(openInMaps(mapArea(page)), renameOnCard(page));
  await expectSameLook(openInMaps(mapArea(page)), renameOnCard(page));
});

test("a named place's pin card offers 'Rename' but not 'Open in maps'", async ({ page }) => {
  await openShanghai(page);
  await pinStarting(page, "The Bund").click();
  await expect(renameOnCard(page)).toBeVisible();
  await expect(openInMaps(mapArea(page))).toHaveCount(0);
});

// map.md, "Editing a place": "An empty name leaves the place unnamed".
test("a place whose name a rename cleared offers 'Open in maps' on its card", async ({ page }) => {
  await openShanghai(page);
  await pinStarting(page, "The Bund").click();
  await renameOnCard(page).click();
  await renameTo(page, "");

  // Rename closes the card as its dialog opens (map.md, "Map and timeline together"); selected
  // again, it shows the place by its coordinates.
  await expect(pinStarting(page, "31.240, 121.490")).toBeVisible();
  await expect(renameOnCard(page)).toHaveCount(0);
  await pinStarting(page, "31.240, 121.490").click();
  await expect(renameOnCard(page)).toBeVisible();
  await expectAmapLink(openInMaps(mapArea(page)), bund);
});

// "Like 'Rename' it is not offered ... while a log's edit form is open." On a phone the form is a
// sheet over the map, so the pin card cannot be reached while it is open.
test("the pin card does not offer 'Open in maps' while a log's edit form is open", async ({ page }) => {
  test.skip(onPhone(), "on a phone the edit form covers the map, so no pin card can be opened");
  await openShanghai(page);
  await openTodo(page);
  await typeANameIn(alleyRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();

  await pinStarting(page, "31.208, 121.464, 2 visits").click();
  await expect(mapArea(page).getByRole("list").getByRole("button")).toHaveCount(2);
  await expect(renameOnCard(page)).toHaveCount(0);
  await expect(openInMaps(mapArea(page))).toHaveCount(0);
});

// ---- The demo

// "None of it is offered in the read-only view or the demo"; map.md: "not offered in the read-only
// view or the demo". The demo trip (tests/demo-trip.ts) has a place with no name, "back-street".
test("the demo's to-do list does not offer 'Open in maps' on its places to name", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  await expect(placeRows(page).first()).toBeVisible();
  await expect(typeANameIn(namePlaces(page))).toHaveCount(0);
  await expect(openInMaps(page.locator("body"))).toHaveCount(0);
});

test("the demo's pin card of its place with no name does not offer 'Open in maps'", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  const current = mapArea(page).locator('button[aria-current="location"]');
  await expect(async () => {
    await makeCurrent(page, "back-street");
    await expect(current).toHaveAttribute("aria-label", /^34\.684, 135\.830/, { timeout: 1000 });
  }).toPass();
  const name = ((await current.getAttribute("aria-label")) ?? "").replace(/, \d+ visits$/, "");
  await current.click();
  await expect(mapArea(page).getByText(name, { exact: true })).toBeVisible();
  await expect(openInMaps(mapArea(page))).toHaveCount(0);
});

// ---- Outside mainland China ("Elsewhere, in the Android app it is a geo: link ...; in a browser it
// opens Google Maps at the point in a new tab"). Hong Kong is outside by the outline, though a few
// kilometres from Shenzhen.

const harbour: SavedPlace = { id: "harbour", lat: 22.29534, lng: 114.17222, source: "inferred" };
const hongKong = {
  schemaVersion: 1,
  trip: { id: "hong-kong-maps", name: "Hong Kong day", homeZone: "Asia/Shanghai" },
  places: [harbour],
  logs: [{ id: "harbour-1", time: at(dec3, "10:30"), createdAt: stamp, placeId: "harbour" }],
  photos: [photo("h1", "harbour-1", dec3, "10:30", harbour)],
} satisfies StoredTripJson;

async function openHongKong(page: Page): Promise<void> {
  await storeTrip(page, hongKong, { h1: "gps-and-zone.jpg" });
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

test("in a browser, 'Open in maps' for a point outside mainland China opens Google Maps in a new tab", async ({ page }) => {
  await stubMaps(page);
  await openHongKong(page);
  await openTodo(page);
  const row = rowAt(page, "10:30");
  await expectGoogleLink(openInMaps(row), harbour);
  const tab = await followToNewTab(page, openInMaps(row));
  expect(tab.url()).toBe(googleHref(harbour));

  await backToTrip(page);
  await pinStarting(page, "22.295, 114.172").click();
  await expectGoogleLink(openInMaps(mapArea(page)), harbour);
});

test("in the Android app, 'Open in maps' for a point outside mainland China is a geo: link, opened in place", async ({ page }) => {
  await runInApp(page);
  await openHongKong(page);
  await openTodo(page);
  const row = rowAt(page, "10:30");
  await expect(openInMaps(row)).toHaveAttribute("href", geoHref(harbour));
  await expect(openInMaps(row)).not.toHaveAttribute("target");

  await backToTrip(page);
  await pinStarting(page, "22.295, 114.172").click();
  await expect(openInMaps(mapArea(page))).toHaveAttribute("href", geoHref(harbour));
  await expect(openInMaps(mapArea(page))).not.toHaveAttribute("target");
});

// ---- The row's buttons ("Dealing with the to-do list": a row's buttons on a line of their own under
// its photos and words, each with its words on one line). Phones as narrow as 360 and 390 px, where
// the user saw "Open in / maps" and "Type a / name" beside the photos; and the desktop's panel.

for (const width of [360, 390]) {
  test(`at ${String(width)} px, each Name places row has its buttons on their own line, each on one line`, async ({ page }) => {
    test.skip(!onPhone(), "a phone's width");
    await page.setViewportSize({ width, height: 800 });
    await openShanghai(page);
    await openTodo(page);
    for (const row of [laneRow(page), cornerRow(page), alleyRow(page)]) {
      await expectButtonsOnOwnLine(row, ["Open in maps", "Type a name"]);
      await expectBeside(openInMaps(row), typeANameIn(row));
    }
    await shot(page, `open-in-maps-todo-${String(width)}.png`);
  });
}

test("on a desktop, each Name places row has its buttons on their own line, each on one line", async ({ page }) => {
  test.skip(onPhone(), "the desktop's panel");
  await openShanghai(page);
  await openTodo(page);
  for (const row of [laneRow(page), cornerRow(page), alleyRow(page)]) {
    await expectButtonsOnOwnLine(row, ["Open in maps", "Type a name"]);
  }
});
