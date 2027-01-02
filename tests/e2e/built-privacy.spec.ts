import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import exifr from "exifr";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { allowedHosts, cspContent } from "../../scripts/allowed-hosts";
import type { PrivacyReport } from "../../scripts/privacy-summary";
import { signInClientId } from "../../scripts/sign-in-client";
import { addButton, openAddPlace, panel as addPanel, placeField } from "./add-place-helpers";
import { descriptionField, openEdit, save } from "./edit-helpers";
import { fixtureBytes, fixturePaths, importFiles, savedTrip, spots, type Fixture, type TripJson } from "./import-helpers";
import { gpx, gpxFile, importFromMenu, result as historyResult, spotE, unusedPoint } from "./location-history-shared";
import { bareMapPoint, makeCurrent, mapArea } from "./map-helpers";
import { mapMenuItem, nameInput, rightClickAt } from "./pick-helpers";
import { account, recordEverything, searchText, watchPage, type Sent, type Watched } from "./privacy-helpers";
import { next, openShare, sharedFiles, stepTwo, stubShare } from "./share-helpers";
import { closeSettings, languageRadios, lookupChoice, openSettings } from "./settings-helpers";
import { accountButton, answerUpload, openPanel, panel as accountPanel, signInButton } from "./sign-in-shared";
import { expectSynced } from "./sync-shared";

// Where the user's data goes, proved on the production build (spec/platform.md, "Where data goes",
// the user's decision, January 2027; spec/features/map.md, "What is sent"; spec/features/sync.md,
// "What is stored in Drive"; spec/features/location-history.md; the privacy-check plan, item 3, and
// its revisions). One walk through a whole session, with every request recorded and every
// outside service faked (privacy-helpers.ts), so nothing reaches a third party: create a trip,
// import photos (a HEIC among them), view the map, let names be looked up (one Photon lookup finds
// it busy, so Overpass is asked), search a place by name, pick a point on the map, write a log's
// note, import location history, share the trip as an image, export it, then sign in and sync.
// Then:
// - every request went to the app's own address or to a host of scripts/allowed-hosts.ts, on a
//   path the list names for it;
// - nothing but Drive received the trip's name, notes, names the user typed, photo metadata or
//   bytes, or a history point; coordinates went out only as the point being looked up, and a
//   search only with its typed text and the middle of the day's places;
// - Drive received the trip, never the history's unused points, the settings or the keys;
// - the CSP blocked nothing the app needed, and the page threw nothing.
// The service worker is blocked, so every request of the page and its workers goes through the
// recorder; what the service worker itself may fetch is checked by the scan of dist/sw.js below.
// The demo trip is not in the build (spec/platform.md, "The demo trip is not in the build"), so it
// is not walked. Not walked either, though they use the same addresses: the Android app's
// tokeninfo, "Nearby places", naming a group and "Look up again".
//
// After the walk, pass or fail, test-results/privacy-report.json holds what was sent up to then,
// which scripts/privacy-summary.ts turns into the workflow's summary; a walk that never started
// recording leaves none, which the summary reads as a walk that did not finish.

test.use({ timezoneId: "Asia/Taipei", serviceWorkers: "block" });

// ---- The walk's own strings, each distinct, so finding one in a request can only mean it was sent.

const tripNameText = "Zephyrine Quokka Holiday";
const noteText = "Marmalade kite over the river 7731";
const pickedName = "Quillback Corner";
/** A history point before every photo, far from every place: it places no photo. */
const farPoint = { lat: 24.61937, lng: 121.27713 };
/** The GPX of the walk: the far point at dawn, the unused point at noon, then the moves of location-history-shared.ts. */
const history = gpxFile(
  gpx([
    { at: "06:00", spot: farPoint },
    { at: "12:00", spot: unusedPoint },
    { at: "14:50", spot: spotE },
    { at: "15:10", spot: spotE },
    { at: "16:30", spot: spots.B },
  ]),
);
/** The points of the history that place no photo: they must never leave the device. */
const unusedPoints = [farPoint, unusedPoint];

// ---- The photos: the fixture set, with a HEIC from an iPhone and a photo of the second day.

