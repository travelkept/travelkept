import { expect, test, type Locator, type Page } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import {
  backToTrip, editButton, formTodoBox, nameInBox, namesHint, editTrip, noPlace, onPhone, openEditTrip, openTodo, pickBar, pickPoint, renameTo, saved, todoButton, todoHeading,
} from "./edit-helpers";
import { createTrip, expectAddingWaits, fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { bareMapPoint, centre, goOffline, mapArea } from "./map-helpers";
import { dragBy, tapAt } from "./pick-helpers";

// Every place with no name on the to-do list, and naming places with an assistant:
// - spec/features/photo-import.md, "Placing photos" (with no candidates the place is on the list;
//   places left unnamed offline or by a failure too), "After import" (the summary counts every new
//   place left unnamed; "places with no name" on the list; the mark of a log at a place to name is
//   worked out from the place), "Dealing with the to-do list" ("No place": a picked point is a new
//   place with no name, owed a lookup; "Name places": rows with and without candidates, "Type a
//   name", the group's "Name places with an assistant") and "Naming places with an assistant";
//   looking up names itself, its status line and its schedule, are in both-lookup-names.spec.ts;
// - spec/features/map.md, "Finding points with an assistant" (the sheet this shares), "What is
//   sent", "Editing a place" (an empty name leaves the place on the list);
// - spec/features/timeline.md, "Reviewing imported logs" (the "to do" mark).
// The rules with many cases (the rows, the list's text, reading an answer, applying names) are in
// src/domain/place-names.test.ts; the import's counts in tests/run-import.test.ts.
//
// What the screens are expected to offer, by role and name, so the implementation follows them
// (beside what tests/e2e/both-place-names.spec.ts and both-places-to-find.spec.ts list):
// - a "Name places · N" row without candidates says "No nearby place found" and has the button
//   "Type a name", and no "Look up again"; a row owed a lookup says what looking up says of it
//   ("Waiting for network" offline), as both-lookup-names.spec.ts lists;
// - the group has a button "Name places with an assistant", which opens a dialog of that name: a
//   list of the places (list items, each with its coordinates and first visit's date and time),
//   the box "Everything that leaves the app" and the privacy line, the buttons "Copy list and
//   instructions", "I already have an answer or a file" and "Close"; then the answer box (a text
//   box whose name holds "answer" or "reply"), "Choose a file…" and "Check N names"; the check
//   shows "1 of N", the place's coordinates, "Day N · HH:MM", "Name: <name>", the kind when given,
//   "Source: <source>", "Assistant sure" or "Assistant unsure", "Accept" and "Skip", and the map's
//   preview marker (an image named "Place being added"); the last step says "Done. N places
//   named. M still to name." ("1 place named"), with "Close".
//
// The fake points of interest are those of both-place-names.spec.ts, on window.pointsOfInterest
// in the development server's e2e mode, given up on after 3 seconds.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- The fake points of interest

interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}
interface PoiCall {
  points: { lat: number; lng: number }[];
  options: { language: string };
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

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

// ---- The trip: two days in Shanghai, December 2026

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const dec3 = "2026-12-03";
const dec4 = "2026-12-04";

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
const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };
const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred" };

let hashes = 0;
const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "5").padEnd(64, "c"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};
const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: lane, unnamed, no candidates, 14:20 with two photos; corner, unnamed, with
 *   two candidates, 16:05, one photo; The Bund, 18:30, one photo;
 * - Day 2, Fri 4 Dec: alley, a point picked by hand and never named, 11:10, one photo; back at the
 *   lane at 15:00, one photo; "Tea" at a quiet unnamed place at 17:00, written by hand, no photos.
 * Three places to name (lane, corner, alley); the to-do count is their five photos.
 */
