import { expect, test, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton, todoHeading } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, savedTrip, spots } from "./import-helpers";
import { openTrip, twelve } from "./lookup-names-shared";
import { setLookup } from "./name-lookup-setting-shared";
import { brokenFailure, busyFailure, expectAsks, lookUpAgain, namePlaces, poiAsks, poiFromStart, preloadAsks, preloadFromStart, type Candidate, type Failure, type Point, type PointAnswer } from "./poi-helpers";
import { backToTrips, listHeading, tripHeading } from "./trip-list-shared";

// The preload at import, what a user sees of it (the plan's "PR B addition: preload at import",
// revisions 1 to 5, the user's decisions via the PM, January 2027: preload at import, then preload
// runs of stops; spec/features/map.md, "Lookups kept on the device", "What is sent", "A busy
// service", "Asking for many places at once"; spec/features/photo-import.md, "Placing photos",
// "Places a short walk apart", "Turned off by the user", "Look up again"):
//
// - an import first asks Overpass about the stops it is to name that lie in runs: consecutive
//   stops, in time order, under 150 m apart. The stops it answers are named from the device,
//   without asking Photon. A lone stop is not sent to the preload and is asked of Photon as before;
// - when the preload fails or is busy, the import asks Photon as before and shows no error;
// - the first chunk that fails stops the preload: its stops, and those of later chunks, are asked
//   of Photon, and later chunks are never sent to the preload; a run cut by a chunk's end goes on
//   in the next chunk;
// - "Look up again", lookups when a trip opens and an import while "Look up names automatically" is
//   Off send nothing to the preload.
//
// The fakes (poi-helpers.ts): `window.pointsOfInterest` stands in for Photon and its Overpass
// fallback, `window.poiPreload` for the preload's Overpass. In e2e mode src/main.tsx sends the
// preload 2 places to a chunk, so a few photos show the chunks. Each stop gets different names from
// each fake, so what a place was offered tells which answered. Nothing here is on screen in a new
// way, so this runs once, at phone size. The rules are in src/providers/kept-lookups.test.ts and
// tests/run-import.test.ts.
//
// Stops in runs come from the fixtures taken close together (scripts/make-photo-fixtures.mjs): spot
// A and its second burst 56 m north (1 Oct, 10:00 and 10:01, Taipei), Arashiyama's café and its
// station 67 m north (5 Oct, 10:20 and 16:57), Kibune's shrine and a point 56 m north in its grounds
// (6 Oct, 11:00 and 11:20). Each second one is a visit the import puts at the first one's place, whose
// point it asks about too ("Places a short walk apart"). Spot B (1 Oct, 16:10) and Kaohsiung (2 Oct)
// are lone stops.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

const arashiyama: Point = { lat: 35 + 51 / 3600, lng: 135 + 40 / 60 + 39 / 3600 };
const kibune: Point = { lat: 35 + 7 / 60 + 18 / 3600, lng: 135 + 45 / 60 + 47 / 3600 };
const stops = [
  { label: "A", file: "gps-and-zone.jpg", at: spots.A },
  { label: "A burst", file: "visit-a-burst.jpg", at: { lat: spots.A.lat + 1.81 / 3600, lng: spots.A.lng } },
  { label: "B", file: "rotated.jpg", at: spots.B },
  { label: "Kaohsiung", file: "kaohsiung-day-2.jpg", at: spots.K },
  { label: "Arashiyama", file: "arashiyama-cafe-1020.jpg", at: arashiyama },
  { label: "Station", file: "arashiyama-station-1657.jpg", at: { lat: 35 + 53.17 / 3600, lng: arashiyama.lng } },
  { label: "Kibune", file: "kibune-shrine-1100.jpg", at: kibune },
  { label: "Upper", file: "kibune-upper-1120.jpg", at: { lat: kibune.lat + 1.81 / 3600, lng: kibune.lng } },
];
type Stop = typeof stops[number];
const [a, burst, b, kaohsiung, cafe, station, shrine, upper] = stops as [Stop, Stop, Stop, Stop, Stop, Stop, Stop, Stop];

/** What the preload finds at a stop, and what Photon finds there: told apart by name. */
const preloaded = (s: Stop, i = stops.indexOf(s)): Candidate => ({ name: `${s.label} Teahouse`, tag: "amenity=cafe", distanceMeters: 8, providerId: `osm:N${String(9100 + i)}` });
const fromPhoton = (s: Stop, i = stops.indexOf(s)): Candidate => ({ name: `${s.label} Museum`, tag: "tourism=museum", distanceMeters: 20, providerId: `osm:W${String(9200 + i)}` });
const preloadAnswers = (failing?: { at: Stop; fails: Failure }): PointAnswer[] =>
  stops.map((s) => (failing?.at === s ? { at: s.at, fails: failing.fails } : { at: s.at, found: [preloaded(s)] }));
