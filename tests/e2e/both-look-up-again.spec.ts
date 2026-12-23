import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { openTodo } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { goOffline, mapArea } from "./map-helpers";
import {
  busyFailure, busyLine, carried, expectAsks, foundNote, lookAgainNow, lookUpAgain, namePlaces, offlineLine, placeRows, poiAsks, poiFromStart, setPoi, statusLine, typeAName,
  type Candidate, type PointAnswer,
} from "./poi-helpers";
import { boxesNow } from "./layout-helpers";

// "Look up again" on the to-do list:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Name places": "Without
//   candidates ... The user can have such rows looked up again ("Look up again")"; "Look up
//   again" (shown when the group has rows without candidates and no place on the list is owed a
//   lookup, at the top of the group where the status line would be; asks about every unnamed
//   place on the list with no candidates, however it came to have none; marks them owed, saved;
//   looks them up as "Look again now" does; answers applied by the usual rule; not in the demo;
//   waits while the trip has other work running); "Looking up names", "When it looks" and "One
//   status line" (what the lookup it starts says and does);
// - spec/trip-format.md, "trip.json" (`lookUp: true`, "including one the user asked to look up
//   again");
// - spec/principles.md: working offline, and nothing silently dropped.
// The rule of which places it marks is in src/domain/place-names.test.ts
// ("placesToLookUpAgain and markToLookUpAgain").
//
// What the screen is expected to offer, by role and name: a button "Look up again" in the "Name
// places · N" group, above its rows (and above "Name places with an assistant"), disabled while the
// trip has other work running. The rest is as tests/e2e/both-lookup-names.spec.ts says: the status
// line (role "status") at the top of the group, the rows' "Looking up", "Waiting", "Waiting for
// network" and "No nearby place found", and no "Found names" note, since the app names no
// place on its own.
//
// The trips here are as one saved before the mark existed: their unnamed places carry no `lookUp`
// and no candidates, so opening them asks nothing.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- What the service finds

const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };
const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };
const shikumen: Candidate = { name: "Shikumen House", tag: "tourism=museum", distanceMeters: 9, providerId: "osm:W3003" };
const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };
const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

// ---- The trip

