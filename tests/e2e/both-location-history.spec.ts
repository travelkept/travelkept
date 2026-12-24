import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { backToTrip, editTrip, estimatedPlace, noPlace, openEditTrip, openTodo, saved, shot, todoButton, todoHeading, utc, type EditTrip } from "./edit-helpers";
import { createTrip, expectAddingWaits, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, savedTrip, spots } from "./import-helpers";
import { lookAgainNow, placeRows, poiAsks, poiFromStart, setPoi, statusLine, type Candidate } from "./poi-helpers";
import { dragMap, expectInView, goOffline, inView, isPhone, makeCurrent, openStoredTrip, pin, settledCentre, type StoredTrip } from "./map-helpers";

// Importing location history to place photos still without a place: spec/features/location-history.md,
// "What the user does" (the three entry points, none in the demo, waiting while work runs, a
// picker showing every file), "What the app does" (neighbours first, then the history; which
// photos; new places, from stays and from points while moving alike, looked up for names;
// nothing of the history in trip.json),
// "The result", "Marks" and "Files read"; spec/features/photo-import.md, "After import" (the
// summary offering it, the "No place" group offering it, the "Estimated place" row's wording and
// its naming, "Naming from the row"; "Looking up names").
// The rules with many cases are in src/domain/location-history.test.ts and
// src/providers/location-history.test.ts. What is kept on the device for later photo imports
// ("What is kept") is in tests/e2e/both-kept-history.spec.ts.
//
// The trip is the fixture set (tests/fixtures/photos/manifest.json) imported on Thursday
// 1 October 2026 in Taipei: of its photos without coordinates, the burst at 15:00 and 15:04
// (no-gps-moved.jpg, no-gps-burst.jpg) and the one whose coordinates were zeroed at 20:00
// (gps-zeroed.jpg) are left with no place; no-metadata.jpg, with a time from the file, can never
// be placed from history. The history files are synthetic and written here, with made-up points.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip menu ("Trip menu") has "Import location history…", which opens the device's file
//   picker for one file, with no `accept` filter; it is not in the demo's menu;
// - a photo import's summary that left photos without a place has a button "Import location
//   history", as has the to-do list's "No place" group; both open the same picker;
// - while the file is read and the photos placed, "Reading location history…" shows where an
//   import shows its progress, and adding to the trip and the to-do list wait;
// - the result is a dialog named "Location history", holding "N placed from location history"
//   with "Placed where your history says you were", "N estimated" with "Placed where the adjacent
//   photos were", "N still without a place" with "Please check the to-do list for more details",
//   each only when not zero; the naming lines of an import's summary ("1 place to name · 1
//   photo"), counting every new place, from a stay or a point while moving; "No photo in this
//   trip is waiting for a place."; "Your location
//   history has nothing between 1 Oct and 2 Oct."; and the buttons "Open to-do list (N)", when
//   the list has anything on it, and "Close";
// - a file it cannot read shows an error with a "View details" button;
// - the "Estimated" tag of a photo placed from history explains "This photo had no location. It
//   was placed from your location history, which says you were here when it was taken."; the
//   "Estimated place" row says "2 of 2 photos placed at <place> from your location history.".
test.use({ timezoneId: "Asia/Taipei" });

// ---- Made-up places and times ----

/** Where the history says the user was during the 15:00 burst: between spots A and B, far from both. */
const spotE = { lat: 25.05, lng: 121.52 };
/** Where the history says the user stayed at 20:00, when gps-zeroed.jpg was taken. */
const spotF = { lat: 25.08, lng: 121.54 };
/** Where the history says the user stayed between the 15:00 and 15:04 photos: far from spot E. */
const spotG = { lat: 25.0987, lng: 121.5876 };
/** A point the history holds that places no photo; it must not end up in the trip. */
const unusedPoint = { lat: 25.0123, lng: 121.4567 };
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;

/** "2026-10-01T07:00:00Z" for 15:00 on 1 October 2026 at +08:00. */
const iso = (hhmm: string, date = "2026-10-01") => utc(hhmm, date);
/** "2026-10-01T15:00:00+08:00", as Google Maps Timeline writes times. */
const local = (hhmm: string, date = "2026-10-01") => `${date}T${hhmm}:00.000+08:00`;

interface TrackPoint {
  at: string;
  spot: { lat: number; lng: number };
  date?: string;
}
/** A GPX 1.1 track of `points`, times in UTC. */
function gpx(points: TrackPoint[]): string {
  const pts = points.map((p) => `      <trkpt lat="${String(p.spot.lat)}" lon="${String(p.spot.lng)}"><time>${iso(p.at, p.date)}</time></trkpt>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Taipei day</name><trkseg>
${pts}
  </trkseg></trk>
</gpx>
`;
}

/**
 * The GPX of the main flow: the unused point at noon, then moving through spot E around the
 * 15:00 burst, then spot B at 16:30, and nothing after, so the 20:00 photo has positions on one
 * side only and stays without a place.
 */
const taipeiTrack = gpx([
  { at: "12:00", spot: unusedPoint },
  { at: "14:50", spot: spotE },
  { at: "15:10", spot: spotE },
  { at: "16:30", spot: spots.B },
]);

/**
 * A Google Maps Timeline export (Android) of the same day: a path through spot E around the burst,
 * and a visit at spot F from 19:30 to 20:30 around the 20:00 photo.
 */
const taipeiTimeline = JSON.stringify(
  {
    semanticSegments: [
      {
        startTime: local("14:45"),
        endTime: local("15:15"),
        timelinePath: [
          { point: `${String(spotE.lat)}°, ${String(spotE.lng)}°`, time: local("14:55") },
          { point: `${String(spotE.lat)}°, ${String(spotE.lng)}°`, time: local("15:08") },
        ],
      },
      {
        startTime: local("19:30"),
        endTime: local("20:30"),
        visit: { hierarchyLevel: 0, probability: 0.9, topCandidate: { placeId: "made-up", semanticType: "UNKNOWN", probability: 0.8, placeLocation: { latLng: `${String(spotF.lat)}°, ${String(spotF.lng)}°` } } },
      },
    ],
    rawSignals: [],
  },
  null,
  2,
);

/** A Google Maps Timeline visit at `spot`. */
const timelineVisit = (spot: { lat: number; lng: number }) => ({
  hierarchyLevel: 0,
  probability: 0.9,
  topCandidate: { placeId: "made-up", semanticType: "UNKNOWN", probability: 0.8, placeLocation: { latLng: `${String(spot.lat)}°, ${String(spot.lng)}°` } },
});

// ---- The screens ----

const importSummary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const result = (page: Page) => page.getByRole("dialog", { name: "Location history", exact: true });
const historyButton = (where: Locator | Page) => where.getByRole("button", { name: "Import location history", exact: true });
const menuItem = (page: Page) => page.getByText(/^Import location history(…|\.\.\.)$/);
/** The trip menu's entry, as the button it is. */
const menuButtonItem = (page: Page) => page.getByRole("button", { name: /^Import location history(…|\.\.\.)$/ });
const openTripMenu = (page: Page) => page.getByRole("button", { name: "Trip menu" }).click();
const openListButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Open to-do list \(\d+\)$/ });
const card = (page: Page, time: string) => page.locator("[data-log-id]").filter({ hasText: time });
const historyWhy = "This photo had no location. It was placed from your location history, which says you were here when it was taken.";

