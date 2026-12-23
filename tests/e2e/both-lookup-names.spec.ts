import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { installWriteGate, holdWrites, releaseWrites } from "./add-place-helpers";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { backToTrip, nameInBox, onPhone, openTodo, renameTo, todoButton } from "./edit-helpers";
import { chooseImport, fixturePaths, holdReads, installReadGate, releaseReads, savedTrip, spots } from "./import-helpers";
import { goOffline, mapArea } from "./map-helpers";
import {
  brokenFailure, busyFailure, busyLine, carried, expectAsks, failedLine, foundNote, lookAgainNow, lookUpAgain, namePlaces, noAnswerLine, offlineLine, placeRows, poiAsks,
  poiFromStart, setPoi, shownBackground, statusLine, typeAName, type Candidate, type PointAnswer, type PoiSetup,
} from "./poi-helpers";

// Looking up names on the to-do list, and what an import says when the service is busy:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Name places": the rows'
//   words, "Looking up names" (the places owed a lookup, asked about all at once and applied by
//   the import's rule, each ask's answer saved at once, one lookup at a time applied to the trip as
//   it is when the answer comes), "When it looks" (when the trip opens and when the device comes
//   back online; again after 1, 3, 10 and every 10 minutes while the trip is open; waiting while
//   an import runs) and "One status line" (looking, busy, not answering, failed, partly done,
//   offline; "Look again now"; none in the demo). The app names no place on its own ("Placing
//   photos"), so no lookup shows the note "Found names …" or counts names found on the line;
// - spec/features/photo-import.md, "Placing photos" and "After import" (a busy service or one that
//   does not answer is a line of the summary, not an error; the places it left are owed a lookup);
// - spec/features/map.md, "What is sent", "A busy service" and "Asking for many places at once";
// - spec/trip-format.md, "trip.json" (`lookUp: true` on a place owed a lookup);
// - spec/principles.md: working offline, and nothing silently dropped.
// The rules with many cases are in src/ui/lookup-schedule.test.ts (the delays, the countdown and
// the line's words), src/providers/points-of-interest.test.ts (one ask for many places),
// tests/run-import.test.ts (an import's asks of 5) and src/storage/trip-file.test.ts (the mark).
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - at the top of the "Name places · N" group, an element with role "status" holding the line:
//   "Looking up names for 3 places…" (a grey bar with a spinner), "The place-lookup service is
//   busy, looking again in 0:59", "The place-lookup service didn't answer, looking again in 0:59",
//   "Couldn't look up names, looking again in 0:59" (the to-do button's orange), "No network, will
//   look again when connected"; while waiting
//   it holds the button "Look again now"; no line when nothing is going on;
// - a row owed a lookup says "Looking up", "Waiting" or "Waiting for network" by the line; a row
//   without candidates and owed none says "No nearby place found"; no row has "Look up again";
// - a non-busy failure is an alert holding "something went wrong with the map service", with
//   "View details".
//
// The fake points of interest are reached as tests/e2e/poi-helpers.ts says. The page's clock is
// Playwright's where the minutes matter: it runs on by itself, and `fastForward` jumps it.
// The device is set to English, so names asked for in the device's language would be told apart from
// the places' own (spec/features/map.md, "Points of interest need no key").
test.use({ timezoneId: "Asia/Shanghai", locale: "en-US" });

// ---- What the service finds

const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };
const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };
const shikumen: Candidate = { name: "Shikumen House", tag: "tourism=museum", distanceMeters: 9, providerId: "osm:W3003" };
const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };
const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

// ---- The trips

const dec3 = "2026-12-03";
const at = (hhmm: string, date = dec3) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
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
      return { id: `${s.place.id}-photo`, logId: `${s.place.id}-log`, contentHash: String(hashes).padStart(12, "7").padEnd(64, "d"), time: at(s.hhmm), timeSource: "metadata", coords: { kind: "present", lat: s.place.lat, lng: s.place.lng } };
    }),
  } satisfies StoredTripJson;
}

// A walk in Shanghai: four places owed a lookup, an import's offline or busy leftovers and a point
// picked by hand; one with candidates already, owed none; one whose name the user cleared, owed
// none; one named.
const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred", lookUp: true };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual", lookUp: true };
const market: SavedPlace = { id: "market", lat: 31.2301, lng: 121.4702, source: "inferred", lookUp: true };
const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred", lookUp: true };
const cleared: SavedPlace = { id: "cleared", lat: 31.2405, lng: 121.4905, source: "search" };
const bund: SavedPlace = { id: "bund", lat: 31.245, lng: 121.495, name: "The Bund", source: "search" };
const walk = tripOf("shanghai-lookups", "Shanghai lookups", [
  { place: lane, hhmm: "09:00" },
  { place: corner, hhmm: "10:00" },
  { place: alley, hhmm: "11:00" },
  { place: market, hhmm: "12:00" },
  { place: quiet, hhmm: "13:00" },
  { place: cleared, hhmm: "14:00" },
  { place: bund, hhmm: "15:00" },
]);
const owed = [lane, alley, market, quiet];
/**
 * What the service finds for the walk: the lane one place within 30 m and one farther, the alley
 * one within 30 m alone, the market two farther off, nothing at the quiet place.
 */
const walkAnswers: PointAnswer[] = [
  { at: lane, found: [dapuqiao, tianzifang] },
  { at: alley, found: [shikumen] },
  { at: market, found: [dapuqiao, xintiandi] },
  { at: quiet, found: [] },
];

