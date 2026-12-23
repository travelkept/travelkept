import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip } from "./card-helpers";
import { backToTrip, choice, chooser, openTodo, formTodoBox, nameInBox, namesHint, placeButton, renameTo, saved, timeMayBeWrong, todoButton, todoHeading, utc, type EditTrip } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, savedTrip, spots } from "./import-helpers";
import { goOffline, mapArea, pin } from "./map-helpers";
import { unnamedPin } from "./pick-helpers";

// Naming imported places from nearby points of interest:
// - spec/features/photo-import.md, "Choosing photos" ("Naming places…" while names are looked
//   up), "Placing photos" (the new-place bullets: the app names no place on its own, so
//   candidates, one within 30 m included, are kept to choose from; none leaves it unnamed; offline nothing is asked; a failure
//   or a service that does not answer stops the asking and is shown; only places the import made
//   are named; an import cut short while names are looked up is kept), "After import" (the
//   summary's lines, every new place left unnamed counting to name; the to-do list's "places with
//   no name", a row per place) and "Dealing with the to-do list", "Name places";
// - spec/features/timeline.md, "Adding to a trip" (the progress) and "Reviewing imported logs"
//   (the "to do" mark on a log at a place to name);
// - spec/features/map.md, "Editing a place" (naming drops the candidates), "What is sent".
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the import's progress shows a heading "Naming places…" while names are looked up, after
//   "Placing photos…";
// - the summary says no "Named …" line while the app names no place on its own, "1 place to name · 1 photo" ("2 places to name · 3 photos", counting every new place
//   left unnamed, with candidates, none, or not asked about), offline "You were offline, so new
//   places were left unnamed", when the service was busy or did not answer the line "The
//   place-lookup service is busy, so the app will look again for the places left to name" ("didn't
//   answer" in place of "is busy"), not an error, and when the lookup failed otherwise "Couldn't
//   look up place names: something went wrong with the map service." with its "View details";
//   with places to name it offers "Open to-do list (N)";
// - the to-do list has a group headed "Name places · N" (N its rows, which are places), one row (a list item) per
//   place with no name. A row with candidates says "Several places nearby" (or, with a single one,
//   "A place nearby" within 30 m and, farther than that, "A place nearby, not close enough to be sure"), with one button per candidate,
//   nearest first, named "<name> · <Kind> · <distance> m" ("Ximen Station · Station · 18 m"), and
//   a button "Type a name". A row without candidates says "No nearby place found", with the
//   button "Type a name", or, while the app owes it a lookup, what looking up says of it
//   (tests/e2e/both-lookup-names.spec.ts). The group has a button "Name places with an
//   assistant" (tests/e2e/both-name-unnamed.spec.ts);
// - a log holding photos at a place to name carries the "To do" mark on its card.
//
// In the development server's e2e mode (src/main.tsx), the composition root uses
// `fakePointsOfInterest(3000)` from src/providers instead of Overpass and puts it on
// `window.pointsOfInterest`, as it does the fake search on `window.placeSearch`. It finds nothing
// until told, and is given up on after 3 seconds rather than Overpass's 8.
// The device is set to English, so names asked for in the device's language would be told apart.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}
interface PoiCall {
  points: { lat: number; lng: number }[];
  options: { names: string };
}
interface FakePointsOfInterest {
  calls: PoiCall[];
  answer(candidates: Candidate[], afterMs?: number): void;
  fail(error: Error | undefined): void;
}
type FakeWindow = Window & { pointsOfInterest?: FakePointsOfInterest };
const missing = "No fake points of interest on window.pointsOfInterest: src/main.tsx puts fakePointsOfInterest() there in e2e mode";