interface FileToChoose {
  name: string;
  text: string;
}
const gpxFile = (text = taipeiTrack): FileToChoose => ({ name: "taipei-day.gpx", text });
const timelineFile = (text = taipeiTimeline): FileToChoose => ({ name: "Timeline.json", text });

/**
 * Clicks `opener`, which should open the device's file picker, checks the picker shows every
 * file and takes one, and chooses `file` in it.
 */
async function chooseHistory(page: Page, opener: () => Promise<void>, file: FileToChoose): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await opener();
  const picker = await chooser;
  // "The picker shows every file, since a phone's picker hides GPX files when asked for them by type."
  expect(await picker.element().getAttribute("accept"), "the picker asks for no type").toBeNull();
  expect(picker.isMultiple()).toBe(false);
  await picker.setFiles({ name: file.name, mimeType: file.name.endsWith(".gpx") ? "application/gpx+xml" : "application/json", buffer: Buffer.from(file.text) });
}

/** Imports `file` from the trip menu and waits for what it ends with. */
async function importFromMenu(page: Page, file: FileToChoose): Promise<void> {
  await chooseHistory(
    page,
    async () => {
      await openTripMenu(page);
      await menuItem(page).click();
    },
    file,
  );
}

/** Creates the trip and imports the whole fixture set into it, closing the summary. */
async function fixtureTrip(page: Page, summaryShot?: string): Promise<void> {
  await createTrip(page);
  await importFiles(page, fixturePaths());
  if (summaryShot) {
    await expect(historyButton(importSummary(page))).toBeVisible();
    // Every button of the summary keeps its label on one line, however many it offers.
    for (const button of await importSummary(page).getByRole("button").all()) {
      const lines = await button.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines, await button.innerText()).toBe(1);
    }
    await shot(page, summaryShot);
  }
  await importSummary(page).getByRole("button", { name: "Close" }).click();
  await expect(importSummary(page)).toHaveCount(0);
}

/** The trip's to-do count, from "To do · 5". */
async function todoCount(page: Page): Promise<number> {
  const text = (await todoButton(page).textContent()) ?? "";
  return Number(/(\d+)$/.exec(text)?.[1]);
}

