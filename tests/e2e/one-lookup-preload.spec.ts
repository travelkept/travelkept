import { expect, test, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton, todoHeading } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, savedTrip, spots } from "./import-helpers";
import { openTrip, twelve } from "./lookup-names-shared";
import { setLookup } from "./name-lookup-setting-shared";
import { brokenFailure, busyFailure, expectAsks, lookUpAgain, namePlaces, poiAsks, poiFromStart, preloadAsks, preloadFromStart, type Candidate, type Failure, type Point, type PointAnswer } from "./poi-helpers";
import { backToTrips, listHeading, tripHeading } from "./trip-list-shared";

// The preload at import, what a user sees of it (the plan's "PR B addition: preload at import",
// revisions 1 and 2, the user's decision via the PM, January 2027; spec/features/map.md, "Lookups
// kept on the device", "What is sent", "A busy service", "Asking for many places at once";
// spec/features/photo-import.md, "Placing photos", "Turned off by the user", "Look up again"):
//
// - an import first asks Overpass, in one query or a few, about every stop it is to name; the
//   stops it answers are named from the device, without asking Photon;
// - when the preload fails or is busy, the import asks Photon as before and shows no error;
// - the first chunk that fails stops the preload: its stops, and those of later chunks, are asked
//   of Photon, and later chunks are never sent to the preload;
// - "Look up again", lookups when a trip opens and an import while "Look up names automatically" is
//   Off send nothing to the preload.
//
// The fakes (poi-helpers.ts): `window.pointsOfInterest` stands in for Photon and its Overpass
// fallback, `window.poiPreload` for the preload's Overpass. In e2e mode src/main.tsx sends the
// preload 2 places to a chunk, so a few photos show the chunks. Each stop gets different names from
// each fake, so what a place was offered tells which answered. Nothing here is on screen in a new
// way, so this runs once, at phone size. The rules are in src/providers/kept-lookups.test.ts and
// tests/run-import.test.ts.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

// Five photos at five spots far apart, each its own place, in time order: Taipei's spots A (1 Oct
// 10:00) and B (1 Oct 16:10), Kaohsiung (2 Oct), Arashiyama's café (5 Oct) and Kibune's shrine (6 Oct).
const arashiyama: Point = { lat: 35 + 51 / 3600, lng: 135 + 40 / 60 + 39 / 3600 };
const kibune: Point = { lat: 35 + 7 / 60 + 18 / 3600, lng: 135 + 45 / 60 + 47 / 3600 };
const stops = [
  { label: "A", file: "gps-and-zone.jpg", at: spots.A },
  { label: "B", file: "rotated.jpg", at: spots.B },
  { label: "Kaohsiung", file: "kaohsiung-day-2.jpg", at: spots.K },
  { label: "Arashiyama", file: "arashiyama-cafe-1020.jpg", at: arashiyama },
  { label: "Kibune", file: "kibune-shrine-1100.jpg", at: kibune },
];
const [a, b, kaohsiung, arashiyamaStop, kibuneStop] = stops as [typeof stops[number], typeof stops[number], typeof stops[number], typeof stops[number], typeof stops[number]];
type Stop = typeof a;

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

/** The names offered, as saved, for the place at each stop. */
async function offeredAt(page: Page, at: Stop[]): Promise<(string[] | undefined)[]> {
  const places = (await savedTrip(page)).tripJson.places as { lat: number; lng: number; candidates?: Candidate[] }[];
  return at.map((s) => places.find((p) => close(p, s.at))?.candidates?.map((c) => c.name));
}

const photonPoints = async (page: Page) => (await poiAsks(page)).flatMap((ask) => ask.points);
const carriesAny = (points: Point[], at: Stop[]) => points.some((p) => at.some((s) => close(p, s.at)));

test("with the preload answering, an import names its places asking Photon nothing, the preload asked once for every 2 stops", async ({ page }) => {
  const four = [a, b, kaohsiung, arashiyamaStop];
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Preloaded");

  await importStops(page, four);

  const asks = await preloadAsks(page);
  expect(asks.map((ask) => ask.points.length)).toEqual([2, 2]);
  asks.flatMap((ask) => ask.points).forEach((p, i) => { expect(close(p, four[i]?.at ?? { lat: 0, lng: 0 }), `stop ${String(i)} preloaded in time order`).toBe(true); });
  expect(asks[0]?.serverSeconds, "the first chunk asks Overpass to finish within 7 s").toBe(7);
  expect(await poiAsks(page), "Photon asked nothing").toEqual([]);
  await expect(summary(page)).toContainText("4 places to name · 4 photos");
  await expect(summary(page)).not.toContainText(failureWords);
  expect(await offeredAt(page, four)).toEqual(four.map((s) => [preloaded(s).name]));
});

