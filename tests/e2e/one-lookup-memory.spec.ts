import { expect, test, type Page } from "@playwright/test";
import { openTodo } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths } from "./import-helpers";
import { candidateButtons as rowCandidates, expectNoMoreAsks } from "./look-up-again-shared";
import { dapuqiao, lane, openTrip, tianzifang, tripOf, type SavedPlace } from "./lookup-names-shared";
import { keepTrip, openWhileOff, reopen } from "./name-lookup-setting-shared";
import { busyFailure, expectAsks, lookAgainNow, lookUpAgain, namePlaces, placeRows, poiAsks, poiFromStart, setPoi, type Candidate, type Point } from "./poi-helpers";
import { candidateButtons, nearbyButton, openRename } from "./rename-helpers-shared";
import { cityAsks, cityFromStart, logBox, openShare, openTaiwan, points, shareLogs, storedTripJson, taiwanTrip } from "./share-helpers";
import { backToTrips, listHeading, storedJson, tripHeading } from "./trip-list-shared";

// Place lookups kept on the device, what a user sees of it (the plan's "PR B FINAL design (PM
// 09:08)", approved by the user; spec/features/map.md, "Map provider", "What is sent", "A busy
// service"; spec/features/photo-import.md, "Placing photos", "Looking up names", "When it looks",
// "Look up again"; spec/features/timeline.md, "Help with the name"; spec/features/sharing.md,
// "Cities"; spec/principles.md, "Own your data"):
//
// - each nearby-places answer is kept for its exact point, 30 days, and used by any trip: the same
//   photos imported into another trip ask nothing; a reload keeps it;
// - an answer of at most 15 things, with their points, is a complete 100 m circle: a place within
//   25 m of its centre is answered on the device. The fake's answers carry no points unless a test
//   gives them, so elsewhere only the exact point is reused (and the existing specs are unchanged);
// - a busy or failed answer is never kept;
// - "Look up again" and a second tap on "Nearby places" ask afresh;
// - cities are kept per 4-decimal cell (about 11 m), 60 days;
// - while "Look up names automatically" is Off, nothing is read from what is kept either;
// - the demo neither reads nor writes what is kept.
//
// Nothing here is on screen in a new way, so this runs once, at phone size. The fakes' calls count
// only what reached the service: src/main.tsx wraps the fakes with the kept lookups in e2e mode as
// in production (poi-helpers.ts and share-helpers.ts say how they are reached). The store's rules
// are in src/storage/lookup-store.test.ts, the wrappers' in src/providers/kept-lookups.test.ts;
// deleting trips in one-lookup-memory-delete.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const DAY = 86_400_000;
const now = new Date("2027-01-10T02:00:00Z");
const METERS_PER_DEGREE = 111_195;
/** A point `north` and `east` metres from `from`. */
const offset = (from: Point, north: number, east: number): Point => ({
  lat: from.lat + north / METERS_PER_DEGREE,
  lng: from.lng + east / (METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)),
});

/** A place at the lane's very point, in another trip, owed a lookup as an import's leftovers are. */
const laneAgain: SavedPlace = { ...lane, id: "lane-again" };
const firstWalk = tripOf("first-walk", "First walk", [{ place: lane, hhmm: "09:00" }]);
const secondWalk = tripOf("second-walk", "Second walk", [{ place: laneAgain, hhmm: "10:00" }]);
const found = [tianzifang, dapuqiao];
const foundNames = ["Tianzifang", "Dapuqiao Station"];
const laneOffers = ["Tianzifang · Attraction · 12 m", "Dapuqiao Station · Station · 64 m"];

const placeIn = async (page: Page, tripId: string, placeId: string) =>
  ((await storedJson(page, tripId)).places as SavedPlace[]).find((p) => p.id === placeId);
const offered = async (page: Page, tripId: string, placeId: string) => (await placeIn(page, tripId, placeId))?.candidates?.map((c) => c.name);

