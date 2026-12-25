import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { runInApp } from "./android-helpers";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { backToTrip, openTodo, renameTo, todoHeading } from "./edit-helpers";
import { makeCurrent, mapArea } from "./map-helpers";
import { at, dec3, type SavedPlace, lane, corner, bund, alley, photo, stamp, openShanghai, tripNow, amapHref, stubMaps, followToNewTab, openInMaps, namePlaces, placeRows, rowAt, laneRow, cornerRow, alleyRow, typeANameIn, candidateButtons, pinStarting, renameOnCard, expectAmapLink, expectWebLink } from "./open-in-maps-shared";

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

// ---- What the links are

const pair = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const googleHref = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${pair(p)}`;
const geoHref = (p: { lat: number; lng: number }) => `geo:${pair(p)}?z=18&q=${pair(p)}`;
/** Amap's own Android link to a pin at the point, named by the point itself and marked as GPS's (dev=1) for Amap to convert. */
const amapAppHref = (p: { lat: number; lng: number }) =>
  `androidamap://viewMap?sourceApplication=TravelKept&poiname=${pair(p)}&lat=${p.lat.toFixed(6)}&lon=${p.lng.toFixed(6)}&dev=1`;

async function expectGoogleLink(link: Locator, place: { lat: number; lng: number }): Promise<void> {
  await expectWebLink(link, googleHref(place));
}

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

// "In the Android app it is a geo: link to the point (geo:<lat>,<lng>?z=18&q=<lat>,<lng>), so Android
// offers the phone's map apps"; spec/platform.md, "The Android app". Not followed here: the
// browser under test has no app for geo: links.
// "In the Android app it opens the Amap app itself with a pin at the point".
test("in the Android app, 'Open in maps' for a point in mainland China is Amap's pin at the point, opened in place", async ({ page }) => {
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