/** Opens the log of a card: on a phone its sheet, on a desktop the card itself. Returns where it is shown. */
async function openLog(page: Page, cardLocator: Locator): Promise<Locator> {
  if (!isPhone()) return cardLocator;
  await cardLocator.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Closes a log opened by `openLog`: on a phone, its sheet. */
async function closeLog(page: Page, where: Locator): Promise<void> {
  if (!isPhone()) return;
  await where.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Shows the photo taken at `hhmm` in `where`, marked estimated, opens its tag, and returns the explanation. */
async function estimatedWhy(where: Locator, hhmm: string): Promise<Locator> {
  await where.getByRole("button", { name: new RegExp(`^Show photo \\d+, ${hhmm}, estimated$`) }).click();
  const tag = where.getByRole("button", { name: "Estimated", exact: true });
  await expect(tag).toBeVisible();
  const why = where.getByText(/^This photo had no location\./);
  // The tag toggles its explanation, which may still be open from the photo shown before.
  if ((await why.count()) === 0) await tag.click();
  return why;
}

interface FakePointsOfInterest {
  calls: { points: { lat: number; lng: number }[]; options: { names?: string } }[];
  answer(candidates: { name: string; tag: string; distanceMeters: number; providerId: string }[], afterMs?: number): void;
  fail(error: Error | undefined): void;
}
type FakeWindow = Window & { pointsOfInterest?: FakePointsOfInterest };
const poiCalls = (page: Page) =>
  page.evaluate(() => JSON.parse(JSON.stringify((window as FakeWindow).pointsOfInterest?.calls ?? [])) as FakePointsOfInterest["calls"]);
const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;
/** How many times the asks from the `from`th on carried a point at `spot`. */
const asksAt = (calls: { points: { lat: number; lng: number }[] }[], from: number, spot: { lat: number; lng: number }) =>
  calls.slice(from).flatMap((c) => c.points).filter((p) => near(p, spot)).length;

// ---- The main flow: the trip menu, a GPX track, the result, the marks ----

test("imports a GPX track from the trip menu, placing the photos without a place where the track says", async ({ page }) => {
  await fixtureTrip(page, "location-history-import-summary.png");
  const before = await todoCount(page);
  const poiBefore = (await poiCalls(page)).length;

  await chooseHistory(
    page,
    async () => {
      await openTripMenu(page);
      await expect(menuItem(page)).toBeVisible();
      // Nothing on the trip screen, such as "To do · N", may cover the open menu's entries.
      for (const item of await page.locator(".trip-menu-items button").all()) {
        expect(await item.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width - 8, r.top + r.height / 2);
          return top !== null && el.contains(top);
        }), await item.innerText()).toBe(true);
      }
      await shot(page, "location-history-menu.png");
      await menuItem(page).click();
    },
    gpxFile(),
  );

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await expect(dialog).toContainText("Placed where your history says you were");
  await expect(dialog).toContainText("1 still without a place");
  await expect(dialog).toContainText("Please check the to-do list for more details");
  // "the naming of new places ..., counting every new place it made, from a stay or a point while
  // moving": the burst's place, made from points while moving, is left to name.
  await expect(dialog).toContainText("1 place to name · 2 photos");
  // Nothing placed from the photos around them, so no "estimated" line.
  await expect(dialog).not.toContainText(/\d+ estimated/);
  await expect(dialog).not.toContainText("Placed where the adjacent photos were");
  // Photos placed from history move from "No place" to "Estimated place": the count stays.
  await expect(openListButton(dialog)).toHaveText(`Open to-do list (${String(before)})`);
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await shot(page, "location-history-result.png");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The burst is one log at a new, unnamed place at spot E, both its photos estimated.
  const burst = card(page, "15:00 – 15:04");
  await expect(burst).toHaveCount(1);
  await expect(burst).toContainText("2 of 2 estimated");
  // At a place with no name, so on the to-do list to name (photo-import.md, "Name places").
  await expect(burst).toContainText("To do");
  await expect(burst).toContainText(unnamed(spotE));
  // The 20:00 photo had positions on one side only: still on the list.
  await expect(card(page, "20:00").first()).toContainText("To do");
  await shot(page, "location-history-cards.png");

  const where = await openLog(page, burst);
  const why = await estimatedWhy(where, "15:00");
  await expect(why).toHaveText(historyWhy);
  await shot(page, "location-history-estimated-tag.png");
  await closeLog(page, where);

  // What was saved: the photos marked as estimated from history, at an inferred place at their
  // point, and nothing else of the history (spec/trip-format.md, "trip.json").
  const { tripJson } = await savedTrip(page);
  const burstPhotos = tripJson.photos.filter((p) => p.time.instant === iso("15:00") || p.time.instant === iso("15:04"));
  expect(burstPhotos.map((p) => p.estimated)).toEqual(["history", "history"]);
  const placeId = tripJson.logs.find((l) => l.id === burstPhotos[0]?.logId)?.placeId;
  const place = tripJson.places.find((p) => p.id === placeId);
  expect(place?.source).toBe("inferred");
  expect(place?.name).toBeUndefined();
  expect(place?.lat).toBeCloseTo(spotE.lat, 4);
  expect(place?.lng).toBeCloseTo(spotE.lng, 4);
  const text = JSON.stringify(tripJson);
  expect(text).not.toContain(String(unusedPoint.lat));
  expect(text).not.toContain(String(unusedPoint.lng));
  // A place made from a point while moving is looked up like any new place ("What the app does").
  expect(asksAt(await poiCalls(page), poiBefore, spotE), "the burst's place is asked about once").toBe(1);

  // The to-do list: the burst under "Estimated place", in words saying how; the 20:00 photo under "No place".
  await openTodo(page);
  const row = estimatedPlace(page).getByRole("listitem").filter({ hasText: "from your location history" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/2 of 2 photos placed at .+ from your location history\./);
  await expect(row).not.toContainText("from the photos before and after");
  await expect(row.getByRole("button", { name: /^Confirm / })).toBeVisible();
  await expect(noPlace(page)).toContainText("20:00");
  await expect(noPlace(page).getByRole("listitem").filter({ hasText: "15:00" })).toHaveCount(0);
  await shot(page, "location-history-todo.png");
  // The row the history made, as the user scrolls to it.
  await row.scrollIntoViewIfNeeded();
  await shot(page, "location-history-todo-estimated.png");
});