const shanghai = {
  schemaVersion: 1,
  trip: { id: "shanghai-walk", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
  places: [lane, corner, bund, alley, quiet],
  logs: [
    { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
    { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
    { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
    { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
    { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
    { id: "tea", time: at(dec4, "17:00"), createdAt: stamp, placeId: "quiet", description: "Tea" },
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

const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];
const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);
const nearPoint = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

// ---- What the screens offer

const card = logById;
const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");
/** A row of "Name places", by its first visit's time. */
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const laneRow = (page: Page) => rowAt(page, "14:20");
const cornerRow = (page: Page) => rowAt(page, "16:05");
const alleyRow = (page: Page) => rowAt(page, "11:10");
const lookUpAgain = (where: Locator) => where.getByRole("button", { name: "Look up again", exact: true });
const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const leftLine = (page: Page) => page.locator(".todo-title p");
/** A place's pin, by the start of its name ("31.208, 121.464, 2 visits"). */
const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });

const noneFound = "No nearby place found";

const assistantButton = (page: Page) => page.getByRole("button", { name: "Name places with an assistant", exact: true });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Name places with an assistant", exact: true });
const sheetButton = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });
const leavesTitle = "Everything that leaves the app";
const privacyLine =
  "Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this: where each place is, to about 10 metres, and when you were there. Nothing else from the trip: no photos, no names you wrote, not the trip's name.";
const copied = "Copied. Paste it into your assistant, then come back with its answer.";
const noList = "No list of names found in this answer.";
const leavingBox = (page: Page): Locator => {
  const s = sheet(page);
  return s.getByRole("textbox", { name: leavesTitle }).or(s.getByRole("region", { name: leavesTitle })).or(s.getByRole("group", { name: leavesTitle }));
};
const boxText = (page: Page) => leavingBox(page).evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : (el as HTMLElement).innerText));
const answerBox = (page: Page) => sheet(page).getByRole("textbox", { name: /answer|reply/i });
const checkButton = (page: Page, n: number) => sheetButton(page, `Check ${String(n)} names`);
const chooseFile = (page: Page) => sheet(page).getByRole("button", { name: /^Choose a file(…|\.\.\.)$/ });

async function openSheet(page: Page): Promise<void> {
  await openTodo(page);
  await assistantButton(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Back on the trip page, wherever closing the sheet led. */
async function toTrip(page: Page): Promise<void> {
  await expect(sheet(page)).toHaveCount(0);
  if (await todoHeading(page).isVisible()) await backToTrip(page);
}

/** Whether a control is not offered: absent, hidden or disabled. */
async function expectNotOffered(control: Locator, what: string): Promise<void> {
  await expect
    .poll(async () => {
      for (const el of await control.all()) if ((await el.isVisible()) && (await el.isEnabled())) return false;
      return true;
    }, { message: `${what} is not offered` })
    .toBe(true);
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Where a log's edit form is: on a phone the open sheet, on a desktop the log's card. */
function formOf(page: Page, logId: string): Locator {
  return onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : card(page, logId);
}

/** Closes the phone's sheet, if one is open. */
async function closePhoneSheet(page: Page): Promise<void> {
  if (!onPhone()) return;
  const close = page.getByRole("button", { name: "Close", exact: true });
  if ((await close.count()) > 0) await close.first().click();
}

/**
 * Holds writing trip.json while `holdSaving` is set, until `releaseSaving()`, and then fails it while
 * `failSaving` is set, as a slow and then full disk would.
 */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      return create.call(this, options);
    };
  });
}

/** Makes the browser fail to read a chosen file named `name`, as a file on a removed card would. */
async function installUnreadableFile(page: Page, name: string): Promise<void> {
  await page.addInitScript((unreadableName) => {
    const unreadable = (b: unknown) => b instanceof File && b.name === unreadableName;
    const failure = () => new DOMException("The file could not be read (test)", "NotReadableError");
    const blob = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of ["text", "arrayBuffer", "bytes"]) {
      const original = blob[method];
      if (typeof original !== "function") continue;
      blob[method] = function (this: Blob, ...args: unknown[]) {
        return unreadable(this) ? Promise.reject(failure()) : original.apply(this, args);
      };
    }
    const reader = FileReader.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const method of ["readAsText", "readAsArrayBuffer", "readAsDataURL", "readAsBinaryString"]) {
      const original = reader[method];
      if (typeof original !== "function") continue;
      reader[method] = function (this: FileReader, ...args: unknown[]) {
        if (!unreadable(args[0])) {
          original.apply(this, args);
          return;
        }
        setTimeout(() => this.dispatchEvent(new ProgressEvent("error")));
      };
    }
  }, name);
}

// ---- Every unnamed place on the list