/** Tells the fake what every later ask finds, answered `afterMs` later. */
const answerPoi = (page: Page, candidates: Candidate[], afterMs = 0) =>
  page.evaluate(({ candidates, afterMs, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.answer(candidates, afterMs);
  }, { candidates, afterMs, missing });

/** Makes every later ask fail with an error saying `message`. */
/** Makes every later lookup fail, by default as a busy Overpass does once it has been asked again. */
const failPoi = (page: Page, message: string, name = "BusyError") =>
  page.evaluate(({ message, name, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.fail(Object.assign(new Error(message), { name }));
  }, { message, name, missing });

/** Every ask the fake was given, in order. */
const poiCalls = (page: Page): Promise<PoiCall[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as PoiCall[];
  }, missing);

const ximen: Candidate = { name: "Ximen Station", tag: "railway=station", distanceMeters: 18.4, providerId: "osm:N1001" };
const fongDa: Candidate = { name: "Fong Da Coffee", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };
// A kind the app has no word of its own for: the tag's value, put into words.
// Its name is long on purpose: a button for it must wrap inside its row at a phone's width.
const fitness: Candidate = { name: "Riverside Fitness and Wellness Centre of Taipei", tag: "leisure=fitness_station", distanceMeters: 41, providerId: "osm:N1003" };
const several = [ximen, fongDa, fitness];
const buttonNames = ["Ximen Station · Station · 18 m", "Fong Da Coffee · Café · 22 m", "Riverside Fitness and Wellness Centre of Taipei · Fitness station · 41 m"];

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();
const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });
/** A log card in the timeline, by the time it shows. */
const cardAt = (page: Page, hhmm: string) => page.locator("[data-log-id]").filter({ hasText: hhmm });
/** Every candidate button, and "Type a name", lies within its row's box: none runs past the card. */
async function expectButtonsInside(row: Locator): Promise<void> {
  const rowBox = await row.boundingBox();
  if (!rowBox) throw new Error("the row has no box");
  const buttons = row.getByRole("button");
  expect(await buttons.count()).toBeGreaterThan(1);
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    if (!box) throw new Error("a button has no box");
    expect(box.x).toBeGreaterThanOrEqual(rowBox.x - 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
  }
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
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
const nearPoint = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
}
const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const savedPlaceAt = async (page: Page, spot: { lat: number; lng: number }) => (await savedPlaces(page)).find((p) => nearPoint(p, spot));

// ---- Importing: asking, naming, and what the summary says.

test("one clear point of interest leaves the new place unnamed and offers it, and tapping it names the place", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [{ ...ximen, distanceMeters: 8 }]);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toContainText("1 place to name · 1 photo");
  await expect(summary(page)).not.toContainText("Named");
  await shot(page, "place-names-one-close-summary.png");

  // "What is sent": the place's point, from the photo, and that the place's own names are wanted,
  // whatever the device's language (map.md, "Points of interest need no key"; this file runs in English).
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(1);
  expect(nearPoint(calls[0]?.points[0] ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);
  expect(calls[0]?.options.names).toBe("local");

  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect((await savedPlaceAt(page, spots.A))?.name).toBeUndefined();
  expect((await savedPlaceAt(page, spots.A))?.providerId).toBeUndefined();

  await openTodo(page);
  const row = placeRows(page).first();
  await expect(row).toContainText("A place nearby");
  await expect(row).not.toContainText("not close enough");
  await expect(candidateButtons(row)).toHaveText(["Ximen Station · Station · 8 m"]);
  await shot(page, "place-names-one-close-row.png");
  await candidateButtons(row).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(cardAt(page, "10:00")).toContainText("Ximen Station");
  await expect(cardAt(page, "10:00")).not.toContainText("To do");
  await expect(pin(page, "Ximen Station")).toBeVisible();
  await expect(todoButton(page)).toHaveCount(0);

  // It keeps its provider identifier and the photos' point; its source stays inferred.
  await expect.poll(async () => (await savedPlaceAt(page, spots.A))?.name).toBe("Ximen Station");
  const place = await savedPlaceAt(page, spots.A);
  expect(place).toMatchObject({ providerId: "osm:N1001", source: "inferred" });
  expect(place?.candidates).toBeUndefined();
});