const photonAnswers: PointAnswer[] = stops.map((s) => ({ at: s.at, found: [fromPhoton(s)] }));

const close = (p: Point, q: Point) => Math.abs(p.lat - q.lat) < 1e-5 && Math.abs(p.lng - q.lng) < 1e-5;
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
/** Words a failure of the lookup would show. */
const failureWords = /busy|didn't answer|Couldn't|went wrong|offline|No network/;

/** Imports the photos of `chosen` and waits for the summary, which opens once naming places has ended. */
async function importStops(page: Page, chosen: Stop[]): Promise<void> {
  await chooseImport(page, fixturePaths(chosen.map((s) => s.file)));
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
}

/** Closes the summary and, if it opened the to-do list, the list too. */
async function closeSummary(page: Page): Promise<void> {
  await summary(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(todoHeading(page).or(todoButton(page)).first()).toBeVisible();
  if (await todoHeading(page).isVisible()) await backToTrip(page);
}

/** Goes back to the trip list and makes another trip, whose lookups share what the device keeps. */
async function anotherTrip(page: Page, name: string): Promise<void> {
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

interface SavedPlace { lat: number; lng: number; name?: string; candidates?: Candidate[] }
const savedPlaces = async (page: Page, trip?: string) => (await savedTrip(page, trip)).tripJson.places as SavedPlace[];
/** The names offered, as saved, for the place at each stop. */
async function offeredAt(page: Page, at: Stop[], trip?: string): Promise<(string[] | undefined)[]> {
  const places = await savedPlaces(page, trip);
  return at.map((s) => places.find((p) => close(p, s.at))?.candidates?.map((c) => c.name));
}
/** The name, as saved, of the place at each stop. */
async function namedAt(page: Page, at: Stop[], trip?: string): Promise<(string | undefined)[]> {
  const places = await savedPlaces(page, trip);
  return at.map((s) => places.find((p) => close(p, s.at))?.name);
}

const photonPoints = async (page: Page) => (await poiAsks(page)).flatMap((ask) => ask.points);
const carriesAny = (points: Point[], at: Stop[]) => points.some((p) => at.some((s) => close(p, s.at)));
/** Whether each ask carried exactly these stops, in this order. */
const askedInOrder = (asked: { points: Point[] }[], expected: Stop[][]) =>
  asked.length === expected.length && expected.every((chunk, i) => asked[i]?.points.length === chunk.length && chunk.every((s, k) => close(asked[i]?.points[k] ?? { lat: 0, lng: 0 }, s.at)));
const pointsOf = (asked: { points: Point[] }[]) => JSON.stringify(asked.map((x) => x.points));

test("with the preload answering, an import names the stops of runs from it, 2 to a chunk, and asks Photon only about the lone stops", async ({ page }) => {
  const chosen = [a, kaohsiung, cafe, station, shrine, upper];
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Preloaded");

  await importStops(page, chosen);

  const asks = await preloadAsks(page);
  expect(askedInOrder(asks, [[cafe, station], [shrine, upper]]), `the two runs, in time order, were sent as ${pointsOf(asks)}`).toBe(true);
  expect(asks[0]?.serverSeconds, "the first chunk asks Overpass to finish within 7 s").toBe(7);
  const asked = await photonPoints(page);
  expect(asked, "Photon asked about the two lone stops only").toHaveLength(2);
  for (const s of [a, kaohsiung]) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
  await expect(summary(page)).not.toContainText(failureWords);
  expect(await offeredAt(page, [a, kaohsiung, cafe, shrine])).toEqual([[fromPhoton(a).name], [fromPhoton(kaohsiung).name], [preloaded(cafe).name], [preloaded(shrine).name]]);
  // Each second burst has its own clear point of interest from the preload, so it was kept apart and named after it.
  expect(await namedAt(page, [station, upper])).toEqual([preloaded(station).name, preloaded(upper).name]);
});

test("an import of lone stops only sends nothing to the preload and asks Photon about each", async ({ page }) => {
  const lone = [a, b, kaohsiung];
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Far apart");

  await importStops(page, lone);

  expect(await preloadAsks(page)).toEqual([]);
  const asked = await photonPoints(page);
  expect(asked).toHaveLength(3);
  for (const s of lone) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
  await expect(summary(page)).toContainText("3 places to name · 3 photos");
  await expect(summary(page)).not.toContainText(failureWords);
  expect(await offeredAt(page, lone)).toEqual(lone.map((s) => [fromPhoton(s).name]));
});

test.describe("a preload that did not answer", () => {
  for (const [what, fails] of [["busy", busyFailure], ["failed", brokenFailure]] as const) {
    test(`with the preload ${what}, the import asks Photon as before and shows no error`, async ({ page }) => {
      const chosen = [a, cafe, station];
      await preloadFromStart(page, { fail: fails });
      await poiFromStart(page, { byPoint: photonAnswers });
      await createTrip(page, "Preload down");

      await importStops(page, chosen);

      const asks = await preloadAsks(page);
      expect(askedInOrder(asks, [[cafe, station]]), `the run sent once, its failure ending the preload; sent ${pointsOf(asks)}`).toBe(true);
      const asked = await photonPoints(page);
      expect(asked).toHaveLength(3);
      for (const s of chosen) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
      await expect(summary(page)).not.toContainText(failureWords);
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(await offeredAt(page, [a, cafe])).toEqual([[fromPhoton(a).name], [fromPhoton(cafe).name]]);
    });
  }
});

// Revision 2, item 1, and revision 4, items 5 and 8: chunks of 2, the second busy, a run split
// across chunks. The café was kept by an earlier trip's import, so of the Arashiyama run only the
// station is sent, as a point, and the Kibune run is cut by the second chunk's end:
// [A, A burst], [Station, Kibune], then [Upper], never sent.
test("when the preload's second chunk is busy, its stops and the rest of a run it cut are asked of Photon, the third chunk never sent, the first chunk's stops not asked of Photon", async ({ page }) => {
  await preloadFromStart(page, { byPoint: preloadAnswers({ at: shrine, fails: busyFailure }) });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Café first");
  await importStops(page, [cafe]);
  expect(await preloadAsks(page), "a lone stop is not sent to the preload").toEqual([]);
  expect(await photonPoints(page)).toHaveLength(1);
  await closeSummary(page);
  await anotherTrip(page, "Preload partly");

  await importStops(page, [a, burst, kaohsiung, cafe, station, shrine, upper]);

  const asks = await preloadAsks(page);
  expect(askedInOrder(asks, [[a, burst], [station, shrine]]), `chunks of the runs' stops not kept; sent ${pointsOf(asks)}`).toBe(true);
  expect(carriesAny(asks.flatMap((ask) => ask.points), [upper]), "the third chunk never sent to the preload").toBe(false);
  const asked = (await photonPoints(page)).slice(1);
  for (const s of [kaohsiung, station, shrine, upper]) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
  expect(carriesAny(asked, [a, burst]), "the first chunk's stops not asked of Photon").toBe(false);
  expect(carriesAny(asked, [cafe]), "the café answered from what the device kept").toBe(false);
  expect(asked).toHaveLength(4);
  await expect(summary(page)).not.toContainText(failureWords);
  expect(await offeredAt(page, [a, kaohsiung, cafe, shrine], "Preload partly")).toEqual([[preloaded(a).name], [fromPhoton(kaohsiung).name], [fromPhoton(cafe).name], [fromPhoton(shrine).name]]);
});

test("'Look up again' asks Photon and sends nothing to the preload", async ({ page }) => {
  // The preload finds nothing at either stop of the run, so the café's place is left to name with
  // "Look up again", the station's visit with it, having no point of interest to be kept apart by.
  await preloadFromStart(page, { otherwise: [] });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Look again");
  await importStops(page, [cafe, station]);
  expect(await preloadAsks(page)).toHaveLength(1);
  expect(await poiAsks(page)).toEqual([]);
  await closeSummary(page);

  await openTodo(page);
  await lookUpAgain(namePlaces(page)).click();
  await expect.poll(async () => (await photonPoints(page)).length).toBeGreaterThan(0);
  await expect.poll(() => offeredAt(page, [cafe])).toEqual([[fromPhoton(cafe).name]]);
  expect(await preloadAsks(page), "nothing more sent to the preload").toHaveLength(1);
});

test("with 'Look up names automatically' Off, an import sends nothing to the preload", async ({ page }) => {
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Off trip");
  await setLookup(page, "Off");

  await importStops(page, [cafe, station]);

  await expect(summary(page)).toContainText("Place names weren't looked up: turned off in the trip menu.");
  expect(await preloadAsks(page)).toEqual([]);
  expect(await poiAsks(page)).toEqual([]);
});

// The preload is an import's: a trip opening with places owed a lookup asks as before.
test("a trip opening with places owed a lookup asks Photon and sends nothing to the preload", async ({ page }) => {
  await preloadFromStart(page, { otherwise: [] });
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, twelve);

  await expectAsks(page, 3);
  expect(await preloadAsks(page)).toEqual([]);
});

// "Points already kept are not sent": the same photos imported into a second trip.
test("the same photos imported into a second trip send nothing to the preload or to Photon", async ({ page }) => {
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "First");
  await importStops(page, [cafe, station]);
  expect(await preloadAsks(page)).toHaveLength(1);
  expect(await poiAsks(page)).toEqual([]);
  await closeSummary(page);

  await anotherTrip(page, "Second");
  await importStops(page, [cafe, station]);

  expect(await preloadAsks(page)).toHaveLength(1);
  expect(await poiAsks(page)).toEqual([]);
});