/** Twelve stops in a morning, every one owed a lookup, in time order; places held in that order too. */
const stops: SavedPlace[] = Array.from({ length: 12 }, (_, i) => ({ id: `stop-${String(i + 1)}`, lat: 31.2 + i * 0.004, lng: 121.44 + i * 0.004, source: "inferred", lookUp: true }));
const stopTime = (i: number) => `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 === 0 ? "00" : "30"}`;
const twelve = tripOf("twelve-stops", "Twelve stops", stops.map((place, i) => ({ place, hhmm: stopTime(i) })));
const teahouse = (i: number): Candidate => ({ name: `Stop ${String(i + 1)} Teahouse`, tag: "amenity=cafe", distanceMeters: 8, providerId: `osm:N${String(8000 + i)}` });
/**
 * Asked 5 to an ask: the first ask, the first five stops, four with one place close by and the fifth
 * with two farther off; the second, the next five, nothing; the third, the last two stops, busy.
 */
const twelveAnswers = (last: "busy" | "found"): PointAnswer[] => stops.map((at, i): PointAnswer => {
  if (i < 4) return { at, found: [teahouse(i)] };
  if (i === 4) return { at, found: [dapuqiao, xintiandi] };
  if (i < 10) return { at, found: [] };
  return last === "busy" ? { at, fails: busyFailure } : { at, found: [teahouse(i)] };
});

async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

// ---- What the screens offer