test("several points of interest leave the place to name: coordinates and a to-do mark, then a row with the candidates", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, several);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));

  // The summary names both units, so its count reads beside the button's, which counts photos.
  await expect(summary(page)).toContainText("1 place to name · 2 photos");
  await expect(summary(page)).not.toContainText("Named");
  // Both photos of the log at the place count.
  const open = summary(page).getByRole("button", { name: "Open to-do list (2)", exact: true });
  await expect(open).toBeVisible();
  await shot(page, "place-names-summary.png");
  await closeSummary(page);

  // "the trip page and in the summary alike".
  await expect(todoButton(page)).toHaveText("To do · 2");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect((await savedPlaceAt(page, spots.A))?.candidates).toEqual(several);
  await shot(page, "place-names-marked.png");

  await openTodo(page);
  // The heading counts its rows, the places to name.
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(1);
  const row = placeRows(page).first();
  await expect(row).toContainText("Several places nearby");
  await expect(row).toContainText("10:00");
  // Nearest first, each with its kind and distance; a kind with no word of its own is its tag's value in words.
  await expect(candidateButtons(row)).toHaveText(buttonNames);
  await expect(typeAName(row)).toBeVisible();
  await expectButtonsInside(row);
  await shot(page, "place-names-todo.png");
});

test("choosing a candidate names the place at once, takes the row off the list, and is kept", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, several);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await summary(page).getByRole("button", { name: /^Open to-do list/ }).click();
  await expect(todoHeading(page)).toBeVisible();

  await placeRows(page).first().getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect.poll(async () => (await savedPlaceAt(page, spots.A))?.name).toBe("Fong Da Coffee");
  const place = await savedPlaceAt(page, spots.A);
  expect(place).toMatchObject({ providerId: "osm:N1002", source: "inferred" });
  expect(place?.candidates).toBeUndefined();
  // Named, it keeps the photos' point.
  expect(nearPoint(place ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);

  await backToTrip(page);
  await expect(cardAt(page, "10:00")).toContainText("Fong Da Coffee");
  await expect(cardAt(page, "10:00")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveCount(0);
  await shot(page, "place-names-chosen.png");

  await page.reload();
  await expect(cardAt(page, "10:00")).toContainText("Fong Da Coffee");
  await expect(pin(page, "Fong Da Coffee")).toBeVisible();
});

// "With no candidates, the place stays unnamed and shows its coordinates, and it is on the to-do
// list to be named"; "After import": every new place left without a name counts.
test("with no point of interest near, the new place stays unnamed, is marked to do, and is on the list", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).not.toContainText("Named");
  await expect(summary(page)).toContainText("1 place to name · 1 photo");
  await expect(summary(page).getByRole("button", { name: "Open to-do list (1)", exact: true })).toBeVisible();
  expect(await poiCalls(page)).toHaveLength(1);
  await closeSummary(page);

  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(unnamedPin(page)).toHaveCount(1);
  await expect(todoButton(page)).toHaveText("To do · 1");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page).first()).toContainText("No nearby place found");
});

// "Offline, nothing is asked and the new places stay unnamed; the summary says so."
test("offline, nothing is asked, the new places stay unnamed, and the summary says so", async ({ page, context }) => {
  await createTrip(page);
  await answerPoi(page, [ximen]);
  await goOffline(page, context);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  await expect(summary(page)).toContainText("You were offline, so new places were left unnamed");
  await expect(summary(page)).not.toContainText("Named");
  await shot(page, "place-names-offline.png");
  expect(await poiCalls(page)).toEqual([]);
  await closeSummary(page);
  await expect(unnamedPin(page)).toHaveCount(2);
  for (const p of await savedPlaces(page)) expect(p.name).toBeUndefined();
});