const manifest = JSON.parse(readFileSync(new URL("../fixtures/photos/manifest.json", import.meta.url), "utf8")) as Fixture[];
const photoFiles = [...manifest.filter((f) => f.wholeSet !== false).map((f) => f.file), "iphone.heic", "kaohsiung-day-2.jpg"];

interface Point {
  lat: number;
  lng: number;
}

interface PhotoFacts {
  /** Camera make and model, and capture times, as the metadata writes them. */
  exifTexts: string[];
  /** Each photo's coordinates, as read from its metadata. */
  points: Point[];
}

async function photoFacts(): Promise<PhotoFacts> {
  const exifTexts = new Set<string>();
  const points: Point[] = [];
  for (const file of photoFiles) {
    const bytes = fixtureBytes(file);
    const tags = (await exifr.parse(bytes, { pick: ["Make", "Model", "DateTimeOriginal", "CreateDate", "ModifyDate"], reviveValues: false }).catch(() => undefined)) as Record<string, unknown> | undefined;
    for (const value of Object.values(tags ?? {})) {
      if (typeof value !== "string" || value.trim().length < 3) continue;
      exifTexts.add(value.trim());
      // A capture time "2026:10:01 10:00:00" is also looked for as "2026-10-01 10:00:00" and "2026-10-01T10:00:00".
      const time = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(value.trim());
      if (time) {
        const [, y, m, d, hms] = time;
        exifTexts.add(`${y ?? ""}-${m ?? ""}-${d ?? ""} ${hms ?? ""}`);
        exifTexts.add(`${y ?? ""}-${m ?? ""}-${d ?? ""}T${hms ?? ""}`);
      }
    }
    const gps = (await exifr.gps(bytes).catch(() => undefined)) as { latitude?: number; longitude?: number } | undefined;
    if (typeof gps?.latitude === "number" && typeof gps.longitude === "number") points.push({ lat: gps.latitude, lng: gps.longitude });
  }
  return { exifTexts: [...exifTexts], points };
}

// ---- Reading what was sent.

const latin1 = (b: Buffer) => b.toString("latin1");
const decode = (t: string) => {
  try {
    return decodeURIComponent(t.replace(/\+/g, " "));
  } catch {
    return t;
  }
};
/** The request's address and body, percent-decoded where they can be: where coordinates are read. */
const decodedOf = (s: Sent) => `${decode(s.url)}\n${decode(s.body.toString("utf8"))}`;
/** The same with the body's raw bytes as well: where any string the request carries is looked for. */
const textOf = (s: Sent) => `${decodedOf(s)}\n${latin1(s.body)}`;

const isDrive = (s: Sent) => s.host === "www.googleapis.com" && /^\/(upload\/)?drive\//.test(s.path);
const isSearch = (s: Sent) => s.host === "photon.komoot.io" && s.path.startsWith("/api");
const isReverse = (s: Sent) => s.host === "photon.komoot.io" && s.path.startsWith("/reverse");
const isOverpass = (s: Sent) => s.host === "overpass-api.de";
const isUserInfo = (s: Sent) => s.host === "www.googleapis.com" && s.path.startsWith("/oauth2/");
const isTile = (s: Sent) => s.host === "tiles.openfreemap.org" && /\/\d+\/\d+\/\d+\.pbf$/.test(s.path) && !s.path.startsWith("/fonts/");
const isGoogle = (s: Sent) => /(^|\.)(google\.com|googleapis\.com)$/.test(s.host);