test.describe("a preload that did not answer", () => {
  for (const [what, fails] of [["busy", busyFailure], ["failed", brokenFailure]] as const) {
    test(`with the preload ${what}, the import asks Photon as before and shows no error`, async ({ page }) => {
      const three = [a, b, kaohsiung];
      await preloadFromStart(page, { fail: fails });
      await poiFromStart(page, { byPoint: photonAnswers });
      await createTrip(page, "Preload down");

      await importStops(page, three);

      expect(await preloadAsks(page), "the first chunk's failure ends the preload").toHaveLength(1);
      const asked = await photonPoints(page);
      expect(asked).toHaveLength(3);
      for (const s of three) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
      await expect(summary(page)).toContainText("3 places to name · 3 photos");
      await expect(summary(page)).not.toContainText(failureWords);
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(await offeredAt(page, three)).toEqual(three.map((s) => [fromPhoton(s).name]));
    });
  }
});

// Revision 2, item 1: chunks of 2, 2 and 1; the second busy.
test("when the preload's second chunk is busy, its stops and the third chunk's are asked of Photon, the third never sent to the preload, the first chunk's not asked of Photon", async ({ page }) => {
  await preloadFromStart(page, { byPoint: preloadAnswers({ at: kaohsiung, fails: busyFailure }) });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Preload partly");

  await importStops(page, stops);

  const asks = await preloadAsks(page);
  expect(asks.map((ask) => ask.points.length)).toEqual([2, 2]);
  expect(carriesAny(asks.flatMap((ask) => ask.points), [kibuneStop]), "the third chunk never sent to the preload").toBe(false);
  const asked = await photonPoints(page);
  expect(asked).toHaveLength(3);
  for (const s of [kaohsiung, arashiyamaStop, kibuneStop]) expect(carriesAny(asked, [s]), `${s.label} asked of Photon`).toBe(true);
  expect(carriesAny(asked, [a, b]), "the first chunk's stops not asked of Photon").toBe(false);
  await expect(summary(page)).not.toContainText(failureWords);
  expect(await offeredAt(page, stops)).toEqual([
    [preloaded(a).name], [preloaded(b).name], [fromPhoton(kaohsiung).name], [fromPhoton(arashiyamaStop).name], [fromPhoton(kibuneStop).name],
  ]);
});

test("'Look up again' asks Photon and sends nothing to the preload", async ({ page }) => {
  // The preload finds nothing at either stop, so both are left to name with "Look up again".
  await preloadFromStart(page, { otherwise: [] });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Look again");
  await importStops(page, [a, b]);
  expect(await preloadAsks(page)).toHaveLength(1);
  expect(await poiAsks(page)).toEqual([]);
  await closeSummary(page);

  await openTodo(page);
  await lookUpAgain(namePlaces(page)).click();
  await expect.poll(async () => (await photonPoints(page)).length).toBe(2);
  await expect.poll(() => offeredAt(page, [a, b])).toEqual([[fromPhoton(a).name], [fromPhoton(b).name]]);
  expect(await preloadAsks(page), "nothing more sent to the preload").toHaveLength(1);
});

test("with 'Look up names automatically' Off, an import sends nothing to the preload", async ({ page }) => {
  await preloadFromStart(page, { byPoint: preloadAnswers() });
  await poiFromStart(page, { byPoint: photonAnswers });
  await createTrip(page, "Off trip");
  await setLookup(page, "Off");

  await importStops(page, [a, b]);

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
  await importStops(page, [a, b]);
  expect(await preloadAsks(page)).toHaveLength(1);
  await closeSummary(page);

  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Second");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, "Second")).toBeVisible();
  await importStops(page, [a, b]);

  expect(await preloadAsks(page)).toHaveLength(1);
  expect(await poiAsks(page)).toEqual([]);
});