// "The new places are asked about together, in as few asks as can carry them ... An ask that
// fails, is busy or does not answer leaves its places ... unnamed, and the summary says so";
// "After import": "when the service was busy or did not answer, a line, not an error".
test("a busy lookup asks once about every new place, leaves them unnamed and on the list, and says so in a line, not an error", async ({ page }) => {
  await createTrip(page);
  await failPoi(page, "Overpass is busy");
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  await expect(summary(page)).toContainText("The place-lookup service is busy, so the app will look again for the places left to name");
  await expect(summary(page)).toContainText("2 places to name · 2 photos");
  await expect(summary(page)).not.toContainText("Couldn't look up");
  await expect(summary(page).getByRole("button", { name: "View details" })).toHaveCount(0);
  await shot(page, "place-names-busy.png");
  // One ask carrying both new places, in time order.
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(2);
  expect(nearPoint(calls[0]?.points[0] ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);
  expect(nearPoint(calls[0]?.points[1] ?? { lat: 0, lng: 0 }, spots.B)).toBe(true);

  await closeSummary(page);
  await expect(cardAt(page, "16:00")).toContainText("25.067, 121.500");
  await expect(cardAt(page, "16:00")).toContainText("To do");
  const place = await savedPlaceAt(page, spots.B);
  expect(place?.name).toBeUndefined();
  expect(place?.candidates ?? []).toEqual([]);
  await page.getByRole("button", { name: /^To do · \d+$/ }).click();
  const row = page.locator(".todo-row").filter({ hasText: "16:00" });
  await expect(row.getByRole("button", { name: "Look up again" })).toHaveCount(0);
  await expect(row).toContainText("Waiting");
});

// map.md, "Map provider": a service that does not answer is given up on; "After import": a line, not an error.
test("a service that does not answer is given up on, the place left unnamed, and the summary says it didn't answer", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [ximen], 60_000);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toContainText("The place-lookup service didn't answer, so the app will look again for the places left to name");
  await expect(summary(page)).not.toContainText("Couldn't look up");
  await expect(summary(page).getByRole("button", { name: "View details" })).toHaveCount(0);
  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  expect((await savedPlaceAt(page, spots.A))?.name).toBeUndefined();
});

// "Choosing photos": "then "Naming places…" while names are looked up"; "an import cut short while
// names are looked up is kept, its places unnamed".
test("says it is naming places while names are looked up, and an import cut short then is kept, unnamed", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [ximen], 2500);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));

  await expect(page.getByRole("heading", { name: "Naming places…", exact: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "place-names-progress.png");
  await page.reload();

  await expect(cardAt(page, "10:00")).toBeVisible();
  await expect(cardAt(page, "10:00").locator(".photo-count")).toHaveText("2 photos");
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  const trip = await savedTrip(page);
  expect(trip.tripJson.photos).toHaveLength(2);
  expect(trip.tripJson.places.map((p) => p.name)).toEqual([undefined]);
});

// "Only places the import made are named. A place the import reuses is never renamed, so a name
// the user gave is never overwritten."
test("a later import at a place the user named asks nothing and keeps the name", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await closeSummary(page);
  expect(await poiCalls(page)).toHaveLength(1);
  await unnamedPin(page).click();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await renameTo(page, "Our hotel");
  await expect(cardAt(page, "10:00")).toContainText("Our hotel");

  await answerPoi(page, [{ ...ximen, distanceMeters: 5 }]);
  await importFiles(page, fixturePaths(["visit-a-second.jpg"]));

  await expect(summary(page)).not.toContainText("Named");
  expect(await poiCalls(page)).toHaveLength(1);
  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("Our hotel");
  await expect(cardAt(page, "10:00").locator(".photo-count")).toHaveText("2 photos");
  expect((await savedPlaceAt(page, spots.A))?.name).toBe("Our hotel");
});

// ---- A trip with places to name, written straight into the browser's storage.

const temple = { lat: 25.0333, lng: 121.5 };
const at = (hhmm: string) => ({ instant: utc(hhmm), zone: "+08:00", zoneSource: "metadata" });
let hashes = 0;
const photo = (id: string, logId: string, hhmm: string, fields: Record<string, unknown> = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "0").padEnd(64, "b"), time: at(hhmm), timeSource: "metadata", coords: { kind: "present", ...temple }, ...fields };
};