const dec3 = "2026-12-03";
const at = (hhmm: string) => ({ instant: new Date(`${dec3}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}

let hashes = 0;
/** A trip with one log at each place, at the times given, each with one photo taken there. */
function tripOf(id: string, name: string, stops: { place: SavedPlace; hhmm: string }[]): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id, name, homeZone: "Asia/Shanghai" },
    places: stops.map((s) => s.place),
    logs: stops.map((s) => ({ id: `${s.place.id}-log`, time: at(s.hhmm), createdAt: stamp, placeId: s.place.id })),
    photos: stops.map((s) => {
      hashes += 1;
      return { id: `${s.place.id}-photo`, logId: `${s.place.id}-log`, contentHash: String(hashes).padStart(12, "5").padEnd(64, "e"), time: at(s.hhmm), timeSource: "metadata", coords: { kind: "present", lat: s.place.lat, lng: s.place.lng } };
    }),
  } satisfies StoredTripJson;
}

// A walk in Shanghai saved before the mark existed: a lane never asked about, a corner with
// candidates, a market answered with nothing by an older version (no candidates kept), a place whose
// name the user cleared, and one named. None carries `lookUp`.
const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const market: SavedPlace = { id: "market", lat: 31.2301, lng: 121.4702, source: "inferred" };
const cleared: SavedPlace = { id: "cleared", lat: 31.2405, lng: 121.4905, source: "search" };
const bund: SavedPlace = { id: "bund", lat: 31.245, lng: 121.495, name: "The Bund", source: "search" };
const olderWalk = tripOf("older-walk", "Older walk", [
  { place: lane, hhmm: "09:00" },
  { place: corner, hhmm: "10:00" },
  { place: market, hhmm: "12:00" },
  { place: cleared, hhmm: "14:00" },
  { place: bund, hhmm: "15:00" },
]);
/** The places "Look up again" asks about: every unnamed place on the list without candidates. */
const toAsk = [lane, market, cleared];
/**
 * What the service finds for them: the lane one place within 30 m and one farther, the market two
 * farther off, the cleared place one within 30 m.
 */
const walkAnswers: PointAnswer[] = [
  { at: lane, found: [dapuqiao, tianzifang] },
  { at: market, found: [dapuqiao, xintiandi] },
  { at: cleared, found: [shikumen] },
];

async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

// ---- What the screens offer

/** A row of "Name places", by its first visit's time. */
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const laneRow = (page: Page) => rowAt(page, "09:00");
const cornerRow = (page: Page) => rowAt(page, "10:00");
const marketRow = (page: Page) => rowAt(page, "12:00");
const clearedRow = (page: Page) => rowAt(page, "14:00");
const askedRows = (page: Page) => [laneRow(page), marketRow(page), clearedRow(page)];
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const button = (page: Page) => lookUpAgain(namePlaces(page));
const noneFound = "No nearby place found";

const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** A row owed no lookup says nothing found and nothing of looking up. */
async function expectNotLooking(row: Locator): Promise<void> {
  await expect(row).toContainText(noneFound);
  await expect(row).not.toContainText(/Waiting|Looking up/);
}

/** Checks the fake is not asked again within a moment, at the count it has now. */
async function expectNoMoreAsks(page: Page, n: number): Promise<void> {
  await page.waitForTimeout(500);
  expect((await poiAsks(page)).length, "no further ask").toBe(n);
}

/** Makes writing trip.json wait while the page has `holdSaving`, or fail while it has `failSaving`. */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      return create.call(this, options);
    };
  });
}

// ---- When it shows

// "Places saved before the mark existed carry none and are not looked up by the app on its own";
// "Look up again": "When the group has rows without candidates and no place on the list is owed a
// lookup, a "Look up again" button sits at the top of the group, where the status line would be."
test("a trip saved before the mark asks nothing as it opens, and 'Look up again' sits at the top of 'Name places'", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);

  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await expect(button(page)).toBeVisible();
  await expect(button(page)).toBeEnabled();
  await expect(statusLine(page)).toHaveCount(0);
  for (const row of askedRows(page)) {
    await expectNotLooking(row);
    // On the group, not on a row.
    await expect(lookUpAgain(row)).toHaveCount(0);
  }

  // At the top of the group: above its rows and above "Name places with an assistant".
  const assistant = namePlaces(page).getByRole("button", { name: "Name places with an assistant", exact: true });
  await expect(assistant).toBeVisible();
  // Read together, so a list still scrolling cannot move one between the reads.
  const [top, firstRow, assistantBox] = await boxesNow(button(page), placeRows(page).first(), assistant);
  expect(top?.y ?? Infinity, "above the rows").toBeLessThan(firstRow?.y ?? -Infinity);
  expect(top?.y ?? Infinity, "above the assistant's button").toBeLessThan(assistantBox?.y ?? -Infinity);

  // Opening asked nothing, and marked nothing.
  for (const p of toAsk) expect((await savedPlace(page, p.id))?.lookUp).toBeUndefined();
  await button(page).scrollIntoViewIfNeeded();
  await shot(page, "look-up-again-button.png");
});

// "When the group has rows without candidates": a group whose rows all offer candidates has nothing to ask about.
test("a group whose every row offers candidates shows no 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, tripOf("corner-only", "Corner only", [{ place: corner, hhmm: "10:00" }, { place: bund, hhmm: "15:00" }]));

  await openTodo(page);
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(button(page)).toHaveCount(0);
});

// "and no place on the list is owed a lookup": while one is owed, the status line is there instead.
test("while a place on the list is owed a lookup, there is no 'Look up again', only the status line", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  const owedLane: SavedPlace = { ...lane, lookUp: true };
  await openTrip(page, tripOf("one-owed", "One owed", [{ place: owedLane, hhmm: "09:00" }, { place: market, hhmm: "12:00" }]));

  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expectNotLooking(marketRow(page));
  await expect(button(page)).toHaveCount(0);
});

// ---- Pressing it

// "It asks about every unnamed place on the list that has no candidates, however it came to have
// none: never asked, answered with nothing found, a name the user cleared ... It marks them as
// owed a lookup ... and looks them up as "Look again now" does"; "Looking up names": "The app looks
// them up all at once ... in as few asks of the service as it can"; "Because the user asked, each
// answer is applied by the usual rule: the candidates become the row's choices"; the app names no
// place on its own. "One status line": "while looking: "Looking up names for 3 places…"".
test("pressing it asks once about every row without candidates, and offers each its choices, one place within 30 m included, naming none", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers, afterMs: 1500 });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 3 places…");
  for (const row of askedRows(page)) await expect(row).toContainText("Looking up");
  await expect(cornerRow(page)).not.toContainText("Looking up");
  await expect(button(page)).toHaveCount(0);
  await shot(page, "look-up-again-looking.png");

  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, toAsk), "one ask carrying every place without candidates").toBe(true);

  // Every row stays and offers what was found: the cleared place its one close place too.
  await expect(laneRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(laneRow(page))).toHaveText(["Tianzifang · Attraction · 12 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(clearedRow(page)).toContainText("A place nearby");
  await expect(clearedRow(page)).not.toContainText("not close enough");
  await expect(candidateButtons(clearedRow(page))).toHaveText(["Shikumen House · Museum · 9 m"]);
  await expect(marketRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(marketRow(page))).toHaveText(["Xintiandi · Attraction · 45 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  // Every row offers candidates: nothing left to look up again, and no line.
  await expect(button(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);
  await expectNoMoreAsks(page, 1);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang, dapuqiao]);
  expect(await savedPlace(page, "lane")).toEqual({ id: "lane", lat: lane.lat, lng: lane.lng, source: "inferred", candidates: [tianzifang, dapuqiao] });
  expect(await savedPlace(page, "cleared")).toEqual({ id: "cleared", lat: cleared.lat, lng: cleared.lng, source: "search", candidates: [shikumen] });
  expect(await savedPlace(page, "market")).toEqual({ id: "market", lat: market.lat, lng: market.lng, source: "inferred", candidates: [xintiandi, dapuqiao] });

  // Tapping the one offered names the place, which keeps its source.
  await candidateButtons(clearedRow(page)).click();
  await expect(clearedRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "cleared"))?.name).toBe("Shikumen House");
  expect(await savedPlace(page, "cleared")).toEqual({ id: "cleared", lat: cleared.lat, lng: cleared.lng, name: "Shikumen House", providerId: "osm:W3003", source: "search" });
});

// "A place with candidates is not asked about again: its row already offers them"; only unnamed
// places on the list are asked about.
test("pressing it does not ask about a row with candidates or a named place, and leaves them as they were", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  const [ask] = await expectAsks(page, 1);
  const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
  expect(ask?.points.some((p) => near(p, corner)), "the corner, with candidates, not asked about").toBe(false);
  expect(ask?.points.some((p) => near(p, bund)), "the named place not asked about").toBe(false);
  await expect(candidateButtons(laneRow(page))).toHaveText(["Tianzifang · Attraction · 12 m"]);

  await expect(candidateButtons(cornerRow(page))).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang]);
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "bund")).toEqual(bund);
});

// "One status line": the note on the trip page is for places the lookup named, and it names none.
test("after a press that finds places to choose from, no 'Found names' note appears", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  await expectAsks(page, 1);
  await expect(clearedRow(page)).toContainText("A place nearby");
  await expect(statusLine(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(foundNote(page)).toHaveCount(0);
});

// "with none the row stays, "No nearby place found", no longer owed, so the button shows again."
test("when the service finds nothing, the rows stay 'No nearby place found', owed nothing, and the button shows again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, toAsk)).toBe(true);
  await expect(button(page)).toBeVisible();
  await expect(button(page)).toBeEnabled();
  for (const row of askedRows(page)) await expectNotLooking(row);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(foundNote(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([undefined, undefined, undefined]);
  await expectNoMoreAsks(page, 1);

  // The user can ask again.
  await setPoi(page, { byPoint: walkAnswers });
  await button(page).click();
  const asks = await expectAsks(page, 2);
  expect(carried(asks[1], toAsk)).toBe(true);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
});

// "looks them up as "Look again now" does: the same asks, status line, waits while busy and looks
// again on the same schedule, the rows saying what looking up says about them"; "One status line":
// "busy ... "The place-lookup service is busy, looking again in 0:59" ... with "Look again now";
// the rows say "Waiting""; "It marks them as owed a lookup, saved with each place";
// spec/trip-format.md: `lookUp: true` "including one the user asked to look up again".
test("a busy service after pressing shows the busy line and rows 'Waiting', keeps the marks across a reload, and looks again after a minute", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, olderWalk);
  await expectNoMoreAsks(page, 0);
  await openTodo(page);

  await button(page).click();
  const [first] = await expectAsks(page, 1);
  expect(carried(first, toAsk)).toBe(true);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (const row of askedRows(page)) {
    await expect(row).toContainText("Waiting");
    await expect(row).not.toContainText("Waiting for network");
  }
  await expect(cornerRow(page)).not.toContainText("Waiting");
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "look-up-again-busy.png");

  // Saved with each place; the others untouched.
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([true, true, true]);
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "bund")).toEqual(bund);

  // On the same schedule: again after a minute.
  await page.clock.fastForward(55_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(6_000);
  const asks = await expectAsks(page, 2, "asked again after a minute");
  expect(carried(asks[1], toAsk)).toBe(true);

  // The marks survive a reload: the trip looks them up as it opens, and shows no button.
  await page.reload();
  await expect(logById(page, "lane-log")).toBeVisible();
  const [reopened] = await expectAsks(page, 1, "asked once as the trip opened again");
  expect(carried(reopened, toAsk)).toBe(true);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(button(page)).toHaveCount(0);
});

// "One status line": "offline, before or during an ask: "No network, will look again when
// connected"; the rows say "Waiting for network""; "When it looks": "when the device comes back
// online"; spec/principles.md, working offline: the marks are saved on the device.
test("pressing it offline saves the marks, says it will look again when connected, and looks them up back online", async ({ page, context }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await goOffline(page, context);
  await button(page).click();
  await expect(statusLine(page)).toContainText(offlineLine);
  for (const row of askedRows(page)) await expect(row).toContainText("Waiting for network");
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNoMoreAsks(page, 0);
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([true, true, true]);

  await context.setOffline(false);
  const [ask] = await expectAsks(page, 1, "asked once back online");
  expect(carried(ask, toAsk)).toBe(true);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
  await expect(candidateButtons(clearedRow(page))).toHaveText(["Shikumen House · Museum · 9 m"]);
  await expect(foundNote(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);
});

// "Look up again" marks them "saved with each place" before looking; a failed save is an error
// ("Couldn't save the change", as for any change) and nothing is asked.
test("when saving the marks fails, the error shows, nothing is asked and the button stays", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await button(page).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save the change");
  await expectNoMoreAsks(page, 0);
  await expect(button(page)).toBeVisible();
  await expect(statusLine(page)).toHaveCount(0);
  for (const row of askedRows(page)) await expectNotLooking(row);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  for (const p of toAsk) expect((await savedPlace(page, p.id))?.lookUp).toBeUndefined();
});

// "While the trip has other work running it waits, as every action does": here, the save of a
// chosen candidate.
test("while the trip saves another change, 'Look up again' waits, disabled, until it is saved", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);
  await expect(button(page)).toBeEnabled();

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await candidateButtons(cornerRow(page)).filter({ hasText: "Jing'an Corner Café" }).click();
  await expect(button(page)).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(button(page), "still waiting while the save is held").toBeDisabled();
  await expectNoMoreAsks(page, 0);

  // The buttons wait as soon as the save starts, which can be before it reaches trip.json and is held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(cornerRow(page)).toHaveCount(0);
  await expect(button(page)).toBeEnabled();
  await expect(typeAName(laneRow(page))).toBeEnabled();
});

// ---- The demo

// "The read-only view and the demo show no button." The demo trip (tests/demo-trip.ts) has an
// unnamed place without candidates.
test("the demo shows no 'Look up again' and asks nothing", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await poiAsks(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await expectNoMoreAsks(page, 0);
});