// "Name places": "One row per place that has no name, however it came to have none ... The row's
// words say which"; "a place with no name and no photos at it is not on the list"; the heading
// counts rows, the to-do count photos; "Marks in the timeline".
test("every unnamed place with photos is a row, with candidates or without, its logs marked and its photos counted once", async ({ page }) => {
  await openShanghai(page);
  for (const id of ["lane-1", "corner-1", "alley-1", "lane-2"]) await expect(card(page, id)).toContainText("To do");
  await expect(card(page, "bund-1")).not.toContainText("To do");
  await expect(card(page, "tea")).not.toContainText("To do");
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  await expect(todoButton(page)).toHaveText("To do · 5");

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 3", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(3);
  // In the order of their first visits; the lane once, with the photos of both its visits.
  await expect(placeRows(page).nth(0)).toContainText("14:20");
  await expect(placeRows(page).nth(1)).toContainText("16:05");
  await expect(placeRows(page).nth(2)).toContainText("11:10");
  await expect(laneRow(page).locator("img")).toHaveCount(3);
  // Each shown by its coordinates, as on its card, so rows found nothing near can be told apart.
  await expect(laneRow(page)).toContainText("31.208, 121.464");
  await expect(cornerRow(page)).toContainText("31.216, 121.456");
  await expect(alleyRow(page)).toContainText("31.224, 121.446");

  // Without candidates: no nearby place found, or type a name; the app looks up names itself, so
  // no row has "Look up again" ("Looking up names").
  await expect(laneRow(page)).toContainText(noneFound);
  await expect(lookUpAgain(laneRow(page))).toHaveCount(0);
  await expect(typeAName(laneRow(page))).toBeVisible();
  await expect(alleyRow(page)).toContainText(noneFound);
  await expect(lookUpAgain(alleyRow(page))).toHaveCount(0);
  // With candidates: as before, and nothing to look up again.
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(cornerRow(page)).not.toContainText(noneFound);
  await expect(candidateButtons(cornerRow(page))).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect(typeAName(cornerRow(page))).toBeVisible();
  await expect(lookUpAgain(cornerRow(page))).toHaveCount(0);

  await expect(assistantButton(page)).toBeEnabled();
  // The list's count agrees with the trip page's.
  await expect(leftLine(page)).toHaveText("5 photos left · Shanghai walk");
  await shot(page, "name-unnamed-todo.png");
});