// "Photos placed close together in place and time form a visit"; placed from points while moving,
// "Such photos close together in place and time still form one visit ... and one log, at a new
// place at the visit's first point": a walk recorded as positions puts the burst's photos 40 m
// apart, within a visit's step. (Once 80 m apart, joining one place's log; since photos placed
// while moving keep their own point, those are two places, in both-moving-own-point.spec.ts.)
test("puts the photos of a burst taken while walking into one log at one place", async ({ page }) => {
  await fixtureTrip(page);
  // 200 m north of spot E over 20 minutes: 15:00 is 100 m along, 15:04 is 140 m.
  const walkEnd = { lat: spotE.lat + 200 / 111_195, lng: spotE.lng };
  await importFromMenu(page, gpxFile(gpx([{ at: "14:50", spot: spotE }, { at: "15:10", spot: walkEnd }])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const burst = card(page, "15:00 – 15:04");
  await expect(burst).toHaveCount(1);
  await expect(burst).toContainText("2 of 2 estimated");
  await expect(card(page, "15:04")).toHaveCount(1);
  await burst.scrollIntoViewIfNeeded();
  await shot(page, "location-history-walk-cards.png");

  // One place, one log: both photos in it, at the 15:00 photo's point.
  const { tripJson } = await savedTrip(page);
  const burstPhotos = tripJson.photos.filter((p) => p.time.instant === iso("15:00") || p.time.instant === iso("15:04"));
  expect(burstPhotos.map((p) => p.estimated)).toEqual(["history", "history"]);
  expect(new Set(burstPhotos.map((p) => p.logId)).size).toBe(1);
  const walkPlace = tripJson.places.find((p) => p.id === tripJson.logs.find((l) => l.id === burstPhotos[0]?.logId)?.placeId);
  expect(walkPlace?.lat).toBeCloseTo(spotE.lat + 100 / 111_195, 5);
  expect(walkPlace?.lng).toBeCloseTo(spotE.lng, 5);

  await openTodo(page);
  const row = estimatedPlace(page).getByRole("listitem").filter({ hasText: "from your location history" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/2 of 2 photos placed at .+ from your location history\./);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "location-history-walk-todo.png");
});

// "For photos placed this way, the history's stays also say where the user went: a stay elsewhere
// counts as going somewhere else ... So photos at one place before and after a stay elsewhere are
// two logs at that place." (location-history.md, "What the app does"). Nothing of the stay
// elsewhere is shown or kept.
test("puts the photos of a burst at one place into two logs when the history says the user went elsewhere between them", async ({ page }) => {
  await fixtureTrip(page);
  await importFromMenu(page, timelineFile(JSON.stringify({
    semanticSegments: [
      { startTime: local("14:55"), endTime: local("15:01"), visit: timelineVisit(spotE) },
      { startTime: "2026-10-01T15:01:30.000+08:00", endTime: local("15:03"), visit: timelineVisit(spotG) },
      { startTime: "2026-10-01T15:03:30.000+08:00", endTime: local("15:10"), visit: timelineVisit(spotE) },
    ],
    rawSignals: [],
  })));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Two cards at spot E, one photo each, not one card "15:00 – 15:04".
  await expect(card(page, "15:00 – 15:04")).toHaveCount(0);
  for (const time of ["15:00", "15:04"]) {
    await expect(card(page, time)).toHaveCount(1);
    await expect(card(page, time)).toContainText("1 of 1 estimated");
    await expect(card(page, time)).toContainText(unnamed(spotE));
  }
  // One place, one marker naming its two visits; nothing at spot G.
  await expect(pin(page, `${unnamed(spotE)}, 2 visits`)).toBeVisible();
  await expect(pin(page, unnamed(spotG))).toHaveCount(0);
  await expect(page.getByText(unnamed(spotG))).toHaveCount(0);
  await card(page, "15:00").scrollIntoViewIfNeeded();
  await shot(page, "location-history-stay-split-cards.png");

  // Saved: two logs sharing one place at spot E, and nothing of spot G.
  const { tripJson } = await savedTrip(page);
  const burstPhotos = tripJson.photos.filter((p) => p.time.instant === iso("15:00") || p.time.instant === iso("15:04"));
  expect(burstPhotos.map((p) => p.estimated)).toEqual(["history", "history"]);
  expect(new Set(burstPhotos.map((p) => p.logId)).size).toBe(2);
  const placeIds = new Set(burstPhotos.map((p) => tripJson.logs.find((l) => l.id === p.logId)?.placeId));
  expect(placeIds.size).toBe(1);
  const place = tripJson.places.find((p) => placeIds.has(p.id));
  expect(place?.lat).toBeCloseTo(spotE.lat, 4);
  expect(place?.lng).toBeCloseTo(spotE.lng, 4);
  const text = JSON.stringify(tripJson);
  expect(text).not.toContain(String(spotG.lat));
  expect(text).not.toContain(String(spotG.lng));

  // The to-do list asks about each log's place once, in words saying how, and never shows spot G.
  await openTodo(page);
  const rows = estimatedPlace(page).getByRole("listitem").filter({ hasText: "from your location history" });
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) await expect(row).toContainText(/1 of 1 photos? placed at .+ from your location history\./);
  await expect(page.getByText(unnamed(spotG))).toHaveCount(0);
  await rows.first().scrollIntoViewIfNeeded();
  await shot(page, "location-history-stay-split-todo.png");
});

test("imports a Google Maps Timeline export, offering points of interest for the places made from stays and from points while moving", async ({ page }) => {
  await fixtureTrip(page);
  const poiBefore = (await poiCalls(page)).length;
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.answer([{ name: "Riverside Park", tag: "leisure=park", distanceMeters: 12, providerId: "osm:W9001" }]);
  });

  await importFromMenu(page, timelineFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 placed from location history");
  await expect(dialog).not.toContainText("still without a place");
  // Both new places, the stay's at spot F and the path's at spot E, are left to name.
  await expect(dialog).toContainText("2 places to name · 3 photos");
  await expect(dialog).not.toContainText("Named");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // Both were looked up, each once: the place made from the stay at spot F and the one on the path at spot E.
  const calls = await poiCalls(page);
  expect(asksAt(calls, poiBefore, spotF), "the stay's place asked about once").toBe(1);
  expect(asksAt(calls, poiBefore, spotE), "the path's place asked about once").toBe(1);
  // Named as an import names its places: by each place's own name (spec/features/map.md, "By name").
  for (const call of calls.slice(poiBefore)) expect(call.options.names).toBe("local");
  await expect(card(page, "20:00").filter({ hasText: unnamed(spotF) })).toHaveCount(1);
  await expect(card(page, "15:00 – 15:04")).toContainText(unnamed(spotE));

  // Offered, not taken: tapping it names the place.
  await openTodo(page);
  await placeRows(page).filter({ hasText: "20:00" }).getByRole("button", { name: "Riverside Park · Park · 12 m", exact: true }).click();
  await backToTrip(page);
  await expect(card(page, "20:00").filter({ hasText: "Riverside Park" })).toHaveCount(1);
});

// "offline or when the lookup fails, the result says so as an import's summary does."
test("offline, says the new places were left unnamed", async ({ page, context }) => {
  await fixtureTrip(page);
  const poiBefore = (await poiCalls(page)).length;
  await goOffline(page, context);

  await importFromMenu(page, timelineFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 placed from location history");
  await expect(dialog).toContainText("You were offline, so new places were left unnamed");
  expect((await poiCalls(page)).length).toBe(poiBefore);
});

// "... when the lookup fails, the result says so as an import's summary does" (photo-import.md,
// "After import": a busy service is "a line, not an error"); "Looking up names": "A new place a
// location history import made, from a stay or a point while moving, is owed one as an import's is".
test("when the points-of-interest service is busy, says so in a line, not an error, both new places owed a lookup", async ({ page }) => {
  await fixtureTrip(page);
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.fail(Object.assign(new Error("Overpass is busy"), { name: "BusyError" }));
  });

  await importFromMenu(page, timelineFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 placed from location history");
  await expect(dialog).toContainText("The place-lookup service is busy, so the app will look again for the places left to name");
  await expect(dialog).not.toContainText("Couldn't look up");
  await expect(dialog).not.toContainText("Named");
  await expect(dialog.getByRole("button", { name: "View details" })).toHaveCount(0);
  await shot(page, "location-history-poi-busy.png");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(card(page, "20:00").first()).toContainText(unnamed(spotF));

  const places = (await savedTrip(page)).tripJson.places as { lat: number; lng: number; name?: string; lookUp?: boolean }[];
  const at = (spot: { lat: number; lng: number }) => places.find((p) => Math.abs(p.lat - spot.lat) < 1e-4 && Math.abs(p.lng - spot.lng) < 1e-4);
  expect(at(spotF)?.lookUp).toBe(true);
  expect(at(spotE)?.lookUp).toBe(true);

  // The trip opens again, the service no longer busy: both places are asked about, in one ask.
  await page.reload();
  await expect(card(page, "20:00").first()).toBeVisible();
  await expect.poll(async () => (await poiCalls(page)).length).toBe(1);
  const [ask] = await poiCalls(page);
  expect(ask?.points).toHaveLength(2);
  expect(asksAt(await poiCalls(page), 0, spotF)).toBe(1);
  expect(asksAt(await poiCalls(page), 0, spotE)).toBe(1);
});