/**
 * A day in Taipei on Thursday 1 October 2026:
 * - morning, at the unnamed place by the temple, 10:00 – 10:10: two photos;
 * - lunch, Garden, 12:00: one photo;
 * - evening, back at the unnamed place, 19:00: one photo;
 * - note, at the unnamed place, 20:00: written by hand, "Tea", no photos;
 * - walk, at another unnamed place with candidates, 21:00: written by hand, no photos.
 * The place by the temple offers Ximen Station, Fong Da Coffee and Riverside Fitness and Wellness Centre of Taipei. Its three
 * photos are the trip's whole to-do count.
 */
interface NamesTrip extends Omit<EditTrip, "places" | "photos"> {
  places: SavedPlace[];
  photos: ReturnType<typeof photo>[];
}
const namesTrip: NamesTrip = {
  schemaVersion: 1,
  trip: { id: "taipei-names", name: "Taipei names", homeZone: "Asia/Taipei" },
  places: [
    { id: "spot", ...temple, source: "inferred", candidates: several },
    { id: "garden", lat: 25.0667, lng: 121.5, name: "Garden", source: "search" },
    { id: "quiet", lat: 25.1, lng: 121.6, source: "inferred", candidates: [fongDa, fitness] },
  ],
  logs: [
    { id: "morning", time: at("10:00"), createdAt: utc("09:00"), placeId: "spot" },
    { id: "lunch", time: at("12:00"), createdAt: utc("09:00"), placeId: "garden" },
    { id: "evening", time: at("19:00"), createdAt: utc("09:00"), placeId: "spot" },
    { id: "note", time: at("20:00"), createdAt: utc("09:00"), placeId: "spot", description: "Tea" },
    { id: "walk", time: at("21:00"), createdAt: utc("09:00"), placeId: "quiet", description: "Walk" },
  ],
  photos: [
    photo("m1", "morning", "10:00"),
    photo("m2", "morning", "10:10"),
    photo("l1", "lunch", "12:00", { coords: { kind: "present", lat: 25.0667, lng: 121.5 } }),
    photo("e1", "evening", "19:00"),
  ],
};

/** `namesTrip` with some logs and photos changed. */
function withChanges(logs: Record<string, Record<string, unknown>>, photos: Record<string, Record<string, unknown>> = {}, extraPhotos: ReturnType<typeof photo>[] = []): NamesTrip {
  return {
    ...namesTrip,
    logs: namesTrip.logs.map((l) => ({ ...l, ...logs[l.id] })),
    photos: [...namesTrip.photos.map((p) => ({ ...p, ...photos[p.id] })), ...extraPhotos],
  };
}

async function openNamesTrip(page: Page, trip: NamesTrip = namesTrip): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}
const card = logById;
const savedSpot = async (page: Page) => (await saved(page)).places.find((p) => p.id === "spot") as SavedPlace | undefined;