// map.md, "Editing a place": "An empty name leaves the place unnamed, shown by its coordinates, and
// on the to-do list to be named when photos are at it"; the mark is worked out from the place.
test("a place whose name is cleared by a rename comes onto the list, its log marked to do", async ({ page }) => {
  await openShanghai(page);
  await pinStarting(page, "The Bund").click();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await renameTo(page, "");

  await expect(card(page, "bund-1")).toContainText("31.240, 121.490");
  await expect(card(page, "bund-1")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 6");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await expect(rowAt(page, "18:30")).toContainText(noneFound);
  // A name the user cleared is owed no lookup ("Looking up names"): the row is for "Type a name".
  await expect(rowAt(page, "18:30")).not.toContainText(/Waiting|Looking up/);
  await expect(typeAName(rowAt(page, "18:30"))).toBeVisible();
  await expect(lookUpAgain(rowAt(page, "18:30"))).toHaveCount(0);
  await expect(leftLine(page)).toHaveText("6 photos left · Shanghai walk");
  await expect.poll(async () => (await savedPlace(page, "bund"))?.name).toBeUndefined();
  expect((await savedPlace(page, "bund"))?.lookUp).toBeUndefined();
});

// ""Type a name" opens ... the edit form of the row's first visit, where the "To do" box's own
// "Type a name" ... names it."
test("'Type a name' on a row without candidates opens the first visit's edit form, where the box's 'Type a name' takes it off the list", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();

  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-1");
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(form.getByLabel("Time", { exact: true })).toHaveValue("14:20");
  await expect(formTodoBox(form)).toContainText(namesHint(2));
  await nameInBox(form, "Tianzifang");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
  await closePhoneSheet(page);
  await expect(card(page, "lane-2")).toContainText("Tianzifang");
  await expect(card(page, "lane-2")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 2");
});

// "No place": "A picked point is a new place with no name, so its row moves to "Name places" ("No
// nearby place found"), and the to-do count stays the same until it is named." "Looking up names":
// "a point picked on the map and saved without a name" is owed a lookup, saved with the place.
test("giving a row with no place a point picked on the map moves it to 'Name places', the count unchanged, owed a lookup", async ({ page }) => {
  await openEditTrip(page);
  // Busy, so whenever the app asks the point stays owed a lookup.
  await failPoi(page, "Overpass is busy");
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await tapAt(page, await bareMapPoint(page));
  await expect(pickBar(page)).toHaveCount(0);

  await expect(todoHeading(page)).toBeVisible();
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(rowAt(page, "15:20")).toBeVisible();
  await expect(lookUpAgain(rowAt(page, "15:20"))).toHaveCount(0);
  await expect(leftLine(page)).toHaveText(`5 photos left · ${editTrip.trip.name}`);
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 5");
  await expect(card(page, "late")).toContainText("To do");

  const placeOf = async () => {
    const trip = await saved(page);
    const placeId = trip.logs.find((l) => l.id === "late")?.placeId;
    return (trip.places as SavedPlace[]).find((p) => p.id === placeId);
  };
  await expect.poll(async () => (await placeOf())?.source).toBe("manual");
  expect(await placeOf()).toMatchObject({ lookUp: true });
  expect((await placeOf())?.name).toBeUndefined();

  // The trip opens again, the service no longer busy: the point is asked about, once.
  const picked = await placeOf();
  await page.reload();
  await expect(card(page, "late")).toBeVisible();
  await expect.poll(async () => (await poiCalls(page)).length).toBe(1);
  const [ask] = await poiCalls(page);
  expect(ask?.points.some((p) => nearPoint(p, picked ?? { lat: 0, lng: 0 }))).toBe(true);
  // Nothing found is an answer: owed no more, the row says so.
  await expect.poll(async () => (await placeOf())?.lookUp).toBeUndefined();
  await openTodo(page);
  await expect(rowAt(page, "15:20")).toContainText(noneFound);
});

// ---- After an import

// "Offline, nothing is asked and the new places stay unnamed; the summary says so ... Places left
// unnamed this way are on the to-do list too, where the app looks them up again"; "One status
// line": "offline: "No network, will look again when connected"; the rows say "Waiting for
// network""; "When it looks": "when the device comes back online".
test("an import offline counts its new places to name, opens the list, and the app looks them up once back online, offering what it finds", async ({ page, context }) => {
  await createTrip(page);
  await goOffline(page, context);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toContainText("You were offline, so new places were left unnamed");
  await expect(summary).toContainText("2 places to name · 2 photos");
  await summary.getByRole("button", { name: "Open to-do list (2)", exact: true }).click();
  await expect(todoHeading(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(namePlaces(page).getByRole("status")).toContainText("No network, will look again when connected");
  for (const row of await placeRows(page).all()) {
    await expect(row).toContainText("Waiting for network");
    await expect(lookUpAgain(row)).toHaveCount(0);
  }
  expect(await poiCalls(page)).toEqual([]);
  await shot(page, "name-unnamed-offline.png");

  await answerPoi(page, [{ ...tianzifang, name: "Ximen Station", providerId: "osm:N1001" }]);
  await context.setOffline(false);
  const offered = page.getByRole("button", { name: "Ximen Station · Attraction · 12 m", exact: true });
  await expect(offered).toHaveCount(2);
  for (const row of await placeRows(page).all()) await expect(row).toContainText("A place nearby");
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(2);
  // Offered, not taken: each is named by tapping it.
  await offered.first().click();
  await expect(offered).toHaveCount(1);
  await offered.click();
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(page.locator("[data-log-id]").filter({ hasText: "10:00" })).toContainText("Ximen Station");
  await expect(todoButton(page)).toHaveCount(0);
});

// ---- Naming places with an assistant

const reply = `I searched the web and OpenStreetMap for each point.

\`\`\`json
[
  {"id": "lane", "name": "Tianzifang", "kind": "Shopping lanes", "found": true, "source": "https://example.com/tianzifang", "sure": true},
  {"id": "corner", "name": null, "kind": null, "found": false, "source": null, "sure": false},
  {"id": "alley", "name": "Wukang Road Café", "found": true, "sure": false},
  {"id": "elsewhere", "name": "Yu Garden", "kind": "Garden", "found": true, "source": "https://example.com/yu", "sure": true}
]
\`\`\`

I could not find anything at the second point.`;

async function startCheck(page: Page, answer: string, names: number): Promise<void> {
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(answer);
  await checkButton(page, names).click();
  await expect(sheet(page)).toContainText(`1 of ${String(names)}`);
}

// "The sheet ... lists the places, each by its coordinates and its first visit's date and time, and
// shows the full text that is copied, in a box titled "Everything that leaves the app", with the
// line ..."; "The text"; "Copying is as for finding points"; map.md: "While it is open the trip waits".
test("the sheet lists each place by its point and time, shows everything that leaves the app, copies it, and the trip waits", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openShanghai(page);
  await openSheet(page);
  await expect(todoHeading(page)).toBeHidden();

  for (const assistant of [/Claude/, /ChatGPT/, /Gemini/]) await expect(sheet(page)).toContainText(assistant);
  await expect(sheet(page)).toContainText(/checked/i);
  const items = sheet(page).getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText(/31\.208\d*, 121\.464\d*/);
  await expect(items.nth(0)).toContainText(/14:20/);
  await expect(items.nth(0)).toContainText(/3 Dec|Dec 3|2026-12-03/);
  await expect(items.nth(2)).toContainText(/31\.22\d*, 121\.44\d*/);
  await expect(items.nth(2)).toContainText(/11:10/);
  await expect(items.nth(2)).toContainText(/4 Dec|Dec 4|2026-12-04/);
  await expect(sheet(page)).toContainText(leavesTitle);
  await expect(sheet(page)).toContainText(privacyLine);
  for (const name of ["Copy list and instructions", "I already have an answer or a file", "Close"]) await expect(sheetButton(page, name)).toBeVisible();

  const text = await boxText(page);
  expect(text).toMatch(/^lane \| 31\.2080, 121\.4642 \| 2026-12-03 14:20$/m);
  expect(text).toMatch(/^corner \| 31\.2155, 121\.4560 \| 2026-12-03 16:05$/m);
  expect(text).toMatch(/^alley \| 31\.2236, 121\.4458 \| 2026-12-04 11:10$/m);
  expect(text).not.toMatch(/^(bund|quiet) \|/m);
  // Nothing else from the trip: not its name, a place's name, the candidates, a note, or photos.
  for (const kept of ["Shanghai walk", "The Bund", "Jing'an Corner Café", "Changle Road Station", "Tea", "15:00", ...shanghai.photos.map((p) => p.contentHash)]) expect(text).not.toContain(kept);
  // The instructions ask for a search of the web and maps, and "not found" rather than a guess.
  for (const asked of [/JSON/, /search/i, /web/i, /map/i, /not found/i]) expect(text).toMatch(asked);
  expect(await leavingBox(page).evaluate((el) => getComputedStyle(el).userSelect)).not.toBe("none");
  await shot(page, "name-unnamed-sheet.png");

  // While it is open: no add menu or "+", no to-do list, no Edit.
  await expectAddingWaits(page);
  await expectNotOffered(page.getByRole("button", { name: /^To do · / }), "the to-do list");
  if (!onPhone()) await expectNotOffered(editButton(card(page, "bund-1")), "Edit");
  await expectNotOffered(page.getByRole("button", { name: "Edit", exact: true }), "Edit");

  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(copied);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(clipboard.trim());
  expect(clipboard).toMatch(/^lane \| 31\.2080, 121\.4642 \| 2026-12-03 14:20$/m);
  await expect(answerBox(page)).toBeVisible();

  await sheetButton(page, "Close").click();
  await toTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 5");
});

test("says to select the text in the box when copying fails", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
  });
  await openShanghai(page);
  await openSheet(page);
  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(/select the text/i);
  await expect(sheet(page)).not.toContainText(copied);
  await expect(leavingBox(page)).toBeVisible();
});