// photo-import.md, "Looking up names", "When it looks": "while the trip is open and places to look
// up are left after a lookup that was busy ..., again after 1 minute"; a location history
// import's ask is such a lookup. "One status line": the busy line, counting down.
test("when the points-of-interest service was busy, the to-do list shows the busy countdown and asks again about the new places after a minute", async ({ page }) => {
  await page.clock.install();
  await fixtureTrip(page);
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.fail(Object.assign(new Error("Overpass is busy"), { name: "BusyError" }));
  });
  await importFromMenu(page, timelineFile());
  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const asked = (await poiCalls(page)).length;

  await openTodo(page);
  await expect(statusLine(page)).toContainText(/The place-lookup service is busy, looking again in \d+:\d\d/);
  await expect(lookAgainNow(page)).toBeVisible();
  const text = (await statusLine(page).textContent()) ?? "";
  const m = /looking again in (\d+):(\d\d)/.exec(text);
  const left = Number(m?.[1]) * 60 + Number(m?.[2]);
  expect(left, "about a minute").toBeLessThanOrEqual(60);
  expect(left, "about a minute").toBeGreaterThan(30);
  await page.clock.fastForward(Math.max(0, left - 3) * 1000);
  await page.waitForTimeout(500);
  expect((await poiCalls(page)).length, "not asked again before the minute is up").toBe(asked);
  await page.clock.fastForward(5_000);
  await expect.poll(async () => (await poiCalls(page)).length, { message: "asked again a minute after the busy lookup" }).toBe(asked + 1);
  const ask = (await poiCalls(page))[asked];
  // The stay's place at spot F and the path's at spot E.
  expect(ask?.points).toHaveLength(2);
  expect(ask?.points.some((p) => near(p, spotF))).toBe(true);
  expect(ask?.points.some((p) => near(p, spotE))).toBe(true);
});

// photo-import.md, "Otherwise a new place": several points of interest leave the place to name,
// and the summary counts "1 place to name · 2 photos"; the history's result says it in the same words.
test("when several points of interest are near a stay, says how many places are left to name and their photos", async ({ page }) => {
  await fixtureTrip(page);
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.answer([
      { name: "Riverside Park", tag: "leisure=park", distanceMeters: 15, providerId: "osm:W9001" },
      { name: "Riverside Café", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N9002" },
    ]);
  });
  // A stay at spot F through the 15:00 burst, so both its photos go to the place made from it.
  const stayThroughBurst = JSON.stringify({
    semanticSegments: [
      {
        startTime: local("14:45"),
        endTime: local("15:15"),
        visit: { topCandidate: { placeLocation: { latLng: `${String(spotF.lat)}°, ${String(spotF.lng)}°` } } },
      },
    ],
  });

  await importFromMenu(page, timelineFile(stayThroughBurst));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await expect(dialog).toContainText("1 place to name · 2 photos");
  await expect(dialog).not.toContainText("Named");
  await expect(openListButton(dialog)).toBeVisible();
  await shot(page, "location-history-to-name.png");
  await openListButton(dialog).click();
  // Its row offers the candidates, beside the trip's other places with no name; its estimated
  // row offers them too ("Naming from the row"), so only the "Name places" rows are counted.
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  const row = placeRows(page).filter({ hasText: "Riverside Park" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Several places nearby");
});

// ---- Places made from points while moving, named from their "Estimated place" rows ----

const riversidePark: Candidate = { name: "Riverside Park", tag: "leisure=park", distanceMeters: 12, providerId: "osm:W9001" };
const riversideCafe: Candidate = { name: "Riverside Café", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N9002" };
const historyRow = (page: Page) => estimatedPlace(page).getByRole("listitem").filter({ hasText: "from your location history" });
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });
/** Google Maps at a point outside mainland China, as "Open in maps" opens it in a browser. */
const googleHref = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