// "Marks in the timeline"; timeline.md, "Reviewing imported logs": a log at a place to name
// carries the "to do" mark; "A log written by hand at such a place is never marked", "and a place
// to name with no photos at it is not on the list".
test("logs holding photos at a place to name are marked to do; notes written by hand there are not", async ({ page }) => {
  await openNamesTrip(page);
  await expect(card(page, "morning")).toContainText("To do");
  await expect(card(page, "evening")).toContainText("To do");
  await expect(card(page, "note")).not.toContainText("To do");
  await expect(card(page, "walk")).not.toContainText("To do");
  await expect(card(page, "lunch")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 3");
});

// "each row is a place, asked about once however many visits it has, with the photos of all its
// logs and its first visit's day and time".
test("a place visited twice is one row, with the photos of both visits and the first visit's time", async ({ page }) => {
  await openNamesTrip(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(1);
  const row = placeRows(page).first();
  // The first visit's time, and the visits it covers ("Name places", the visits lines).
  await expect(row.locator(".todo-time")).toContainText("10:00");
  await expect(row.locator(".todo-time")).not.toContainText("19:00");
  await expect(row).toContainText("2 visits · 3 photos");
  await expect(row).toContainText("10:00, 19:00");
  await expect(row.locator("img")).toHaveCount(3);
  await expect(candidateButtons(row)).toHaveText(buttonNames);
  await shot(page, "place-names-two-visits.png");
});

// ""Type a name" opens ... the edit form of the row's first visit, where the "To do" box's own
// "Type a name" ... names it."
test("'Type a name' opens the first visit's edit form, where the box's 'Type a name' takes the place off the list", async ({ page }) => {
  await openNamesTrip(page);
  await openTodo(page);
  await typeAName(placeRows(page).first()).click();

  await expect(todoHeading(page)).toHaveCount(0);
  const form = onPhoneSurface(page, "morning");
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(form.getByLabel("Time", { exact: true })).toHaveValue("10:00");
  await expect(formTodoBox(form)).toContainText(namesHint(3));
  await nameInBox(form, "Grandma's house");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);

  await expect.poll(async () => (await savedSpot(page))?.name).toBe("Grandma's house");
  const place = await savedSpot(page);
  expect(place?.candidates).toBeUndefined();
  expect(place?.source).toBe("inferred");
  await closeSheet(page);
  await expect(card(page, "evening")).toContainText("Grandma's house");
  await expect(card(page, "evening")).not.toContainText("To do");
  await expect(card(page, "morning")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveCount(0);
});

// "moving logs to or from it changes only which photos the row shows".
test("moving a log off a place to name changes the row's photos, and the row goes once no photos are left there", async ({ page }) => {
  await openNamesTrip(page);
  await moveLogTo(page, "evening", "Garden");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page).first().locator("img")).toHaveCount(2);
  await backToTrip(page);
  await expect(card(page, "evening")).not.toContainText("To do");

  await moveLogTo(page, "morning", "Garden");
  // Only the note written by hand is left at the place: it is not on the list.
  await expect(todoButton(page)).toHaveCount(0);
  // The place keeps its candidates: it is still unnamed.
  expect((await savedSpot(page))?.candidates).toEqual(several);
});

// "A log on the list for two reasons still shows in both groups, and dealing with one leaves the other."
test("a log with a file time at a place to name is in both groups, and dealing with one leaves the other", async ({ page }) => {
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file"] } }, { e1: { timeSource: "file" } }));
  await openTodo(page);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);
  await expect(placeRows(page)).toHaveCount(1);

  await timeMayBeWrong(page).getByRole("button", { name: "Time is right", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Time may be wrong/ })).toHaveCount(0);
  await expect(placeRows(page)).toHaveCount(1);
  await backToTrip(page);
  await expect(card(page, "evening")).toContainText("To do");
});