// "Adding the answer", "Reading an answer", "The check", "Nothing is applied until the end".
test("reads an answer wrapped in prose, checks each name at the place's own point, and names only the accepted ones", async ({ page }) => {
  await openShanghai(page);
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();

  await answerBox(page).fill("Sorry, I can't search the web right now.");
  await expect(sheet(page)).toContainText(noList);
  await expect(sheet(page).getByRole("button", { name: /^Check \d+ names?$/ })).toHaveCount(0);
  // Back returns to the list.
  await sheetButton(page, "Back").click();
  await expect(sheetButton(page, "Copy list and instructions")).toBeVisible();
  await sheetButton(page, "I already have an answer or a file").click();

  // Two names found, one place not found, one answer for no place still to name.
  await answerBox(page).fill(reply);
  await expect(sheet(page)).not.toContainText(noList);
  await expect(sheet(page)).toContainText(/\b2\b[^.\n]*found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*not found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*match/i);
  await shot(page, "name-unnamed-answer.png");
  await checkButton(page, 2).click();

  // The lane: its point and first visit, the name, kind, source and sure; no nearest-place line.
  await expect(sheet(page)).toContainText("1 of 2");
  await expect(sheet(page)).toContainText(/31\.208\d*, 121\.464\d*/);
  await expect(sheet(page)).toContainText("Day 1 · 14:20");
  await expect(sheet(page)).toContainText(/Name:\s*Tianzifang/);
  await expect(sheet(page)).toContainText("Shopping lanes");
  await expect(sheet(page)).toContainText(/Source:\s*https:\/\/example\.com\/tianzifang/);
  await expect(sheet(page)).toContainText("Assistant sure");
  await expect(sheet(page)).not.toContainText(/\d (m|km) from /);
  // The red preview pin sits on the place's own marker, which stays where it is under it.
  const marker = pinStarting(page, "31.208, 121.464");
  await expect(preview(page)).toBeVisible();
  await expect(marker).toHaveCount(1);
  const offset = async () => {
    const [p, m] = [await centre(preview(page)), await centre(marker)];
    return { x: p.x - m.x, y: p.y - m.y };
  };
  const before = await offset();
  expect(Math.hypot(before.x, before.y)).toBeLessThan(30);
  await expectAddingWaits(page);
  await shot(page, "name-unnamed-check.png");
  // It does not move: the point is the user's own, from their photos.
  await dragBy(page, preview(page), 60, 0);
  await page.waitForTimeout(300);
  const after = await offset();
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(4);
  await sheetButton(page, "Accept").click();

  // The alley: kind given, no source, unsure; on Day 2.
  await expect(sheet(page)).toContainText("2 of 2");
  await expect(sheet(page)).toContainText("Day 2 · 11:10");
  await expect(sheet(page)).toContainText(/Name:\s*Wukang Road Café/);
  await expect(sheet(page)).toContainText(/Source:\s*none given/);
  // No kind given, so none is shown.
  await expect(sheet(page)).not.toContainText("Kind:");
  await expect(sheet(page)).toContainText("Assistant unsure");
  await sheetButton(page, "Skip").click();

  // One place named; the skipped one and the one not found are still to name.
  await expect(sheet(page)).toContainText("Done. 1 place named. 2 still to name.");
  await shot(page, "name-unnamed-done.png");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(card(page, "lane-1")).toContainText("Tianzifang");
  await expect(card(page, "lane-2")).toContainText("Tianzifang");
  await expect(card(page, "lane-1")).not.toContainText("To do");
  await expect(pinStarting(page, "Tianzifang")).toBeVisible();
  await expect(card(page, "alley-1")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 2");
  await shot(page, "name-unnamed-trip-after.png");

  // A name the user gave: source and point kept, no candidates, no provider identifier.
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
  expect(await savedPlace(page, "lane")).toEqual({ ...lane, name: "Tianzifang" });
  expect(await savedPlace(page, "alley")).toEqual(alley);
  expect(await savedPlace(page, "corner")).toEqual(corner);

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(placeRows(page).nth(0)).toContainText("16:05");
  await expect(placeRows(page).nth(1)).toContainText("11:10");
  await backToTrip(page);
  await page.reload();
  await expect(card(page, "lane-1")).toContainText("Tianzifang");
});

// "Adding the answer is as for finding points, with "Choose a file…" for the assistant's JSON
// (.json); Google Takeout's saved places ... are not read here"; "The app's own list pasted back
// holds no names"; "A file that cannot be read says "That file couldn't be read.""
test("reads the assistant's JSON from a file, but not a file it cannot read, Takeout's saved places, or its own list", async ({ page }) => {
  await installUnreadableFile(page, "Unreadable.json");
  await openShanghai(page);
  await openSheet(page);
  const ownList = await boxText(page);
  await sheetButton(page, "I already have an answer or a file").click();

  await answerBox(page).fill(ownList);
  await expect(sheet(page)).toContainText(noList);
  await answerBox(page).fill("");

  const unreadable = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  await (await unreadable).setFiles({ name: "Unreadable.json", mimeType: "application/json", buffer: Buffer.from("[]") });
  await expect(sheet(page)).toContainText("That file couldn't be read.");

  const takeout = {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: [121.4642, 31.208] }, properties: { Title: "Tianzifang" } }],
  };
  const second = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  const chosen = await second;
  const accept = (await chosen.element().getAttribute("accept")) ?? "";
  expect(accept).toMatch(/\.json/);
  expect(accept).not.toMatch(/geojson/);
  await chosen.setFiles({ name: "Saved Places.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(takeout)) });
  await expect(sheet(page)).toContainText(noList);

  const answers = [{ id: "corner", name: "Jing'an Corner Café", kind: "Café", found: true, source: "https://example.com/corner", sure: true }];
  const third = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  await (await third).setFiles({ name: "names.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(answers)) });
  await sheet(page).getByRole("button", { name: /^Check 1 names?$/ }).click();
  await expect(sheet(page)).toContainText("1 of 1");
  await expect(sheet(page)).toContainText(/Name:\s*Jing'an Corner Café/);
  await expect(sheet(page)).toContainText("Day 1 · 16:05");
});

// "Closing during the check ... as for finding points": "Closing the sheet during the check applies nothing."
test("closing the sheet during the check names nothing, even a name already accepted", async ({ page }) => {
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(preview(page)).toHaveCount(0);
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  await page.waitForTimeout(500);
  expect((await saved(page)).places).toEqual(shanghai.places);
  await expect(todoButton(page)).toHaveText("To do · 5");
});

// "... while the accepted points are being saved, neither Close nor Escape closes it."
test("the sheet stays open while the accepted names are being saved", async ({ page }) => {
  await installSaveControl(page);
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await sheetButton(page, "Accept").click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await expect(sheet(page)).toBeVisible();
  const close = sheetButton(page, "Close");
  if ((await close.isVisible()) && (await close.isEnabled())) await close.click();
  await page.waitForTimeout(300);
  await expect(sheet(page)).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(sheet(page)).toContainText("Done. 2 places named. 1 still to name.");
  await expect.poll(async () => (await savedPlace(page, "alley"))?.name).toBe("Wukang Road Café");
  expect((await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
});

// "... a save that fails says so and leaves the trip as it was saved."
test("a save of the accepted names that fails says so and leaves the trip as it was saved", async ({ page }) => {
  await installSaveControl(page);
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await sheetButton(page, "Accept").click();

  const notice = page.getByRole("alert").filter({ hasText: /couldn.t/i });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await page.reload();
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  expect((await saved(page)).places).toEqual(shanghai.places);
});

// "Since only unnamed places are ever named by the app, no import or lookup renames it later."
test("a name given with an assistant stays through a later import at that place", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
  await openSheet(page);
  const id = /^(\S+) \| 25\.03\d*, 121\.5\d* \|/m.exec(await boxText(page))?.[1];
  expect(id, "the list has a line for the place").toBeDefined();
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(JSON.stringify([{ id, name: "Grandma's teahouse", kind: "Teahouse", found: true, source: "https://example.com/tea", sure: true }]));
  await sheet(page).getByRole("button", { name: /^Check 1 names?$/ }).click();
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText(/Done\. 1 place named\./);
  await sheetButton(page, "Close").click();
  await toTrip(page);
  const cardAt10 = page.locator("[data-log-id]").filter({ hasText: "10:00" });
  await expect(cardAt10).toContainText("Grandma's teahouse");

  await answerPoi(page, [{ name: "Ximen Station", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }]);
  await importFiles(page, fixturePaths(["visit-a-second.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).not.toContainText("Named");
  await summary.getByRole("button", { name: "Close" }).click();
  await expect(cardAt10).toContainText("Grandma's teahouse");
  await expect(cardAt10.locator(".photo-count")).toHaveText("2 photos");
  expect((await savedTrip(page)).tripJson.places.map((p) => p.name)).toEqual(["Grandma's teahouse"]);
  await expect(todoButton(page)).toHaveCount(0);
});

// ---- The demo

// "None of it is offered in the read-only view or the demo"; "Naming places with an assistant":
// "not being offered in the read-only view or the demo, are as for finding points". The demo trip
// (tests/demo-trip.ts) is to have a place with no name and photos at it, so the group shows.
test("the demo shows its places to name for reading, with nothing to do about them", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  await expect(placeRows(page).first()).toBeVisible();
  await expect(assistantButton(page)).toHaveCount(0);
  await expect(namePlaces(page).getByRole("button", { name: "Look up again", exact: true })).toHaveCount(0);
  await expect(namePlaces(page).getByRole("button", { name: "Type a name", exact: true })).toHaveCount(0);
  await expect(candidateButtons(namePlaces(page))).toHaveCount(0);
});