// location-history.md, "What the app does": "New places, made from a stay or from a point while
// moving, are named from points of interest as an import names its new places"; "The result":
// the naming lines count every new place. photo-import.md, "Estimated place", "Naming from the
// row" and "Naming and confirming are separate".
test("a track placing photos from points while moving looks up their new place, whose Estimated place row offers the candidates; naming there keeps the estimate until confirmed", async ({ page }) => {
  await fixtureTrip(page);
  const poiBefore = (await poiCalls(page)).length;
  await setPoi(page, { otherwise: [riversidePark, riversideCafe] });

  await importFromMenu(page, gpxFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await expect(dialog).toContainText("1 place to name · 2 photos");
  expect(asksAt(await poiCalls(page), poiBefore, spotE), "the burst's place is asked about once").toBe(1);
  await openListButton(dialog).click();

  // The burst's row: its place's state, the candidates, "Open in maps", then "Confirm <coordinates>".
  const row = historyRow(page);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`2 of 2 photos placed at ${unnamed(spotE)} from your location history.`);
  await expect(row).toContainText("Several places nearby");
  await expect(candidateButtons(row)).toHaveText(["Riverside Park · Park · 12 m", "Riverside Café · Café · 22 m"]);
  await expect(openInMaps(row)).toHaveAttribute("href", googleHref(spotE));
  await expect(row.getByRole("button", { name: `Confirm ${unnamed(spotE)}`, exact: true })).toBeVisible();
  // The place's "Name places" row is there too, with the same candidates.
  const placeRow = placeRows(page).filter({ hasText: "15:00" });
  await expect(placeRow).toHaveCount(1);
  await expect(candidateButtons(placeRow)).toHaveCount(2);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "location-history-estimated-candidates.png");

  await row.getByRole("button", { name: "Riverside Park · Park · 12 m", exact: true }).click();

  // Named: its "Name places" row goes; the estimated row stays, saying the name, with Confirm alone.
  await expect(placeRows(page).filter({ hasText: "15:00" })).toHaveCount(0);
  await expect(row).toContainText("2 of 2 photos placed at Riverside Park from your location history.");
  await expect(row.getByRole("button", { name: "Confirm Riverside Park", exact: true })).toBeVisible();
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(openInMaps(row)).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "location-history-estimated-named.png");
  const burstPhotos = async () => (await savedTrip(page)).tripJson.photos.filter((p) => p.time.instant === iso("15:00") || p.time.instant === iso("15:04"));
  await expect.poll(async () => {
    const { tripJson } = await savedTrip(page);
    const logId = (await burstPhotos())[0]?.logId;
    const placeId = tripJson.logs.find((l) => l.id === logId)?.placeId;
    return tripJson.places.find((p) => p.id === placeId)?.name;
  }).toBe("Riverside Park");
  expect((await burstPhotos()).map((p) => p.estimated), "still estimated").toEqual(["history", "history"]);

  // Confirming clears the estimate: the row goes.
  await row.getByRole("button", { name: "Confirm Riverside Park", exact: true }).click();
  await expect(historyRow(page)).toHaveCount(0);
  await expect.poll(async () => (await burstPhotos()).map((p) => p.estimated)).toEqual([undefined, undefined]);
});

// photo-import.md, "Looking up names": "A new place a location history import made, from a stay or a
// point while moving, is owed one as an import's is"; the mark is saved, and the place is looked up
// when the trip next opens online; its "Estimated place" row then offers what was found.
test("offline, the place made from points while moving is owed a lookup, asked about when the trip next opens online, and its Estimated place row then offers the candidates", async ({ page, context }) => {
  await fixtureTrip(page);
  await goOffline(page, context);

  await importFromMenu(page, gpxFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await expect(dialog).toContainText("You were offline, so new places were left unnamed");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(async () => {
    const places = (await savedTrip(page)).tripJson.places as { lat: number; lng: number; lookUp?: boolean }[];
    return places.find((p) => near(p, spotE))?.lookUp;
  }, { message: "the burst's place is owed a lookup" }).toBe(true);

  // The trip opens again, online, in a new page: the place is asked about as it opens.
  const address = page.url();
  await page.close();
  await context.setOffline(false);
  const again = await context.newPage();
  await poiFromStart(again, { otherwise: [riversidePark, riversideCafe] });
  await again.goto(address);
  await expect(card(again, "15:00 – 15:04")).toBeVisible();
  await expect.poll(async () => asksAt(await poiAsks(again), 0, spotE), { message: "asked about once as the trip opens" }).toBe(1);

  await openTodo(again);
  const row = historyRow(again);
  await expect(candidateButtons(row)).toHaveCount(2);
  await expect(row).toContainText("Several places nearby");
  await expect(openInMaps(row)).toBeVisible();
});

// "What the app does": a place made from a point while moving that a later stay's visit joins, in
// the same import, is one new place, looked up once.
test("a place made from points while moving that a later stay joins is looked up once", async ({ page }) => {
  await fixtureTrip(page);
  const poiBefore = (await poiCalls(page)).length;
  // Moving through spot E around the burst, then a stay at spot E around the 20:00 photo.
  const pathThenStay = JSON.stringify({
    semanticSegments: [
      {
        startTime: local("14:45"),
        endTime: local("15:15"),
        timelinePath: [
          { point: `${String(spotE.lat)}°, ${String(spotE.lng)}°`, time: local("14:55") },
          { point: `${String(spotE.lat)}°, ${String(spotE.lng)}°`, time: local("15:08") },
        ],
      },
      {
        startTime: local("19:30"),
        endTime: local("20:30"),
        visit: { topCandidate: { placeLocation: { latLng: `${String(spotE.lat)}°, ${String(spotE.lng)}°` } } },
      },
    ],
  });

  await importFromMenu(page, timelineFile(pathThenStay));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 placed from location history");
  await expect(dialog).toContainText("1 place to name · 3 photos");
  const places = (await savedTrip(page)).tripJson.places as { lat: number; lng: number }[];
  expect(places.filter((p) => near(p, spotE)), "one place at spot E").toHaveLength(1);
  expect(asksAt(await poiCalls(page), poiBefore, spotE), "asked about once").toBe(1);
});

// ---- The other entry points ----

// photo-import.md, "After import": "When photos are left to place, it offers importing location history."
test("is offered in the summary of a photo import that left photos without a place, and not otherwise", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await expect(historyButton(importSummary(page))).toHaveCount(0);
  await importSummary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths(["no-gps-moved.jpg", "no-gps-burst.jpg", "large.jpg"]));
  await expect(historyButton(importSummary(page))).toBeVisible();
  await chooseHistory(page, () => historyButton(importSummary(page)).click(), gpxFile());

  await expect(result(page)).toBeVisible({ timeout: 30_000 });
  await expect(importSummary(page)).toHaveCount(0);
  await expect(result(page)).toContainText("2 placed from location history");
});