/** Goes back to the trip list and makes a new trip from it, in the same session. */
async function newTripFromList(page: Page, name: string): Promise<void> {
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

/** Imports one photo and closes the summary, which opens once naming places has ended. */
async function importAndClose(page: Page, file: string): Promise<void> {
  await chooseImport(page, fixturePaths([file]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await summary.getByRole("button", { name: "Close" }).click();
}

// ---- Points of interest: the exact point

// The user's case: the same photos imported into another trip.
test("the same photo imported into a second trip asks nothing, and its place is offered the same names", async ({ page }) => {
  await poiFromStart(page, { otherwise: found });
  await createTrip(page, "First day");
  await importAndClose(page, "gps-and-zone.jpg");
  await expectAsks(page, 1);

  await newTripFromList(page, "Second day");
  await importAndClose(page, "gps-and-zone.jpg");
  await openTodo(page);
  await expect(rowCandidates(placeRows(page).first())).toHaveText(laneOffers);
  await expectNoMoreAsks(page, 1);
});

test("a place at a point another trip already asked about is answered when its trip opens, asking nothing", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found }] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await expect.poll(() => offered(page, "first-walk", "lane")).toEqual(foundNames);

  await keepTrip(page, secondWalk);
  await reopen(page, "Second walk");
  await expect.poll(() => offered(page, "second-walk", "lane-again")).toEqual(foundNames);
  // Answered, so no longer owed a lookup (photo-import.md, "Looking up names").
  expect((await placeIn(page, "second-walk", "lane-again"))?.lookUp).toBeUndefined();
  // Saved as the live answer was: the candidates as the service gave them, nothing added.
  expect((await placeIn(page, "second-walk", "lane-again"))?.candidates).toEqual(found);
  await expectNoMoreAsks(page, 1);
});

// The fake's default answers carry no points, so a place even 5 m away is asked about: only the
// exact point is reused, and what the other specs expect of the fake stands.
test("with answers that give no points, a place 5 m from one asked about is asked about", async ({ page }) => {
  const fiveMetres: SavedPlace = { ...lane, id: "five", ...offset(lane, 3, 4) };
  await poiFromStart(page, { otherwise: found });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);

  await keepTrip(page, tripOf("five-away", "Five away", [{ place: fiveMetres, hhmm: "10:00" }]));
  await reopen(page, "Five away");
  await expectAsks(page, 2);
});

test("what was kept is still used after a reload", async ({ page }) => {
  await poiFromStart(page, { otherwise: found });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await expect.poll(() => offered(page, "first-walk", "lane")).toEqual(foundNames);

  await page.reload();
  await keepTrip(page, secondWalk);
  await page.goto(`/?trip=${secondWalk.trip.id}`);
  await expect(tripHeading(page, "Second walk")).toBeVisible();
  await expect.poll(() => offered(page, "second-walk", "lane-again")).toEqual(foundNames);
  await expectNoMoreAsks(page, 0);
});

// ---- Points of interest: a complete circle

/** Things near the lane, with their points, as Photon gives them: few enough to be a complete circle. */
type Placed = Candidate & { at: Point };
const withPoints = (from: Point): Placed[] => [
  { ...tianzifang, at: offset(lane, 12, 0), distanceMeters: 0 },
  { ...dapuqiao, at: offset(lane, -64, 0), distanceMeters: 0 },
].map((c) => ({ ...c, distanceMeters: Math.hypot((c.at.lat - from.lat) * METERS_PER_DEGREE, (c.at.lng - from.lng) * METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)) }))
  .filter((c) => c.distanceMeters <= 100)
  .sort((a, b) => a.distanceMeters - b.distanceMeters);