test("choosing a candidate for a place whose log also has a file time leaves the time to check", async ({ page }) => {
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file"] } }, { e1: { timeSource: "file" } }));
  await openTodo(page);
  await placeRows(page).first().getByRole("button", { name: "Ximen Station · Station · 18 m", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);
  await backToTrip(page);
  await expect(card(page, "evening")).toContainText("To do");
  await expect(card(page, "morning")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 1");
});

// "each of their photos counts once in the to-do count, on the trip page and in the summary
// alike, whatever other reasons the log is on the list for".
test("each photo of a log at a place to name counts once, however many other reasons the log is listed for", async ({ page }) => {
  const e2 = photo("e2", "evening", "19:05", { coords: { kind: "absent" }, estimated: "neighbours" });
  // A file time, a reason a newer app wrote, and an estimated photo, all at the place to name.
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file", "check-the-zone"] } }, { e1: { timeSource: "file" } }, [e2]));
  // m1, m2, e1 and e2: four photos, each once.
  await expect(todoButton(page)).toHaveText("To do · 4");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
});

// "None of it is offered in the read-only view or the demo ... and all of it waits while the
// trip has work running": while photos import, the list is not reachable at all.
test("the to-do list is not reachable, and so offers no candidates, while an import runs on the trip", async ({ page }) => {
  await installReadGate(page);
  await openNamesTrip(page);
  // Offered before the import starts.
  await openTodo(page);
  await expect(page.getByRole("button", { name: "Ximen Station · Station · 18 m", exact: true })).toBeVisible();
  await backToTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["large.jpg"]));

  await expect(page.getByRole("heading", { name: "Importing photos" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
  for (const name of [...buttonNames, "Type a name"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});

// "all of it waits while the trip has work running": with the list open, a save in flight
// disables the candidates and "Type a name" until it is done.
test("with the list open, the candidates and 'Type a name' wait while a save is in flight", async ({ page }) => {
  await installSaveControl(page);
  await openNamesTrip(page);
  await openTodo(page);
  const row = placeRows(page).first();
  await expect(candidateButtons(row).first()).toBeEnabled();

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await row.getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(candidateButtons(row)).toHaveCount(3);
  for (const button of await candidateButtons(row).all()) await expect(button).toBeDisabled();
  await expect(typeAName(row)).toBeDisabled();

  // The buttons wait as soon as the save starts, which can be before it reaches trip.json and is held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => { (window as unknown as { releaseSaving: () => void }).releaseSaving(); });
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect.poll(async () => (await savedSpot(page))?.name).toBe("Fong Da Coffee");
});

// "A failed save leaves the row in place and shows the error".
test("a failed save of a chosen candidate leaves the row in place and shows the error", async ({ page }) => {
  await installSaveControl(page);
  await openNamesTrip(page);
  await openTodo(page);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));

  await placeRows(page).first().getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(page.getByRole("alert")).toContainText("Couldn't save the name");
  await expect(placeRows(page)).toHaveCount(1);
  await expect(candidateButtons(placeRows(page).first())).toHaveText(buttonNames);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  const place = await savedSpot(page);
  expect(place?.name).toBeUndefined();
  expect(place?.candidates).toHaveLength(3);
});

// "Name places": a row whose only candidate is farther than 30 m is not several places.
test("a row whose only candidate is farther than 30 m says so, and still offers it", async ({ page }) => {
  const far = { ...ximen, distanceMeters: 55 };
  await openNamesTrip(page, { ...namesTrip, places: namesTrip.places.map((p) => (p.id === "spot" ? { ...p, candidates: [far] } : p)) });
  await openTodo(page);
  const row = placeRows(page).first();
  await expect(row).toContainText("A place nearby, not close enough to be sure");
  await expect(row).not.toContainText("Several places nearby");
  await expect(candidateButtons(row)).toHaveText(["Ximen Station · Station · 55 m"]);
});

// ---- Steps.

/** Where a log's edit form is: on a phone the open sheet, on a desktop the log's card. */
function onPhoneSurface(page: Page, logId: string): Locator {
  return test.info().project.name === "phone" ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : card(page, logId);
}

/** Closes the phone's sheet, if one is open. */
async function closeSheet(page: Page): Promise<void> {
  if (test.info().project.name !== "phone") return;
  const close = page.getByRole("button", { name: "Close", exact: true });
  if ((await close.count()) > 0) await close.first().click();
}

/** Opens a log's edit form, moves it to a place the trip has, and saves. */
async function moveLogTo(page: Page, logId: string, place: string): Promise<void> {
  if (test.info().project.name === "phone") await card(page, logId).click();
  const where = test.info().project.name === "phone" ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Edit", exact: true }) }) : card(page, logId);
  await where.getByRole("button", { name: "Edit", exact: true }).click();
  const form = onPhoneSurface(page, logId);
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, place).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await closeSheet(page);
  await expect(card(page, logId)).toContainText(place);
}