// photo-import.md, "A to-do list": "The 'no place' group offers importing location history."
test("is offered in the to-do list's No place group", async ({ page }) => {
  await fixtureTrip(page);
  await openTodo(page);
  await expect(historyButton(noPlace(page))).toBeVisible();
  // Once: in the group, not on each row.
  await expect(historyButton(page)).toHaveCount(1);
  await chooseHistory(page, () => historyButton(noPlace(page)).click(), gpxFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await openListButton(dialog).click();
  await expect(dialog).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
  await expect(estimatedPlace(page)).toContainText("from your location history");
});

// "None of them is offered in the read-only view or the demo."
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTripMenu(page);
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  await expect(menuItem(page)).toHaveCount(0);
  await expect(historyButton(page)).toHaveCount(0);
  await openTripMenu(page);

  // The demo has no log without a place, so its to-do list has no "No place" group to offer it in;
  // nothing on its list offers it either.
  await openTodo(page);
  await expect(todoHeading(page)).toBeVisible();
  await expect(noPlace(page)).toHaveCount(0);
  await expect(historyButton(page)).toHaveCount(0);
});

// ---- While it runs ----

// "While it reads and places, the trip shows 'Reading location history…' where an import shows its
// progress, and the trip's other work waits, as for a photo import."
test("shows 'Reading location history…' while it runs, and the trip's other work waits", async ({ page }) => {
  await installReadGate(page);
  await fixtureTrip(page);
  await holdReads(page);
  await importFromMenu(page, gpxFile());

  await expect(page.getByText("Reading location history…", { exact: true })).toBeVisible();
  // The to-do list, and its "No place" group's button with it, cannot be opened while work runs.
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
  await expectAddingWaits(page);
  await shot(page, "location-history-reading.png");
  // Importing history again waits too: the trip menu's entry is there, and disabled.
  await openTripMenu(page);
  await expect(menuButtonItem(page)).toBeVisible();
  await expect(menuButtonItem(page)).toBeDisabled();
  await openTripMenu(page);

  await releaseReads(page);
  await expect(result(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Reading location history…", { exact: true })).toHaveCount(0);
});

// ---- What else it can say ----

// "A file that cannot be read, or that is not a location history in a shape the app reads, shows
// its error, with the full error a click away; the trip is unchanged."
test("shows the error of a file that is not a location history, with the full error a click away, and changes nothing", async ({ page }) => {
  await fixtureTrip(page);
  const before = (await savedTrip(page)).tripJson;

  await importFromMenu(page, { name: "notes.txt", text: "Shopping list: tea, rice, a new umbrella" });

  const details = page.getByRole("button", { name: "View details" });
  await expect(details).toBeVisible({ timeout: 30_000 });
  const notice = page.getByRole("alert").or(result(page)).filter({ has: page.getByRole("button", { name: /^(View|Hide) details$/ }) });
  await expect(notice).toContainText(/location history/i);
  await expect(notice).not.toContainText("placed from location history");
  await shot(page, "location-history-error.png");
  await details.click();
  await expect(notice).toContainText(/Error/);
  expect((await savedTrip(page)).tripJson).toEqual(before);
});

// "'Your location history has nothing between 20 Oct and 24 Oct.' when the file holds no position
// within the trip's span (the span's dates without the margin)."
test("says when the history has nothing within the trip's dates, and changes nothing", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "no-gps-moved.jpg", "no-gps-burst.jpg", "kaohsiung-day-2.jpg"]));
  await importSummary(page).getByRole("button", { name: "Close" }).click();
  const before = (await savedTrip(page)).tripJson;

  // A walk in September, long before the trip.
  await importFromMenu(page, gpxFile(gpx([
    { at: "10:00", spot: spotE, date: "2026-09-12" },
    { at: "10:30", spot: spotF, date: "2026-09-12" },
  ])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("Your location history has nothing between 1 Oct and 2 Oct.");
  await expect(dialog).not.toContainText("placed from location history");
  // "Nothing new is kept when the file holds no position within the trip's span ... so the result
  // never says that and 'kept' of the same file" (location-history.md, "What is kept").
  await expect(dialog).not.toContainText("kept on this device");
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  expect((await savedTrip(page)).tripJson).toEqual(before);
});