test("a place 20 m from one whose answer was a complete circle is answered on the device, by its own distances", async ({ page }) => {
  const twenty: SavedPlace = { ...lane, id: "twenty", ...offset(lane, 20, 0) };
  // The fake answers each point from the things' points: at the lane, and at any point asked.
  await poiFromStart(page, { byPoint: [{ at: lane, found: withPoints(lane) }, { at: twenty, found: withPoints(twenty) }] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);

  await keepTrip(page, tripOf("twenty-away", "Twenty away", [{ place: twenty, hhmm: "10:00" }]));
  await reopen(page, "Twenty away");
  await expect.poll(() => offered(page, "twenty-away", "twenty")).toEqual(["Tianzifang"]);
  await openTodo(page);
  // Tianzifang 8 m off from here; the station 84 m, beyond 75 m.
  await expect(rowCandidates(placeRows(page).first())).toHaveText(["Tianzifang · Attraction · 8 m"]);
  await expectNoMoreAsks(page, 1);
});

test("a place 30 m from a complete circle's centre is asked about", async ({ page }) => {
  const thirty: SavedPlace = { ...lane, id: "thirty", ...offset(lane, 30, 0) };
  await poiFromStart(page, { byPoint: [{ at: lane, found: withPoints(lane) }, { at: thirty, found: withPoints(thirty) }] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);

  await keepTrip(page, tripOf("thirty-away", "Thirty away", [{ place: thirty, hhmm: "10:00" }]));
  await reopen(page, "Thirty away");
  await expectAsks(page, 2);
});

// ---- Answers that did not come (map.md, "A busy service")

test.describe("an answer that did not come", () => {
  for (const [what, fail] of [["busy", busyFailure], ["failed", { name: "Error", message: "Overpass answered 500" }]] as const) {
    test(`a ${what} answer is not kept: the same point in another trip is asked about`, async ({ page }) => {
      await poiFromStart(page, { fail });
      await openTrip(page, firstWalk);
      await expectAsks(page, 1);

      await setPoi(page, { otherwise: found });
      await keepTrip(page, secondWalk);
      // Back to the list closes the first trip, whose schedule would ask again.
      await reopen(page, "Second walk");
      await expect.poll(() => offered(page, "second-walk", "lane-again")).toEqual(foundNames);
      const asks = await poiAsks(page);
      expect(asks.length).toBeGreaterThan(1);
      expect(asks.at(-1)?.points).toEqual([{ lat: lane.lat, lng: lane.lng }]);
    });
  }
});

// ---- 30 days (the design: places 30, cities 60)

test.describe("after 30 days", () => {
  test("an answer kept 29 days is still used", async ({ page }) => {
    await page.clock.setFixedTime(now);
    await poiFromStart(page, { otherwise: found });
    await openTrip(page, firstWalk);
    await expectAsks(page, 1);
    await expect.poll(() => offered(page, "first-walk", "lane")).toEqual(foundNames);

    await page.clock.setFixedTime(new Date(now.getTime() + 29 * DAY));
    await openTrip(page, secondWalk);
    await expect.poll(() => offered(page, "second-walk", "lane-again")).toEqual(foundNames);
    await expectNoMoreAsks(page, 0);
  });

  test("an answer kept more than 30 days is asked for again", async ({ page }) => {
    await page.clock.setFixedTime(now);
    await poiFromStart(page, { otherwise: found });
    await openTrip(page, firstWalk);
    await expectAsks(page, 1);
    await expect.poll(() => offered(page, "first-walk", "lane")).toEqual(foundNames);

    await page.clock.setFixedTime(new Date(now.getTime() + 31 * DAY));
    await openTrip(page, secondWalk);
    const [ask] = await expectAsks(page, 1);
    expect(ask?.points).toEqual([{ lat: lane.lat, lng: lane.lng }]);
  });
});

// ---- Asking afresh

// photo-import.md, "Look up again": "Because the user asked"; the design: it forgets the point and
// any circle holding it.
test("'Look up again' asks the service again about a place whose answer was kept, and shows the new answer", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();

  await setPoi(page, { otherwise: found });
  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 2);
  await expect(rowCandidates(placeRows(page).first())).toHaveText(laneOffers);
});

test("'Look up again' asks again for a place a kept circle held", async ({ page }) => {
  const twenty: SavedPlace = { ...lane, id: "twenty", ...offset(lane, 20, 0) };
  await poiFromStart(page, { byPoint: [{ at: lane, found: withPoints(lane) }, { at: twenty, found: [] }] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await keepTrip(page, tripOf("twenty-away", "Twenty away", [{ place: { id: "twenty", lat: twenty.lat, lng: twenty.lng, source: "inferred" }, hhmm: "10:00" }]));
  await reopen(page, "Twenty away");
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  const asks = await expectAsks(page, 2);
  expect(asks[1]?.points).toEqual([{ lat: twenty.lat, lng: twenty.lng }]);
});

// "Look up again asks again, even when the first try is busy, then the retry": "Look again now"
// reaches the service too, not the answer kept before.
test("'Look up again' that finds the service busy asks again on 'Look again now', not what was kept", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await openTodo(page);

  await setPoi(page, { fail: busyFailure });
  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 2);
  await expect(namePlaces(page).getByRole("status")).toContainText("The place-lookup service is busy");

  await setPoi(page, { otherwise: found });
  await lookAgainNow(page).click();
  const asks = await expectAsks(page, 3);
  expect(asks[2]?.points).toEqual([{ lat: lane.lat, lng: lane.lng }]);
  await expect(rowCandidates(placeRows(page).first())).toHaveText(laneOffers);
});