const samePoint = (a: Point, b: Point) => a.lat === b.lat && a.lng === b.lng;
/** Every decimal number with four or more decimals in `text`: what could be a coordinate. */
const preciseNumbers = (text: string) => [...text.matchAll(/(?<![\d.])-?\d+\.\d{4,}/g)].map((m) => Number(m[0]));
/** The lat, lon pairs written "lat,lon" in `text` (Overpass's around and is_in). */
const pairs = (text: string): Point[] => [...text.matchAll(/(?<![\d.])(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/g)].map((m) => ({ lat: Number(m[1]), lng: Number(m[2]) }));
/** How a point may be written: full precision and to four decimals. */
const writings = (p: Point) => [String(p.lat), String(p.lng), p.lat.toFixed(4), p.lng.toFixed(4)];

const jpegStart = Buffer.from([0xff, 0xd8, 0xff]);
const heicMarks = ["ftypheic", "ftypheix", "ftypmif1", "ftyphevc"];

type StoredWithGroups = TripJson & { groups?: { logs: string[] }[] };

/** Each group's middle, the middle of the box around its stops' places (src/domain/group-map.ts). */
function groupMiddles(trip: StoredWithGroups): Point[] {
  return (trip.groups ?? []).flatMap((g) => {
    const points = g.logs
      .map((id) => trip.logs.find((l) => l.id === id)?.placeId)
      .map((placeId) => trip.places.find((p) => p.id === placeId))
      .filter((p): p is TripJson["places"][number] => p !== undefined);
    if (points.length === 0) return [];
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    return [{ lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 }];
  });
}

/** The local date of an instant at +08:00, where every photo of the walk was taken. */
const taipeiDate = (instant: string) => new Date(Date.parse(instant) + 8 * 3600_000).toISOString().slice(0, 10);

/**
 * Where a search is biased toward: the plain middle of the current log's day's places, to five
 * decimals (spec/features/map.md, "Adding a place"; the plan's second revisions, C).
 */
function expectedBias(trip: TripJson, currentLogId: string): Point {
  const current = trip.logs.find((l) => l.id === currentLogId);
  if (!current) throw new Error("no current log");
  const day = taipeiDate(current.time.instant);
  const placeIds = new Set(trip.logs.filter((l) => l.placeId !== undefined && taipeiDate(l.time.instant) === day).map((l) => l.placeId));
  const places = trip.places.filter((p) => placeIds.has(p.id));
  if (places.length === 0) throw new Error("the current log's day has no place");
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { lat: Number(mean(places.map((p) => p.lat)).toFixed(5)), lng: Number(mean(places.map((p) => p.lng)).toFixed(5)) };
}

// ---- What the report says each host received.

function kindsOf(s: Sent): string[] {
  if (s.host === "tiles.openfreemap.org") return /\/\d+\/\d+\/\d+\.pbf$/.test(s.path) && !s.path.startsWith("/fonts/") ? ["the map area in view"] : ["nothing of yours"];
  if (isSearch(s)) return s.query.has("lat") ? ["typed search text", "a point near your places"] : ["typed search text"];
  if (isReverse(s) || isOverpass(s)) return ["a place's coordinates"];
  if (isUserInfo(s)) return ["sign-in token"];
  if (isDrive(s)) return ["sign-in token", "your trip, to your own Drive"];
  return ["nothing of yours"];
}

function report(sent: Sent[]): PrivacyReport {
  const hosts = new Map<string, { requests: number; kinds: Set<string> }>();
  // Only requests the recorder answered count, so none is counted twice.
  // A refused host is off the list: it is in the table too, so the summary shows what failed.
  for (const s of sent.filter((x) => !x.own && x.answer !== "app" && x.method !== "OPTIONS")) {
    const row = hosts.get(s.host) ?? { requests: 0, kinds: new Set<string>() };
    row.requests += 1;
    for (const k of s.answer === "refused" ? ["refused: not on the allowed list"] : kindsOf(s)) row.kinds.add(k);
    hosts.set(s.host, row);
  }
  return {
    hosts: [...hosts].map(([host, row]) => ({ host, requests: row.requests, kinds: [...row.kinds].filter((k) => k !== "nothing of yours" || row.kinds.size === 1) })),
  };
}

// ---- Steps.

/** Confirms the add panel's confirm step, as a new place when it offers that, and waits for it to close. */
async function confirmAdd(page: Page) {
  const asNew = addPanel(page).getByRole("button", { name: "Add as a new place", exact: true });
  const anyway = addPanel(page).getByRole("button", { name: "Add anyway", exact: true });
  await expect(asNew.or(anyway).or(addButton(page)).first()).toBeVisible();
  if (await asNew.isVisible()) await asNew.click();
  else if (await addButton(page).isVisible()) await addButton(page).click();
  else await anyway.click();
  await expect(addPanel(page)).toHaveCount(0);
}

/** Waits until nothing new has been asked of the outside services for a few seconds. */
async function quiet(sent: Sent[], message: string) {
  let last = -1;
  await expect
    .poll(
      () => {
        const now = sent.filter((s) => !s.own).length;
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [3000], timeout: 60_000, message },
    )
    .toBe(true);
}

const shareActions = (two: Locator) => two.getByRole("button", { name: /^(Share|Download)$/ });

/** What the walk has recorded so far, for the report written after it, pass or fail. */
let recorded: Sent[] | undefined;
test.afterEach(() => {
  if (recorded === undefined) return;
  mkdirSync(new URL("../../test-results/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../../test-results/privacy-report.json", import.meta.url), `${JSON.stringify(report(recorded), null, 2)}\n`);
  recorded = undefined;
});

/** The settings the walk changes, kept on the device only (spec/features/sync.md, "What is stored in Drive"). */
const settingKeys = ["travelkept.languageChoice", "travelkept.nameLookup"];

test("a whole session sends only what the spec allows, only to the allowed hosts", async ({ page, context, baseURL }) => {
  test.setTimeout(300_000);
  const app = new URL(baseURL ?? "").origin;
  const facts = await photoFacts();
  const recorder = await recordEverything(context, app);
  const { sent } = recorder;
  recorded = sent;
  await context.addInitScript({ content: watchPage });
  await stubShare(page);

  const thrown: string[] = [];
  const refusedByCsp: string[] = [];
  page.on("pageerror", (e) => thrown.push(e.stack ?? e.message));
  page.on("dialog", (d) => {
    thrown.push(`a browser dialog: ${d.message()}`);
    void d.dismiss();
  });
  page.on("console", (m) => {
    if (/Refused to/i.test(m.text())) refusedByCsp.push(`page: ${m.text()}`);
  });
  page.on("worker", (worker) => {
    worker.on("console", (m) => {
      if (/Refused to/i.test(m.text())) refusedByCsp.push(`worker ${worker.url()}: ${m.text()}`);
    });
  });

  // 1, 2. Open the app and create a trip with a distinctive name.
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(tripNameText);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: tripNameText })).toBeVisible();

  // Settings of this device: a language chosen, and "Look up names automatically" turned off and
  // back on, so both are kept on the device and Drive can be checked to receive neither.
  await openSettings(page, "trip");
  await languageRadios(page).nth(1).check();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await lookupChoice(page, "On").click();
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
  const settings = await page.evaluate((keys) => keys.map((key) => ({ key, value: localStorage.getItem(key) })), settingKeys);
  for (const { key, value } of settings) expect(value, `the setting ${key} is kept on the device`).not.toBeNull();

  // 3. Import the photos; the summary waits for the new places' names to be looked up.
  await importFiles(page, fixturePaths(photoFiles));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toContainText("on the map");
  await summary.getByRole("button", { name: "Close" }).click();

  // 4. The map, drawn on OpenFreeMap's fixtures.
  await expect(mapArea(page).locator("canvas.maplibregl-canvas")).toBeVisible();
  await expect.poll(() => sent.some((s) => s.host === "tiles.openfreemap.org" && s.path.startsWith("/styles/")), { message: "the map asked for its style" }).toBe(true);
  // 5. Names looked up: Photon found busy once, so Overpass was asked.
  await expect.poll(() => sent.some(isReverse), { message: "names were looked up at Photon", timeout: 30_000 }).toBe(true);
  await expect.poll(() => sent.some(isOverpass), { message: "the busy Photon lookup went on to Overpass", timeout: 30_000 }).toBe(true);
  await quiet(sent, "the lookups after the import ended");

  // 6. Search a place by typed name, with a log of the first day current (its places lie within a city).
  const beforeSearch = (await savedTrip(page)).tripJson;
  const dayOne = beforeSearch.logs.find((l) => l.placeId !== undefined && taipeiDate(l.time.instant) === "2026-10-01");
  if (!dayOne) throw new Error("no log of the first day with a place");
  await makeCurrent(page, dayOne.id);
  const bias = expectedBias(beforeSearch, dayOne.id);
  await openAddPlace(page);
  await placeField(page).fill(searchText);
  const found = addPanel(page).getByRole("option").filter({ hasText: "Bopiliao Historic Block" });
  await expect(found).toBeVisible({ timeout: 15_000 });
  await found.click();
  await confirmAdd(page);

  // 7. Pick a point on the map and name it.
  const reversesBeforePick = sent.filter(isReverse).length;
  await expect(async () => {
    await rightClickAt(page, await bareMapPoint(page));
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await mapMenuItem(page).click();
  await expect.poll(() => sent.filter(isReverse).length, { message: "what is there was asked" }).toBeGreaterThan(reversesBeforePick);
  await nameInput(page).fill(pickedName);
  await confirmAdd(page);

  // A note on the current log.
  const form = await openEdit(page, dayOne.id, "");
  await descriptionField(form).fill(noteText);
  await save(form);

  // 8. Import location history, with points that place no photo.
  await importFromMenu(page, history);
  await expect(historyResult(page)).toBeVisible({ timeout: 30_000 });
  await historyResult(page).getByRole("button", { name: "Close", exact: true }).click();
  await quiet(sent, "the lookups after the history ended");

  // Share the whole trip as an image: the cities of its places are looked up, and a trip route draws its map.
  const one = await openShare(page);
  await one.getByRole("button", { name: "Select all", exact: true }).click();
  const tilesBeforeShare = sent.filter(isTile).length;
  const two = await next(page);
  const route = two.getByRole("radio", { name: "Trip route", exact: true });
  await expect(route, "a trip route is offered").toBeEnabled();
  await route.check();
  await expect(route).toBeChecked();
  await expect(shareActions(two).first()).toBeEnabled({ timeout: 30_000 });
  await quiet(sent, "the image's lookups and map ended");
  expect(sent.filter(isTile).length, "the trip route asked for its map's tiles").toBeGreaterThan(tilesBeforeShare);
  const share = two.getByRole("button", { name: "Share", exact: true });
  if (await share.isVisible()) {
    await share.click();
    await expect.poll(async () => (await sharedFiles(page)).length, { message: "the image was shared" }).toBe(1);
  } else {
    const download = page.waitForEvent("download");
    await two.getByRole("button", { name: "Download", exact: true }).click();
    await download;
  }
  if (await stepTwo(page).isVisible()) await page.keyboard.press("Escape");
  await expect(stepTwo(page)).toHaveCount(0);

  // 9. Export the trip as a zip.
  await page.getByRole("button", { name: "Trip menu" }).click();
  const exported = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();
  expect((await exported).suggestedFilename()).toMatch(/\.zip$/);

  // 10. Sign in and sync, when this build names a sign-in client (scripts/sign-in-client.ts).
  const clientId = signInClientId(process.env);
  const beforeSignIn = sent.length;
  const tripId = (await savedTrip(page)).tripJson.trip.id;
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  if (clientId !== "") {
    await openPanel(page);
    await signInButton(page).click();
    await answerUpload(page);
    await expectSynced(page);
    await expect.poll(() => recorder.drive.paths(), { message: "the trip is in Drive", timeout: 30_000 }).toContain(`${tripId}/trip.json`);
    await expect(accountPanel(page)).toContainText(account);
  } else {
    // A build with no client offers no sign-in: that is the walk's branch, not a skip.
    if ((await accountButton(page).count()) > 0) await accountButton(page).click();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toHaveCount(0);
  }
  await quiet(sent, "the session ended");

  // ---- What the walk left, read after it.
  const stored = (await savedTrip(page)).tripJson as StoredWithGroups;
  const watched = await page.evaluate(() => (window as unknown as { privacyWatch: Watched }).privacyWatch);
  const gisAsked = await page.evaluate(() => (window as unknown as { gisAsked?: { call: string; client_id?: string }[] }).gisAsked ?? []);

  // ---- Nothing bypassed the recorder, and nothing broke.
  expect(recorder.unrouted(), "requests the recorder never saw").toEqual([]);
  expect(thrown, "errors thrown in the page").toEqual([]);
  expect(watched.rejections, "unhandled rejections").toEqual([]);
  expect(watched.violations, "CSP violations in the page").toEqual([]);
  expect(refusedByCsp, "what the CSP refused, in the page and its workers").toEqual([]);
  expect(watched.alerts, "alerts the app showed").toEqual([]);

  // ---- (a) Hosts and paths: the app's own address, or a host of the list on a path it names.
  const outside = sent.filter((s) => !s.own && s.method !== "OPTIONS");
  expect(outside.filter((s) => s.answer === "refused").map((s) => s.url), "requests to hosts off the list").toEqual([]);
  for (const s of outside) {
    const host = allowedHosts.find((h) => h.host === s.host);
    expect(host, `${s.method} ${s.url}: an allowed host`).toBeDefined();
    expect(host?.paths.some((p) => s.path.startsWith(p)), `${s.method} ${s.url}: a path the list names for ${s.host}`).toBe(true);
  }

  // Google is contacted only once the user signs in (spec/features/sync.md, "Signing in").
  expect(sent.slice(0, beforeSignIn).filter(isGoogle).map((s) => s.url), "Google before sign-in").toEqual([]);

  // The walk reached every service it is meant to prove.
  expect(outside.some((s) => s.host === "tiles.openfreemap.org" && s.path.endsWith(".pbf")), "map tiles").toBe(true);
  expect(outside.some(isSearch), "a search").toBe(true);
  expect(outside.some(isReverse), "a lookup at Photon").toBe(true);
  expect(outside.some(isOverpass), "a lookup at Overpass").toBe(true);
  if (clientId !== "") {
    expect(outside.some((s) => s.host === "accounts.google.com" && s.path === "/gsi/client"), "Google's sign-in script").toBe(true);
    expect(outside.some(isUserInfo), "the account's email").toBe(true);
    expect(outside.some((s) => isDrive(s) && s.path.startsWith("/upload/")), "an upload to Drive").toBe(true);
  } else {
    expect(outside.filter((s) => /(^|\.)google(apis)?\.com$/.test(s.host)).map((s) => s.url), "no Google host without sign-in").toEqual([]);
  }

  // ---- (b) What went to hosts other than Drive.
  const lookupPoints: Point[] = [...facts.points, ...stored.places.map((p) => ({ lat: p.lat, lng: p.lng })), ...groupMiddles(stored)];
  const lookupNumbers = new Set(lookupPoints.flatMap((p) => [p.lat, p.lng]));
  for (const p of unusedPoints) {
    expect(stored.places.some((q) => samePoint(q, p)), `history point ${String(p.lat)}, ${String(p.lng)} is no place`).toBe(false);
  }
  /**
   * A setting as it could be written: its key, the key without the app's prefix, and its value where
   * that is distinctive ("en" or "on" would be found in any text).
   */
  const settingTexts = settings.flatMap(({ key, value }) => [key, key.replace(/^travelkept\./, ""), ...(value !== null && value.length >= 6 ? [value] : [])]);
  const everywhereForbidden = [tripNameText, noteText, pickedName, tripId, account, ...facts.exifTexts, ...settingTexts];

  // The app's own address receives nothing of the trip either: its files are only fetched.
  for (const s of sent.filter((x) => x.own)) {
    const text = textOf(s);
    const where = `${s.method} ${s.url}`;
    for (const told of [tripNameText, noteText, pickedName, searchText, account, ...facts.exifTexts, ...settingTexts]) expect(text.includes(told), `${where} carries "${told}"`).toBe(false);
    expect(s.body.includes(jpegStart), `${where} carries JPEG bytes`).toBe(false);
    for (const mark of heicMarks) expect(latin1(s.body).includes(mark), `${where} carries HEIC bytes`).toBe(false);
    for (const p of unusedPoints) for (const w of writings(p)) expect(text.includes(w), `${where} carries the history's unused point (${w})`).toBe(false);
    expect(preciseNumbers(decodedOf(s)), `${where}: no coordinate`).toEqual([]);
  }

  for (const s of outside.filter((x) => !isDrive(x))) {
    const text = textOf(s);
    const decoded = decodedOf(s);
    const where = `${s.method} ${s.url}`;
    for (const told of everywhereForbidden) expect(text.includes(told), `${where} carries "${told}"`).toBe(false);
    if (!isSearch(s)) expect(text.includes(searchText), `${where} carries the typed search`).toBe(false);
    expect(s.body.includes(jpegStart), `${where} carries JPEG bytes`).toBe(false);
    for (const mark of heicMarks) expect(latin1(s.body).includes(mark), `${where} carries HEIC bytes`).toBe(false);
    for (const p of unusedPoints) for (const w of writings(p)) expect(text.includes(w), `${where} carries the history's unused point (${w})`).toBe(false);

    if (isSearch(s)) {
      // A search: the typed text (or the text so far), the language, and the middle of the day's places.
      const q = s.query.get("q") ?? "";
      expect(q !== "" && searchText.startsWith(q), `${where}: q is the typed text`).toBe(true);
      expect(s.query.has("lat") && s.query.has("lon"), `${where}: biased toward the day's places`).toBe(true);
      expect({ lat: Number(s.query.get("lat")), lng: Number(s.query.get("lon")) }, `${where}: biased to the middle of the day's places`).toEqual(bias);
      for (const n of preciseNumbers(decoded)) expect([bias.lat, bias.lng], `${where}: ${String(n)} is the bias`).toContain(n);
    } else if (isReverse(s)) {
      // One point: a place of the trip, a photo's, a group's middle or the point picked.
      const at = { lat: Number(s.query.get("lat")), lng: Number(s.query.get("lon")) };
      expect(lookupPoints.some((p) => samePoint(p, at)), `${where}: ${JSON.stringify(at)} is a point of the trip`).toBe(true);
      for (const n of preciseNumbers(decoded)) expect(lookupNumbers.has(n), `${where}: ${String(n)} is a point of the trip`).toBe(true);
    } else if (isOverpass(s)) {
      // Several points to an ask, each a point of the trip.
      // Without the language ("What is sent"): no lang parameter, no name in a language.
      expect(s.query.has("lang"), `${where}: no language`).toBe(false);
      expect(decoded, `${where}: no language`).not.toMatch(/\blang(uage)?\s*=|name:[a-z]{2}\b/i);
      const asked = pairs(decoded);
      expect(asked.length, `${where}: asks about points`).toBeGreaterThan(0);
      for (const at of asked) expect(lookupPoints.some((p) => samePoint(p, at)), `${where}: ${JSON.stringify(at)} is a point of the trip`).toBe(true);
      for (const n of preciseNumbers(decoded)) expect(lookupNumbers.has(n), `${where}: ${String(n)} is a point of the trip`).toBe(true);
    } else {
      // The map, Google's sign-in script and the account's email: no coordinate at all.
      expect(preciseNumbers(decoded), `${where}: no coordinate`).toEqual([]);
    }
  }

  // Sign-in carries only the app's own calls: its client and scopes, then the token for the email.
  if (clientId !== "") {
    expect(gisAsked.filter((a) => a.call === "initTokenClient").map((a) => a.client_id), "the app's own client").not.toEqual([]);
    for (const a of gisAsked.filter((x) => x.call === "initTokenClient")) expect(a.client_id, "the app's own client").toBe(clientId);
    for (const s of outside.filter((x) => x.host === "accounts.google.com")) {
      expect(s.method).toBe("GET");
      expect([...s.query.keys()], `${s.url}: no query`).toEqual([]);
    }
    for (const s of outside.filter(isUserInfo)) {
      expect([...s.query.keys()], `${s.url}: no query`).toEqual([]);
      expect(s.body.length, `${s.url}: no body`).toBe(0);
    }
  }

  // ---- Drive: the user's own, which may hold the trip, never the history's unused points, the
  // settings or the keys (spec/features/sync.md, "What is stored in Drive").
  for (const s of outside.filter(isDrive)) {
    const text = textOf(s);
    const where = `${s.method} ${s.url}`;
    for (const p of unusedPoints) for (const w of writings(p)) expect(text.includes(w), `${where} carries the history's unused point (${w})`).toBe(false);
    for (const told of [account, ...settingTexts]) expect(text.includes(told), `${where} carries "${told}"`).toBe(false);
    for (const secret of [recorder.drive.token, clientId].filter((x) => x !== "")) expect(latin1(s.body).includes(secret), `${where} carries a key in its body`).toBe(false);
  }
  for (const path of recorder.drive.paths()) {
    const kept = recorder.drive.text(path) ?? "";
    for (const p of unusedPoints) for (const w of writings(p)) expect(kept.includes(w), `Drive's ${path} holds the history's unused point (${w})`).toBe(false);
    // No account data and no settings in what Drive keeps (spec/features/sync.md, "What is stored in Drive").
    for (const told of [account, ...settingTexts]) expect(kept.includes(told), `Drive's ${path} holds "${told}"`).toBe(false);
  }
});