test("says when no photo in the trip is waiting for a place", async ({ page }) => {
  await createTrip(page);
  // The one point of interest offered is tapped to name the place, so nothing is left on the to-do list.
  await page.evaluate(() => {
    (window as FakeWindow).pointsOfInterest?.answer([{ name: "Ximen Station", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }]);
  });
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await importSummary(page).getByRole("button", { name: /^Open to-do list/ }).click();
  await page.getByRole("button", { name: "Ximen Station · Station · 5 m", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(todoButton(page)).toHaveCount(0);

  await importFromMenu(page, gpxFile());

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("No photo in this trip is waiting for a place.");
  await expect(dialog).not.toContainText("placed from location history");
  // Nothing on the to-do list: only "Close".
  await expect(openListButton(dialog)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

// "'No photo in this trip is waiting for a place.' when there was nothing to place, whatever the
// file holds": not also that the history has nothing within the trip's dates.
test("says only that no photo is waiting for a place when there is nothing to place and the history is from other dates", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));
  await importSummary(page).getByRole("button", { name: "Close" }).click();

  await importFromMenu(page, gpxFile(gpx([
    { at: "10:00", spot: spotE, date: "2026-09-12" },
    { at: "10:30", spot: spotF, date: "2026-09-12" },
  ])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("No photo in this trip is waiting for a place.");
  await expect(dialog).not.toContainText("Your location history has nothing");
  await expect(dialog).not.toContainText("placed from location history");
});

// "First it places what the photos around them now agree on, as an import does, since the user may
// have placed rows since." The result then says "N estimated", in an import summary's words.
test("first places the photos that the photos around them now agree on, and says so", async ({ page }) => {
  // editTrip's rows with no place, 15:00 – 15:20, now sit between a photo at the temple at 14:40 and
  // a log the user has since placed at the temple at 15:30.
  const trip: EditTrip = {
    ...editTrip,
    logs: [
      ...editTrip.logs,
      { id: "tea", time: { instant: utc("14:40"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("09:00"), placeId: "temple" },
      { id: "back", time: { instant: utc("15:30"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("09:00"), placeId: "temple", placeSetByUser: true },
    ],
    photos: [
      ...editTrip.photos,
      { id: "t1", logId: "tea", contentHash: "c".repeat(64), time: { instant: utc("14:40"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: 25.0333, lng: 121.5 } },
      { id: "k1", logId: "back", contentHash: "d".repeat(64), time: { instant: utc("15:30"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "absent" } },
    ],
  };
  await openEditTrip(page, trip);

  // The history says nothing about 15:00 – 15:20, only where the user was at lunch.
  await importFromMenu(page, gpxFile(gpx([{ at: "12:00", spot: spotE }])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("3 estimated");
  await expect(dialog).toContainText("Placed where the adjacent photos were");
  await expect(dialog).not.toContainText("placed from location history");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const after = await saved(page);
  for (const id of ["b1", "b2", "z1"]) expect(after.photos.find((p) => p.id === id)?.estimated, id).toBe("neighbours");
});

// ---- Marks of a trip saved with photos estimated both ways ----

// "Marks": a log's card counts them in "N of M estimated"; the tag explains; the to-do row has one
// line per way a log's photos were estimated when they were estimated both ways.
test("marks photos placed from history on the card, the tag and the to-do list, beside photos placed from their neighbours", async ({ page }) => {
  const trip: EditTrip = {
    ...editTrip,
    photos: [
      ...editTrip.photos,
      { id: "m4", logId: "morning", contentHash: "e".repeat(64), time: { instant: utc("10:15"), zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "absent" }, estimated: "history" },
    ],
  };
  await openEditTrip(page, trip);

  const morning = logById(page, "morning");
  await expect(morning).toContainText("2 of 4 estimated");
  const where = await openLog(page, morning);
  await expect(await estimatedWhy(where, "10:15")).toHaveText(historyWhy);
  await expect(await estimatedWhy(where, "10:10")).toHaveText(/photos taken just before it and just after it/);
  await closeLog(page, where);

  await openTodo(page);
  const row = estimatedPlace(page).getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("1 of 4 photos placed at Temple by estimate, from the photos before and after.");
  await expect(row).toContainText("1 of 4 photos placed at Temple from your location history.");
  await shot(page, "location-history-both-ways.png");
  await row.getByRole("button", { name: "Confirm Temple", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Estimated place/ })).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).photos.find((p) => p.id === "m4")?.estimated).toBeUndefined();
  await backToTrip(page);
  await expect(morning).not.toContainText("estimated");
});

// ---- The map after the import ----

// "As after a photo import, the map frames the places this import placed photos at, from the
// history or from their neighbours, and one that placed nothing leaves the map as it was"
// (photo-import.md, "The map shows the import"; timeline.md, "Following the map": the first log
// in the frame becomes current). The rules with many cases are in src/domain/import-frame.test.ts.

/**
 * Kyoto on 28 September, Tokyo on the 29th and Osaka on 3 October, with the Taipei burst of
 * 1 October imported without a place: the log the history import makes current is then not the one
 * the trip opens on, and Tokyo's card is not at the end of a phone's row, so it can be made current.
 */
const japanFirst: StoredTrip = {
  trip: { id: "japan-first", name: "Japan, then Taipei", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "tower", lat: 35.6586, lng: 139.7454, name: "Tokyo Tower", source: "manual" },
    { id: "castle", lat: 34.6873, lng: 135.5262, name: "Osaka Castle", source: "manual" },
  ],
  logs: [
    { id: "temple", time: { instant: "2026-09-28T00:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-09-28T00:00:00Z", placeId: "temple" },
    { id: "tower", time: { instant: "2026-09-29T01:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-09-29T01:00:00Z", placeId: "tower" },
    { id: "castle", time: { instant: "2026-10-03T01:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-10-03T01:00:00Z", placeId: "castle" },
  ],
};

/** The Japan trip with the burst imported without a place, Tokyo Tower current and the map moved by hand. */
async function burstAfterJapan(page: Page): Promise<{ x: number; y: number }> {
  await openStoredTrip(page, japanFirst);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  // The import places nothing, so it leaves Tokyo Tower current (both-import-frame.spec.ts).
  await importFiles(page, fixturePaths(["no-gps-moved.jpg", "no-gps-burst.jpg"]));
  await importSummary(page).getByRole("button", { name: "Close" }).click();
  await expect(importSummary(page)).toHaveCount(0);
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await dragMap(page, -80, 40);
  return settledCentre(pin(page, "Temple"));
}

/** The log at `name` is current: its pin holds the halo and its card is in view, marked current on a desktop. */
async function expectCurrent(page: Page, name: string): Promise<void> {
  await expect(pin(page, name)).toHaveAttribute("aria-current", "location");
  const current = page.locator("[data-log-id]").filter({ hasText: name });
  await expect(current).toBeInViewport();
  if (!isPhone()) await expect(current).toHaveAttribute("aria-current", "true");
}

const moved = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

test("frames the places the history placed photos at, making the first of their logs current", async ({ page }) => {
  await burstAfterJapan(page);

  await importFromMenu(page, gpxFile(gpx([
    { at: "14:50", spot: spotE },
    { at: "15:10", spot: spotE },
  ])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 placed from location history");
  await expect(pin(page, unnamed(spotE))).toHaveAttribute("aria-current", "location");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expectInView(page, unnamed(spotE));
  await settledCentre(pin(page, unnamed(spotE)));
  expect(await inView(page, "Temple"), "Kyoto is left out of the frame").toBe(false);
  expect(await inView(page, "Tokyo Tower"), "Tokyo is left out of the frame").toBe(false);
  expect(await inView(page, "Osaka Castle"), "Osaka is left out of the frame").toBe(false);
  await expectCurrent(page, unnamed(spotE));
  await shot(page, "location-history-framed.png");
});

test("leaves the map and the current log as they were when the history placed nothing", async ({ page }) => {
  const before = await burstAfterJapan(page);

  // Only where the user was at lunch: nothing around the burst.
  await importFromMenu(page, gpxFile(gpx([{ at: "12:00", spot: spotE }])));

  const dialog = result(page);
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog).toContainText("2 still without a place");
  await expect(dialog).not.toContainText("placed from location history");
  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(moved(await settledCentre(pin(page, "Temple")), before)).toBeLessThan(2);
  await expectCurrent(page, "Tokyo Tower");
});