const card = logById;
/** A row of "Name places", by its first visit's time. */
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const laneRow = (page: Page) => rowAt(page, "09:00");
const cornerRow = (page: Page) => rowAt(page, "10:00");
const alleyRow = (page: Page) => rowAt(page, "11:00");
const marketRow = (page: Page) => rowAt(page, "12:00");
const quietRow = (page: Page) => rowAt(page, "13:00");
const clearedRow = (page: Page) => rowAt(page, "14:00");
const stopRow = (page: Page, i: number) => rowAt(page, stopTime(i));
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const noneFound = "No nearby place found";
const tianzifangButton = "Tianzifang · Attraction · 12 m";
const dapuqiaoButton = "Dapuqiao Station · Station · 64 m";
const shikumenButton = "Shikumen House · Museum · 9 m";
const backToTrips = (page: Page) => page.getByRole("button", { name: "Back to trips" }).or(page.getByRole("link", { name: "Back to trips" }));
async function reopenFromList(page: Page, name: string): Promise<void> {
  await page.getByRole("listitem").filter({ hasText: name }).getByText(name, { exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Says a row is waiting for the service, not for a network. */
async function expectWaiting(row: Locator): Promise<void> {
  await expect(row).toContainText("Waiting");
  await expect(row).not.toContainText("Waiting for network");
}

/** The lane and the alley offer what was found for them, named neither. */
async function expectOffered(page: Page): Promise<void> {
  await expect(candidateButtons(laneRow(page))).toHaveText([tianzifangButton, dapuqiaoButton]);
  await expect(candidateButtons(alleyRow(page))).toHaveText([shikumenButton]);
}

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

/** The colours the to-do button is drawn in: its background and its border. */
const todoOranges = async (page: Page) => {
  const button = todoButton(page);
  return [await shownBackground(button), await button.evaluate((el) => getComputedStyle(el).borderTopColor)];
};
/** The colours a status line is drawn in: what shows behind it and its borders. */
const lineColours = async (line: Locator) => [
  await shownBackground(line),
  ...(await line.evaluate((el) => {
    const style = getComputedStyle(el);
    return [
      ...(parseFloat(style.borderTopWidth) > 0 ? [style.borderTopColor] : []),
      ...(parseFloat(style.borderLeftWidth) > 0 ? [style.borderLeftColor] : []),
    ];
  })),
];

const mapError = "something went wrong with the map service";

/**
 * Counts every alert holding `text` that the page ever shows, from before the app loads: a notice
 * that went and came back, or was replaced by a new one, counts again. Call before the page loads.
 */
async function watchAlerts(page: Page, text: string): Promise<void> {
  await page.addInitScript((text: string) => {
    const seen = new WeakSet<Element>();
    let shown = 0;
    const look = () => {
      for (const el of document.querySelectorAll('[role="alert"]')) {
        if (!seen.has(el) && el.textContent.includes(text)) {
          seen.add(el);
          shown += 1;
        }
      }
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["role"] });
    Object.assign(window, { alertsShown: () => shown });
  }, text);
}
const alertsShown = (page: Page) => page.evaluate(() => (window as unknown as { alertsShown: () => number }).alertsShown());

/** The seconds the status line's countdown says are left ("looking again in 0:57" is 57). */
async function countdown(page: Page): Promise<number> {
  const text = (await statusLine(page).textContent()) ?? "";
  const m = /looking again in (\d+):(\d\d)/.exec(text);
  if (!m) throw new Error(`no countdown in the status line: "${text}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}

interface Point {
  lat: number;
  lng: number;
}
type LosingWindow = Window & {
  networkIsGone?: boolean;
  pointsOfInterest?: { answer(found: (point: Point) => Candidate[], afterMs?: number): void; fail(error: Error | undefined): void };
};

/**
 * From now on answers as the walk's answers, after `afterMs`, until the network goes
 * (`loseNetwork`): then an ask still out fails as a fetch does when the connection drops.
 */
async function answerUntilNetworkGone(page: Page, afterMs: number): Promise<void> {
  await page.evaluate(({ answers, afterMs }) => {
    const w = window as LosingWindow;
    const fake = w.pointsOfInterest;
    if (!fake) throw new Error("No fake points of interest on window.pointsOfInterest");
    const same = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
    fake.fail(undefined);
    fake.answer((point) => {
      if (w.networkIsGone === true) throw new TypeError("Failed to fetch");
      const hit = answers.find((a) => same(a.at, point));
      return hit && "found" in hit ? hit.found : [];
    }, afterMs);
  }, { answers: walkAnswers, afterMs });
}

/** The device loses its network: the browser goes offline, and an ask still out fails. */
async function loseNetwork(page: Page, context: BrowserContext): Promise<void> {
  await goOffline(page, context);
  await page.evaluate(() => {
    (window as LosingWindow).networkIsGone = true;
  });
}

/** Where a log's edit form is: its card on a desktop, the sheet on a phone. */
const formOf = (page: Page, logId: string): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : card(page, logId);

/** An owed place with no photos at it: its only log is a note written by hand. */
const ghost: SavedPlace = { id: "ghost", lat: 31.25, lng: 121.5, source: "inferred", lookUp: true };
/** `trip` with `place` added, its only log a note at `hhmm` holding no photos. */
function withNoteAt(trip: StoredTripJson, place: SavedPlace, hhmm: string, date = dec3): StoredTripJson {
  return {
    ...trip,
    places: [...trip.places, place],
    logs: [...trip.logs, { id: `${place.id}-log`, time: at(hhmm, date), createdAt: stamp, placeId: place.id, description: "Tea at the hostel" }],
  };
}

// ---- Opening a trip

// "Looking up names": "The app looks them up all at once ... applies each answer by the import's
// rule ... the candidates found become the row's ... and the app names no place on its own; with
// none the row stays, "No nearby place found"". "When it looks": "When the trip opens".
test("opening a trip asks once about every place owed a lookup, in one ask, and offers or leaves each by the import's rule, naming none", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, walk);

  const [ask] = await expectAsks(page, 1);
  // Only the places owed a lookup: not the one with candidates, the cleared name or the named one.
  expect(carried(ask, owed)).toBe(true);
  // map.md, "Points of interest need no key": each thing's own name, whatever the device's language
  // (this file runs on a device set to English).
  expect(ask?.options.names).toBe("local");

  // Answered, they are owed nothing more, whatever was found; none is named.
  await expect.poll(async () => (await savedPlace(page, "quiet"))?.lookUp).toBeUndefined();
  expect(await savedPlace(page, "lane")).toEqual({ id: "lane", lat: lane.lat, lng: lane.lng, source: "inferred", candidates: [tianzifang, dapuqiao] });
  expect(await savedPlace(page, "alley")).toEqual({ id: "alley", lat: alley.lat, lng: alley.lng, source: "manual", candidates: [shikumen] });
  expect(await savedPlace(page, "market")).toEqual({ id: "market", lat: market.lat, lng: market.lng, source: "inferred", candidates: [xintiandi, dapuqiao] });
  expect(await savedPlace(page, "quiet")).toEqual({ id: "quiet", lat: quiet.lat, lng: quiet.lng, source: "inferred" });
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "cleared")).toEqual(cleared);
  await expect(card(page, "alley-log")).toContainText("31.224, 121.446");
  await expect(foundNote(page)).toHaveCount(0);

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 6", exact: true })).toBeVisible();
  await expectOffered(page);
  await expect(alleyRow(page)).toContainText("A place nearby");
  await expect(marketRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(marketRow(page))).toHaveText(["Xintiandi · Attraction · 45 m", dapuqiaoButton]);
  await expectNotLooking(quietRow(page));
  await expectNotLooking(clearedRow(page));
  // "When a lookup ends with nothing left to look up, the bar goes."
  await expect(statusLine(page)).toHaveCount(0);
  await shot(page, "lookup-offered.png");

  // A point picked by hand keeps its source when the user names it.
  await candidateButtons(alleyRow(page)).click();
  await expect(alleyRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "alley"))?.name).toBe("Shikumen House");
  expect(await savedPlace(page, "alley")).toEqual({ id: "alley", lat: alley.lat, lng: alley.lng, name: "Shikumen House", providerId: "osm:W3003", source: "manual" });
});

// "one candidate within 30 m" is offered, not taken; "the group goes when no rows are left".
test("a lookup with one place close by offers it, naming nothing; choosing it takes the last row and the group goes", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [tianzifang] }] });
  await openTrip(page, tripOf("one-lane", "One lane", [{ place: lane, hhmm: "09:00" }, { place: bund, hhmm: "15:00" }]));

  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang]);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  await expect(card(page, "lane-log")).toContainText("31.208, 121.464");
  await expect(foundNote(page)).toHaveCount(0);

  await openTodo(page);
  await expect(laneRow(page)).toContainText("A place nearby");
  await candidateButtons(laneRow(page)).click();
  await expect(namePlaces(page)).toHaveCount(0);
  await backToTrip(page);
  await expect(card(page, "lane-log")).toContainText("Tianzifang");
  // Nothing left to do: no to-do button.
  await expect(todoButton(page)).toHaveCount(0);
});

// "A place answered with nothing found is no longer owed a lookup, so it is not asked about again."
test("a place answered with nothing found, and one given candidates, are not asked about again when the trip opens again", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await expect.poll(async () => (await savedPlace(page, "quiet"))?.lookUp).toBeUndefined();
  await expect.poll(async () => (await savedPlace(page, "market"))?.candidates?.length).toBe(2);

  await page.reload();
  await expect(card(page, "quiet-log")).toBeVisible();
  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expectNotLooking(quietRow(page));
  await expect(statusLine(page)).toHaveCount(0);
});

// "Places saved before the mark existed carry none and are not looked up"; "A name the user
// cleared ... [is] not owed one ... those rows are for "Type a name" or the assistant".
test("a trip whose unnamed places are owed no lookup asks nothing, its rows offering only 'Type a name'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  const older = tripOf("older-walk", "Older walk", [{ place: { id: "lane", lat: lane.lat, lng: lane.lng, source: "inferred" }, hhmm: "09:00" }, { place: cleared, hhmm: "14:00" }]);
  await openTrip(page, older);

  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  for (const row of [laneRow(page), clearedRow(page)]) {
    await expectNotLooking(row);
    await expect(typeAName(row)).toBeVisible();
    await expect(lookUpAgain(row)).toHaveCount(0);
  }
  await expect(statusLine(page)).toHaveCount(0);
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expect(namePlaces(page).getByRole("button", { name: "Name places with an assistant", exact: true })).toBeVisible();
});

// map.md, "Editing a place": "An empty name leaves the place unnamed ... on the to-do list";
// "Looking up names": "A name the user cleared ... [is] not owed one, so the app never names what
// the user ... chose to leave unnamed".
test("a name the user clears is not looked up when the trip opens again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, tripOf("named-walk", "Named walk", [{ place: bund, hhmm: "15:00" }]));
  await mapArea(page).getByRole("button", { name: /^The Bund/ }).click();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await renameTo(page, "");
  await expect(card(page, "bund-log")).toContainText("31.245, 121.495");
  await expect.poll(async () => (await savedPlace(page, "bund"))?.name).toBeUndefined();
  expect((await savedPlace(page, "bund"))?.lookUp).toBeUndefined();

  await page.reload();
  await expect(card(page, "bund-log")).toContainText("31.245, 121.495");
  await expectNoMoreAsks(page, 0);
});

// ---- Only places on the list

// "Looking up names": "Only places on the list are looked up and counted: an owed place with no
// photos at it keeps its mark until photos are at it"; "Name places": "a place with no name and no
// photos at it is not on the list".
test("an owed place with no photos at it is neither asked about nor counted, and keeps its mark", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, withNoteAt(walk, ghost, "16:00"));
  const [first] = await expectAsks(page, 1);
  expect(carried(first, owed), "only the owed places with photos are asked about").toBe(true);

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 6", exact: true })).toBeVisible();
  await expect(rowAt(page, "16:00")).toHaveCount(0);

  // Were it asked about, it would be given a candidate.
  await setPoi(page, { byPoint: [...walkAnswers, { at: ghost, found: [tianzifang] }], afterMs: 2500 });
  await lookAgainNow(page).click();
  // The line counts the rows that say "Looking up", and no more.
  await expect(statusLine(page)).toContainText("Looking up names for 4 places…");
  await expect(placeRows(page).filter({ hasText: "Looking up" })).toHaveCount(4);
  const asks = await expectAsks(page, 2);
  expect(carried(asks[1], owed), "the photoless place is not asked about").toBe(true);

  await expect(candidateButtons(laneRow(page))).toHaveCount(2, { timeout: 10_000 });
  await expect(statusLine(page)).toHaveCount(0);
  expect(await savedPlace(page, "ghost")).toEqual(ghost);
});

test("an owed place with no photos asks nothing and shows no note or line when it is the only one owed", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, withNoteAt(tripOf("named-and-note", "Named and a note", [{ place: bund, hhmm: "15:00" }]), ghost, "16:00"));

  await expectNoMoreAsks(page, 0);
  await expect(foundNote(page)).toHaveCount(0);
  await expect(todoButton(page)).toHaveCount(0);
  expect(await savedPlace(page, "ghost")).toEqual(ghost);
});

// "... keeps its mark until photos are at it": then it is on the list, and looked up when the trip
// opens. An import's photos at the place go to it ("Placing photos", "Near an existing place").
test("once photos are at an owed place, it is looked up when the trip opens", async ({ page }) => {
  const atA: SavedPlace = { ...ghost, lat: spots.A.lat, lng: spots.A.lng };
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, withNoteAt(tripOf("note-at-a", "Note at A", [{ place: bund, hhmm: "15:00" }]), atA, "09:00", "2026-10-01"));
  await expectNoMoreAsks(page, 0);

  // gps-and-zone.jpg was taken at spot A, at 10:00 on 1 October.
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await summary.getByRole("button", { name: "Close" }).click();
  await expect.poll(async () => {
    const { tripJson } = await savedTrip(page);
    const logs = tripJson.logs as { id: string; placeId?: string }[];
    return tripJson.photos.some((p) => logs.find((l) => l.id === p.logId)?.placeId === "ghost");
  }, { message: "the imported photo is at the owed place" }).toBe(true);

  // The import made no place, so it asked nothing.
  expect((await poiAsks(page)).length).toBe(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Note at A", exact: true })).toBeVisible();
  await expect.poll(async () => (await poiAsks(page)).some((a) => carried(a, [atA])), { message: "asked about the place once photos were at it" }).toBe(true);
  await expect.poll(async () => (await savedPlace(page, "ghost"))?.candidates).toEqual([tianzifang]);
  expect((await savedPlace(page, "ghost"))?.name).toBeUndefined();
  expect((await savedPlace(page, "ghost"))?.lookUp).toBeUndefined();
});

// ---- Looking

// "looking: a grey bar with a spinner, "Looking up names for 3 places…"; those rows say "Looking
// up""; "Only one lookup runs at a time, and it is applied to the trip as it is when the answer
// comes, so the user's edits meanwhile stand; while it saves, the trip's other actions wait".
test("while it looks, the line says how many places it looks up names for and their rows say 'Looking up'; an edit made meanwhile stands", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  const oranges = await todoOranges(page);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  // Answers take a moment now, so the test can look while the ask is out.
  await setPoi(page, { byPoint: walkAnswers, afterMs: 2500 });
  await lookAgainNow(page).click();
  // The user names the corner while the ask is out: the list does not wait for an ask.
  await candidateButtons(cornerRow(page)).filter({ hasText: "Jing'an Corner Café" }).click();
  await expect(cornerRow(page)).toHaveCount(0);

  await expect(statusLine(page)).toContainText("Looking up names for 4 places…");
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Looking up");
  await expect(clearedRow(page)).not.toContainText("Looking up");
  // A grey bar, not the busy one's orange.
  for (const colour of await lineColours(statusLine(page))) expect(oranges).not.toContain(colour);
  await shot(page, "lookup-looking.png");

  await expect(candidateButtons(laneRow(page))).toHaveCount(2, { timeout: 10_000 });
  await expectOffered(page);
  await expect(statusLine(page)).toHaveCount(0);
  expect((await poiAsks(page)).length).toBe(2);
  // Both stand: the user's name for the corner, and the candidates the answer brought.
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang, dapuqiao]);
  expect(await savedPlace(page, "corner")).toMatchObject({ name: "Jing'an Corner Café", providerId: "osm:N2001" });
  expect((await savedPlace(page, "corner"))?.candidates).toBeUndefined();
  await backToTrip(page);
  await expect(card(page, "corner-log")).toContainText("Jing'an Corner Café");
  await expect(card(page, "lane-log")).toContainText("31.208, 121.464");
});

// "while it saves, the trip's other actions wait as for any save".
test("while a lookup's answer is being saved, the list's other actions wait until it is saved", async ({ page }) => {
  await installWriteGate(page);
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await setPoi(page, { byPoint: walkAnswers });
  await holdWrites(page);
  await lookAgainNow(page).click();
  await expectAsks(page, 2);
  const jingan = candidateButtons(cornerRow(page)).filter({ hasText: "Jing'an Corner Café" });
  await expect(jingan).toBeDisabled();
  await expect(typeAName(cornerRow(page))).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(jingan, "still waiting while the save is held").toBeDisabled();

  await releaseWrites(page);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
  await expect(jingan).toBeEnabled();
  await expect(typeAName(cornerRow(page))).toBeEnabled();
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang, dapuqiao]);
});

// "it is applied to the trip as it is when the answer comes, so the user's edits meanwhile stand";
// "The mark ... clears once ... the place gets a name"; "Type a name" opens the first log's edit
// form, where the "To do" box's own "Type a name" names it.
test("a place the user names by 'Type a name' while its ask is out keeps the user's name when the answer comes", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  // The lane's answer would give it candidates.
  await setPoi(page, { byPoint: walkAnswers, afterMs: 2000 });
  await lookAgainNow(page).click();
  await expectAsks(page, 2);
  // The page's time stands still while the user names the lane, so the ask is still out.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10));
  await typeAName(laneRow(page)).click();
  const form = formOf(page, "lane-log");
  await nameInBox(form, "Lane Teahouse");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Lane Teahouse");
  expect((await savedPlace(page, "alley"))?.candidates, "the answer has not come yet").toBeUndefined();

  await page.clock.resume();
  // The answer comes and is applied: the alley given its candidate, the lane's name the user's.
  await expect.poll(async () => (await savedPlace(page, "alley"))?.candidates, { timeout: 10_000 }).toEqual([shikumen]);
  expect(await savedPlace(page, "lane")).toEqual({ id: "lane", lat: lane.lat, lng: lane.lng, name: "Lane Teahouse", source: "inferred" });
  await expect(card(page, "lane-log")).toContainText("Lane Teahouse");
  await expect(card(page, "lane-log")).not.toContainText("Tianzifang");
});

// ---- A busy service

// "busy, before anything was found: an orange bar, the to-do button's orange, "The place-lookup
// service is busy, looking again in 0:59", counting down each second, with "Look again now"; the
// rows say "Waiting""; "A busy service ... is never shown as an error"; "When it looks": "again
// after 1 minute, then 3, then 10, then every 10 minutes".
test("a busy service shows the orange line counting down, rows 'Waiting', no error, and asks again after 1, 3, 10 and 10 minutes", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  const [first] = await expectAsks(page, 1);
  expect(carried(first, owed)).toBe(true);
  const oranges = await todoOranges(page);

  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expectWaiting(row);
  await expectNotLooking(clearedRow(page));
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(cornerRow(page)).not.toContainText("Waiting");
  await expect(lookUpAgain(namePlaces(page))).toHaveCount(0);
  await expect(typeAName(laneRow(page))).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The to-do button's orange.
  expect((await lineColours(statusLine(page))).some((c) => oranges.includes(c)), "the busy line is in the to-do button's orange").toBe(true);
  await shot(page, "lookup-busy.png");

  // Counting down each second.
  await page.clock.fastForward(30_000);
  await expect(statusLine(page)).toContainText(busyLine(30));
  await page.clock.fastForward(25_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(6_000);
  const asks = await expectAsks(page, 2, "asked again after a minute");
  expect(carried(asks[1], owed)).toBe(true);

  // Then 3 minutes.
  await expect(statusLine(page)).toContainText(busyLine(180));
  await page.clock.fastForward(170_000);
  await expectNoMoreAsks(page, 2);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 3, "asked again after 3 more minutes");

  // Then 10, and every 10 after.
  await expect(statusLine(page)).toContainText(busyLine(600));
  await page.clock.fastForward(590_000);
  await expectNoMoreAsks(page, 3);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 4, "asked again after 10 more minutes");
  await expect(statusLine(page)).toContainText(busyLine(600));
  await page.clock.fastForward(590_000);
  await expectNoMoreAsks(page, 4);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 5, "asked again after 10 more minutes again");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Still owed, as saved.
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp).toBe(true);
});

// ""Look again now" looks up every place to look up, straight away, and starts the schedule again from 1 minute."
test("'Look again now' asks at once about every place owed a lookup, and starts the schedule again from 1 minute", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  // Two failures: the next wait would be 3 minutes.
  await page.clock.fastForward(61_000);
  await expectAsks(page, 2);
  await expect(statusLine(page)).toContainText(busyLine(180));

  await lookAgainNow(page).click();
  const asks = await expectAsks(page, 3, "asked at once");
  expect(carried(asks[2], owed)).toBe(true);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await page.clock.fastForward(55_000);
  await expectNoMoreAsks(page, 3);
  await page.clock.fastForward(6_000);
  await expectAsks(page, 4, "asked again a minute after Look again now");
});

// "not answering, before anything was found: the same bar, "The place-lookup service didn't
// answer, looking again in 0:59""; "A busy service, or one that does not answer, is never shown as
// an error." The fake is given up on after 3 seconds.
test("a service that does not answer shows 'didn't answer' counting down, rows 'Waiting', and no error", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { byPoint: walkAnswers, afterMs: 60_000 });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);

  await expect(statusLine(page)).toContainText(noAnswerLine(60), { timeout: 10_000 });
  await expect(lookAgainNow(page)).toBeVisible();
  await expectWaiting(laneRow(page));
  await expect(page.getByRole("alert")).toHaveCount(0);
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp).toBe(true);
});

// "failed for another reason, before anything was found: the same bar, "Couldn't look up names,
// looking again in 0:59", and the error once, in plain words"; map.md, "A busy service": "with the
// service's status code at most".
test("another failure shows 'Couldn't look up names' counting down, and the error once, in plain words", async ({ page }) => {
  await page.clock.install();
  await watchAlerts(page, mapError);
  await poiFromStart(page, { fail: brokenFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);

  const notice = page.getByRole("alert").filter({ hasText: "something went wrong with the map service" });
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("Overpass answered 500");
  await openTodo(page);
  await expect(statusLine(page)).toContainText(failedLine(60));
  await expectWaiting(laneRow(page));
  await shot(page, "lookup-failed.png");
  const dismiss = notice.getByRole("button", { name: "Dismiss" });
  const dismissable = (await dismiss.count()) > 0;
  if (dismissable) await dismiss.click();

  // Failing again a minute later, it is not said again.
  await page.clock.fastForward(61_000);
  await expectAsks(page, 2);
  await expect(statusLine(page)).toContainText(failedLine(180));
  await page.waitForTimeout(500);
  await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(dismissable ? 0 : 1);
  // Once in all: not shown again, nor replaced by a notice of its own, across both failures.
  expect(await alertsShown(page), "the error was shown once across both failures").toBe(1);
  // Nor on a third.
  await page.clock.fastForward(181_000);
  await expectAsks(page, 3);
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "the error was shown once across three failures").toBe(1);
});

// ---- Partly done

// map.md, "Asking for many places at once": "up to 5 places in one ask ... each ask's answer is
// applied as it comes". Nothing is named, so the line says what stopped the rest.
test("when a later ask is busy, what the earlier asks found is offered and only the rest wait", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { byPoint: twelveAnswers("busy") });
  await openTrip(page, twelve);

  const asks = await expectAsks(page, 3);
  expect(asks.map((a) => a.points.length)).toEqual([5, 5, 2]);
  expect(carried(asks[0], stops.slice(0, 5))).toBe(true);
  expect(carried(asks[1], stops.slice(5, 10))).toBe(true);
  expect(carried(asks[2], stops.slice(10))).toBe(true);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Name places · 12", exact: true })).toBeVisible();
  for (let i = 0; i < 4; i++) await expect(candidateButtons(stopRow(page, i))).toHaveText([`Stop ${String(i + 1)} Teahouse · Café · 8 m`]);
  await expect(stopRow(page, 4)).toContainText("Several places nearby");
  for (let i = 5; i < 10; i++) await expectNotLooking(stopRow(page, i));
  for (const i of [10, 11]) await expectWaiting(stopRow(page, i));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "lookup-partly-done.png");

  // A minute on the service answers: the rest are offered theirs.
  await setPoi(page, { byPoint: twelveAnswers("found") });
  await page.clock.fastForward(61_000);
  const later = await expectAsks(page, 4);
  expect(carried(later[3], stops.slice(10))).toBe(true);
  for (const i of [10, 11]) await expect(candidateButtons(stopRow(page, i))).toHaveText([`Stop ${String(i + 1)} Teahouse · Café · 8 m`]);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(foundNote(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Name places · 12", exact: true })).toBeVisible();
});

// "What each ask learns is saved at once, so an ask that answers is kept even when a later one fails."
test("what an earlier ask learned is kept after a reload when a later ask was busy, and only the rest are asked about", async ({ page }) => {
  await poiFromStart(page, { byPoint: twelveAnswers("busy") });
  await openTrip(page, twelve);
  await expectAsks(page, 3);
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => p.candidates !== undefined).length).toBe(5);

  await page.reload();
  await expect(card(page, "stop-1-log")).toBeVisible();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, stops.slice(10))).toBe(true);
  const places = await savedPlaces(page);
  stops.forEach((s, i) => {
    const p = places.find((q) => q.id === s.id);
    if (i < 4) expect(p?.candidates).toEqual([teahouse(i)]);
    if (i === 4) expect(p?.candidates).toEqual([xintiandi, dapuqiao]);
    expect([s.id, p?.lookUp]).toEqual([s.id, i < 10 ? undefined : true]);
  });
  // What was kept is offered, and the line says why the rest wait.
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(candidateButtons(stopRow(page, 0))).toHaveText(["Stop 1 Teahouse · Café · 8 m"]);
});

// "failed for another reason ...: ... and the error once", when an earlier ask did answer.
test("when a later ask fails otherwise, the line says it couldn't look up names, what was found is offered, and the error is said once", async ({ page }) => {
  await page.clock.install();
  await watchAlerts(page, mapError);
  const broken = twelveAnswers("busy").map((a): PointAnswer => ("fails" in a ? { at: a.at, fails: brokenFailure } : a));
  await poiFromStart(page, { byPoint: broken });
  await openTrip(page, twelve);
  await expectAsks(page, 3);

  await openTodo(page);
  await expect(statusLine(page)).toContainText(failedLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (let i = 0; i < 4; i++) await expect(candidateButtons(stopRow(page, i))).toHaveCount(1);
  for (const i of [10, 11]) await expectWaiting(stopRow(page, i));
  await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(1);
  await shot(page, "lookup-partly-done-failed.png");

  // Failing again a minute later, the error is not said again.
  await page.clock.fastForward(61_000);
  await expectAsks(page, 4);
  await expect(statusLine(page)).toContainText(failedLine(180));
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "the error was shown once across both lookups").toBe(1);
});

// ---- Offline

// "offline: "No network, will look again when connected"; the rows say "Waiting for network"";
// "When it looks": "when the device comes back online, once"; spec/principles.md, working offline.
test("offline, the line says it will look again when connected and rows wait for a network; back online it asks once", async ({ page, context }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await goOffline(page, context);
  await page.clock.fastForward(61_000);
  await expect(statusLine(page)).toContainText(offlineLine);
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Waiting for network");
  await expectNotLooking(clearedRow(page));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNoMoreAsks(page, 1);
  await shot(page, "lookup-offline.png");
  // Offline it never asks, however long it waits.
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);

  await setPoi(page, { byPoint: walkAnswers });
  await context.setOffline(false);
  const asks = await expectAsks(page, 2, "asked once back online");
  expect(carried(asks[1], owed)).toBe(true);
  await expect(statusLine(page)).toHaveCount(0);
  await expectOffered(page);
  await expect(foundNote(page)).toHaveCount(0);
  // Nothing left to look up: the schedule has ended.
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 2);
});

test("a trip opened offline asks nothing and says it will look again when connected", async ({ page, context }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await backToTrips(page).click();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();

  await goOffline(page, context);
  await reopenFromList(page, "Shanghai lookups");
  await openTodo(page);
  await expect(statusLine(page)).toContainText(offlineLine);
  await expect(laneRow(page)).toContainText("Waiting for network");
  await expectNoMoreAsks(page, 1);

  await setPoi(page, { byPoint: walkAnswers });
  await context.setOffline(false);
  const asks = await expectAsks(page, 2, "asked once back online");
  expect(carried(asks[1], owed)).toBe(true);
  await expectOffered(page);
});

// "offline, before or during an ask: "No network, will look again when connected"; the rows say
// "Waiting for network". A network lost during an ask is not an error"; "When it looks": "when the
// device comes back online, once".
test("a network lost while an ask is out shows the offline line, rows waiting for a network, and no error; back online it asks once", async ({ page, context }) => {
  await watchAlerts(page, mapError);
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await answerUntilNetworkGone(page, 2500);
  await lookAgainNow(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 4 places…");
  await loseNetwork(page, context);

  await expect(statusLine(page)).toContainText(offlineLine, { timeout: 10_000 });
  await expect(statusLine(page)).not.toContainText(/Couldn't look up names|busy|didn't answer/);
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Waiting for network");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "a lost network is not an error").toBe(0);
  await expectNoMoreAsks(page, 2);
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp).toBe(true);
  await shot(page, "lookup-network-lost.png");

  await setPoi(page, { byPoint: walkAnswers });
  await context.setOffline(false);
  const asks = await expectAsks(page, 3, "asked once back online");
  expect(carried(asks[2], owed)).toBe(true);
  await expectOffered(page);
  await expectNoMoreAsks(page, 3);
});

// ---- When it looks

// "until none is left or the trip closes"; "When the trip opens ... once".
test("closing the trip stops the schedule, and opening it again asks once", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);

  await backToTrips(page).click();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await page.clock.fastForward(61_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);

  await reopenFromList(page, "Shanghai lookups");
  const asks = await expectAsks(page, 2, "asked once as the trip opened again");
  expect(carried(asks[1], owed)).toBe(true);
  await expectNoMoreAsks(page, 2);
});

// "It waits while the trip has an import or other work running, and starts when it ends";
// photo-import.md, "After import": a busy service is "a line, not an error".
test("a lookup due while an import runs waits for it to end, then asks", async ({ page }) => {
  await installReadGate(page);
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);

  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.clock.fastForward(61_000);
  await expectNoMoreAsks(page, 1);

  await releaseReads(page);
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await expect(summary).toContainText("The place-lookup service is busy, so the app will look again for the places left to name");
  await expect(summary).not.toContainText("Couldn't look up place names");
  await expect(summary.getByRole("button", { name: "View details" })).toHaveCount(0);
  await summary.getByRole("button", { name: "Close" }).click();

  await expect.poll(async () => {
    const asks = await poiAsks(page);
    const byImport = asks.findIndex((a) => a.points.length === 1 && a.points.some((p) => Math.abs(p.lat - spots.A.lat) < 1e-4));
    const bySchedule = asks.findIndex((a, i) => i > 0 && owed.every((o) => a.points.some((p) => Math.abs(p.lat - o.lat) < 1e-6 && Math.abs(p.lng - o.lng) < 1e-6)));
    return byImport > 0 && bySchedule > byImport;
  }, { message: "the import asked about its place, then the waiting lookup asked about the trip's" }).toBe(true);
});

// ---- The demo

// "The read-only view and the demo look nothing up and show no bar." The demo trip
// (tests/demo-trip.ts) has a place owed a lookup.
test("the demo looks nothing up and shows no line", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await poiAsks(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  await expectNoMoreAsks(page, 0);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expect(namePlaces(page)).not.toContainText(/Waiting|Looking up/);
});

// ---- After an import

// "Placing photos": "An ask that fails, is busy or does not answer leaves its places ...
// unnamed"; "After import": "when the service was busy or did not answer, a line, not an error:
// "The place-lookup service is busy, so the app will look again for the places left to name"
// ("didn't answer" in place of "is busy")"; trip-format.md: those places carry `lookUp: true`.
for (const [kind, setup, line] of [
  ["busy", { fail: busyFailure }, "The place-lookup service is busy, so the app will look again for the places left to name"],
  ["not answering", { otherwise: [tianzifang], afterMs: 60_000 }, "The place-lookup service didn't answer, so the app will look again for the places left to name"],
] as const satisfies readonly (readonly [string, PoiSetup, string])[]) {
  test(`an import whose lookup is ${kind} says so in a line, not an error, and its new places are owed a lookup`, async ({ page }) => {
    await poiFromStart(page, setup);
    await openTrip(page, tripOf("import-here", "Import here", [{ place: bund, hhmm: "15:00" }]));
    await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

    const summary = page.getByRole("dialog", { name: /photos? imported$/ });
    await expect(summary).toBeVisible({ timeout: 30_000 });
    await expect(summary).toContainText(line);
    await expect(summary).toContainText("2 places to name · 2 photos");
    await expect(summary).not.toContainText("Couldn't look up");
    await expect(summary.getByRole("button", { name: "View details" })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await shot(page, `lookup-import-${kind.replace(" ", "-")}.png`);
    const made = (await savedPlaces(page)).filter((p) => p.id !== "bund");
    expect(made).toHaveLength(2);
    for (const p of made) expect(p.lookUp).toBe(true);
  });
}

// "When it looks": "while the trip is open and places to look up are left after a lookup that was
// busy ..., again after 1 minute"; an import's ask is such a lookup ("Looking up names": the
// places an import "could not ask about ... because the ask was busy"). "One status line": busy.
test("an import whose lookup was busy starts the schedule: the list shows the busy countdown and it asks again after a minute", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, tripOf("import-busy-schedule", "Import busy schedule", [{ place: bund, hhmm: "15:00" }]));
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await summary.getByRole("button", { name: "Close" }).click();
  await expectAsks(page, 1);

  await openTodo(page);
  await expect(statusLine(page)).toContainText(/The place-lookup service is busy, looking again in \d+:\d\d/);
  await expect(lookAgainNow(page)).toBeVisible();
  const left = await countdown(page);
  expect(left, "about a minute").toBeLessThanOrEqual(60);
  expect(left, "about a minute").toBeGreaterThan(30);
  await page.clock.fastForward(Math.max(0, left - 3) * 1000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(5_000);
  const asks = await expectAsks(page, 2, "asked again a minute after the import was busy");
  const made = (await savedPlaces(page)).filter((p) => p.id !== "bund");
  expect(made).toHaveLength(2);
  expect(carried(asks[1], made)).toBe(true);
});

// "when the lookup failed for another reason, the error in plain words, "Couldn't look up place
// names: something went wrong with the map service. These places are on the to-do list under
// Name places." ... with what went wrong a click away".
test("an import whose lookup fails otherwise shows the error in plain words, its status code a click away", async ({ page }) => {
  await poiFromStart(page, { fail: brokenFailure });
  await openTrip(page, tripOf("import-broken", "Import broken", [{ place: bund, hhmm: "15:00" }]));
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await expect(summary).toContainText("Couldn't look up place names: something went wrong with the map service. These places are on the to-do list under Name places.");
  await expect(summary).not.toContainText("Look up again");
  await summary.getByRole("button", { name: "View details" }).click();
  await expect(summary).toContainText("Overpass answered 500");
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => p.id !== "bund").map((p) => p.lookUp)).toEqual([true]);
});