// ---- The files of the build.

const dist = new URL("../../dist/", import.meta.url);
const distFiles = () =>
  readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((path) => statSync(new URL(path, dist)).isFile())
    .map((path) => ({ path: path.split("\\").join("/"), text: readFileSync(new URL(path, dist)).toString("latin1") }));
/** The hosts of the https addresses in `text`, escaped slashes and dots read as plain. */
const httpsHosts = (text: string) => [...text.replaceAll("\\/", "/").replaceAll("\\.", ".").matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi)].map((m) => (m[1] ?? "").toLowerCase());

/**
 * Hosts the build names that the app never fetches (the plan, revision 7), each with why: links
 * the user opens, the map's credits, and bundled libraries' messages and licences.
 */
const notFetched: Record<string, string> = {
  "www.google.com": "Open in maps, a link the user opens (src/platform/map-link.ts)",
  "uri.amap.com": "Open in maps, a link the user opens (src/platform/map-link.ts)",
  "github.com": "the APK download link (src/platform/install.ts), libraries' issue links and licences",
  "one.google.com": "Google's storage page, a link the user opens (src/ui/account-words.ts)",
  "openfreemap.org": "the map's credit link (src/providers/base-map.ts)",
  "www.openmaptiles.org": "the map's credit link (src/providers/base-map.ts)",
  "www.openstreetmap.org": "the map's credit link (src/providers/base-map.ts)",
  "maplibre.org": "MapLibre's logo link",
  "maplibre.invalid": "MapLibre's base for resolving relative addresses, never fetched",
  "wiki.openstreetmap.org": "MapLibre's message when WebGL is missing",
  "react.dev": "React's error message links",
  "rolldown.rs": "the bundler's message about require",
  "bit.ly": "Workbox's warning message link",
  "fsf.org": "a licence's text in licenses.md",
};