// timeline.md, "Help with the name": "Tapping 'Nearby places' again asks again."
test("a second tap on 'Nearby places' asks the service again, and shows what it now finds", async ({ page }) => {
  const first = { name: "Longshan Temple", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W9001" };
  const second = { name: "Herb Lane", tag: "shop=herbalist", distanceMeters: 18, providerId: "osm:N9002" };
  await poiFromStart(page, { otherwise: [first] });
  const form = await openRename(page);
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(["Longshan Temple · Place of worship · 0 m"]);
  // The first tap may be answered from what is kept; nothing was, so it asked.
  const before = (await poiAsks(page)).length;

  await setPoi(page, { otherwise: [second] });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(["Herb Lane · Herbalist · 18 m"]);
  await expectAsks(page, before + 1);
});

// photo-import.md, "Turned off by the user": while Off no lookup is made, so nothing kept is read
// either: the place is saved unnamed, with no candidates.
test("while 'Look up names automatically' is Off, a place at a point whose answer is kept gets nothing from it", async ({ page }) => {
  await poiFromStart(page, { otherwise: found });
  await openTrip(page, firstWalk);
  await expectAsks(page, 1);
  await expect.poll(() => offered(page, "first-walk", "lane")).toEqual(foundNames);

  await openWhileOff(page, secondWalk);
  await page.waitForTimeout(500);
  await expectNoMoreAsks(page, 0);
  expect((await placeIn(page, "second-walk", "lane-again"))?.candidates).toBeUndefined();
  await openTodo(page);
  await expect(placeRows(page).first()).toContainText("No suggested names");
  await expect(rowCandidates(placeRows(page).first())).toHaveCount(0);
});

// ---- Cities (sharing.md, "Cities"): per 4-decimal cell, 60 days

test.describe("cities", () => {
  test.use({ timezoneId: "Asia/Taipei" });

  const again = (at: { lat: number; lng: number }) => {
    const trip = taiwanTrip((places) => Object.assign(places.find((p) => p.id === "t101") ?? {}, at));
    trip.trip = { ...trip.trip, id: "taiwan-again", name: "Taiwan again" };
    return trip;
  };

  // The design's last test: two city lookups 5 m apart make one request.
  test("a place 5 m from one whose city was found in another trip, in the same cell, is not asked about, and keeps the city", async ({ page }) => {
    const fiveMetres = offset(points.taipei101, 3, 4);
    expect(fiveMetres.lat.toFixed(4)).toBe(points.taipei101.lat.toFixed(4));
    expect(fiveMetres.lng.toFixed(4)).toBe(points.taipei101.lng.toFixed(4));
    await cityFromStart(page);
    await openTaiwan(page);
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
    await expect.poll(async () => (await storedTripJson(page)).places.find((p) => p.id === "t101")?.city).toMatchObject({ name: "臺北市" });

    await openTaiwan(page, again(fiveMetres));
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await storedTripJson(page, "taiwan-again")).places.find((p) => p.id === "t101")?.city).toMatchObject({ name: "臺北市" });
    expect(await cityAsks(page)).toEqual([]);
  });

  test("a place 0.0002° away, in another cell, is asked about", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);

    await openTaiwan(page, again({ lat: points.taipei101.lat + 0.0002, lng: points.taipei101.lng }));
    const dialog = await openShare(page);
    await logBox(dialog, "Taipei 101").click();
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
  });

  test("a city lookup more than 60 days old is asked again", async ({ page }) => {
    await page.clock.setFixedTime(now);
    await cityFromStart(page);
    await openTaiwan(page);
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);

    await page.clock.setFixedTime(new Date(now.getTime() + 61 * DAY));
    await openTaiwan(page, again(points.taipei101));
    const dialog = await openShare(page);
    await logBox(dialog, "Taipei 101").click();
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
  });

  test("a failed city lookup is not kept", async ({ page }) => {
    await cityFromStart(page, { fail: "Failed to fetch" });
    await openTaiwan(page);
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);

    await page.evaluate(() => {
      const fake = (window as unknown as { cityLookup: { fail(e: Error | undefined): void; answer(found: string): void } }).cityLookup;
      fake.fail(undefined);
      fake.answer("臺北市");
    });
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(2);
  });
});

// ---- The demo (memory is given only to the device's own trips)

test.describe("the demo", () => {
  /** The names at the top of the app's storage, read straight from the browser. */
  const topNames = (page: Page) =>
    page.evaluate(async () => {
      const top = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
      const all: string[] = [];
      for await (const name of top.keys()) all.push(name);
      return all;
    });

  test("keeps nothing on the device from the cities it looks up", async ({ page }) => {
    await cityFromStart(page);
    await page.goto("/?demo");
    await expect(page.getByRole("heading", { name: "Japan & Hawaii" })).toBeVisible();
    await shareLogs(page, "Nara Park");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
    await page.waitForTimeout(500);
    expect(await topNames(page)).not.toContain(".lookups");
  });

  test("reads nothing kept: a city found for a trip of the device's own is asked for again", async ({ page }) => {
    await cityFromStart(page);
    // A trip of the device's own with a place at the demo's Nara Park (tests/demo-trip.ts).
    await openTaiwan(page, taiwanTrip((places) => Object.assign(places.find((p) => p.id === "t101") ?? {}, { lat: 34.685, lng: 135.843 })));
    await shareLogs(page, "Taipei 101");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);

    await page.goto("/?demo");
    await expect(page.getByRole("heading", { name: "Japan & Hawaii" })).toBeVisible();
    await shareLogs(page, "Nara Park");
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
  });
});