const unescapeHtml = (s: string) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

// spec/platform.md, "Where data goes": the build carries a CSP listing exactly the allowed hosts.
test("the built page carries the CSP made from the allowed hosts, before any script", () => {
  const html = readFileSync(new URL("index.html", dist), "utf8");
  const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? "";
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((tag) => /http-equiv\s*=\s*["']?Content-Security-Policy/i.test(tag));
  expect(metas, "one CSP meta tag").toHaveLength(1);
  const tag = metas[0] ?? "";
  expect(head, "the CSP is in the head").toContain(tag);
  const content = unescapeHtml(/content\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /content\s*=\s*'([^']*)'/i.exec(tag)?.[1] ?? "");
  expect(content).toBe(cspContent());
  // A meta CSP covers only what comes after it.
  const at = head.indexOf(tag);
  for (const before of [/<script\b/i, /<link\b/i, /<style\b/i]) {
    const other = head.search(before);
    if (other >= 0) expect(at, `the CSP comes before the first ${before.source}`).toBeLessThan(other);
  }
});

// The plan, revision 7: a worker's request to a new host is caught here, since a meta CSP does not
// reach workers loaded from an address.
test("the build's files name no host but the allowed ones and links never fetched", () => {
  const allowed = new Set(allowedHosts.map((h) => h.host));
  const strays = distFiles().flatMap((f) => httpsHosts(f.text).filter((h) => !allowed.has(h) && !(h in notFetched)).map((h) => `${f.path}: https://${h}`));
  expect([...new Set(strays)]).toEqual([]);
});

// The final corrections, A: the service worker keeps the app's files and forwards only
// OpenFreeMap's addresses (spec/platform.md, "Working offline").
test("the built service worker forwards only OpenFreeMap's addresses", () => {
  const files = distFiles();
  const sw = files.find((f) => f.path === "sw.js");
  expect(sw, "dist holds sw.js").toBeDefined();
  expect([...new Set(httpsHosts(sw?.text ?? ""))]).toEqual(["tiles.openfreemap.org"]);
  for (const f of files.filter((x) => /^workbox-[\w-]+\.js$/.test(x.path))) expect(httpsHosts(f.text).filter((h) => !(h in notFetched)), f.path).toEqual([]);
});
