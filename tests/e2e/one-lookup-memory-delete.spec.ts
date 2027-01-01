import { expect, test, type Page } from "@playwright/test";
import { changeTime, type TripId } from "../../src/domain";
import { storedTripIds } from "./import-helpers";
import { expectNoMoreAsks } from "./look-up-again-shared";
import { tripOf, type SavedPlace } from "./lookup-names-shared";
import { keepTrip, reopen } from "./name-lookup-setting-shared";
import { carried, expectAsks, poiFromStart, type Candidate } from "./poi-helpers";
import { askToBinFromRow, askToDeleteNow, binEntry, binHeading, binLink, binRow, deletedFile, openBin, pressButton } from "./recently-deleted-shared";
import { ana, answerNext, guardGoogle } from "./sign-in-shared";
import { attachDrive, closePanel, expectNotInDrive, secondDevice, sharedDrive, signInAndUpload, SYNC_MS, syncNow } from "./sync-shared";
import { backToTrips, listHeading, row, seed, tripHeading } from "./trip-list-shared";

// What is kept of place lookups is cleared when a trip is removed for good (the PM's decision,
// 04:57; the plan's revision 1, item 3, kept by "PR B FINAL design (PM 09:08)": deletion tags on
// points, circles and cities; spec/features/trips.md, "Deleting a trip"; spec/trip-format.md,
// "Deleting"; spec/concepts.md, "Trip": deleting a trip deletes everything in it, everywhere):
//
// - each kept answer records the trips that asked; removing a trip for good clears the answers no
//   other trip asked for, and keeps those another trip did, a trip in Recently deleted included;
// - every way a trip is removed for good clears them: "Delete now", the removal after 30 days on
//   this device, the removal by sync after 30 days, and a removal arriving from another device;
// - a trip kept under a new identifier, as sync keeps one removed elsewhere while this device held it
//   unsynced, keeps its answers, and they go with the copy;
// - a failure to clear fails the removal ("Couldn't delete the trip"), which is tried again.
//
// How the tests see it: trips whose places are owed a lookup look them up when opened, so each
// trip's answers are asked for by opening it. A trip opened after a removal asks again about the
// point only the removed trip asked about, and not about one another trip still holds. P and Q are
// about 4 km apart, and the fake's answers carry no points, so only exact points are reused here.
// The store's rules are in src/storage/lookup-store.test.ts; circles and cities are cleared the
// same way there.
test.use({ timezoneId: "Asia/Shanghai" });

guardGoogle();

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** Two points in Shanghai: P only the doomed trip asks about, Q another trip too. */
const p: SavedPlace = { id: "p", lat: 31.20803, lng: 121.46417, source: "inferred", lookUp: true };
const q: SavedPlace = { id: "q", lat: 31.2405, lng: 121.4905, source: "inferred", lookUp: true };
const teahouse: Candidate = { name: "P Teahouse", tag: "amenity=cafe", distanceMeters: 10, providerId: "osm:N7001" };

/** The trip removed for good: places at P and Q. */
const doomed = tripOf("doomed", "Doomed walk", [{ place: p, hhmm: "09:00" }, { place: q, hhmm: "10:00" }]);
/** Another trip, at Q only. */
const keeper = tripOf("keeper", "Keeper walk", [{ place: { ...q, id: "q-keeper" }, hhmm: "11:00" }]);
/** A trip made after, at P and Q: what it asks about says what was cleared. */
const later = tripOf("later", "Later walk", [{ place: { ...p, id: "p-later" }, hhmm: "12:00" }, { place: { ...q, id: "q-later" }, hhmm: "13:00" }]);

/** Opens a trip kept on the device by its address, reloading the page (so the fakes' calls count from 0). */
async function openByAddress(page: Page, id: string, name: string): Promise<void> {
  await page.goto(`/?trip=${id}`);
  await expect(tripHeading(page, name)).toBeVisible();
}

/** Keeps the keeper and the doomed trip and opens each, the keeper first: the doomed trip asks about P only. */
async function askFromBoth(page: Page): Promise<void> {
  await page.goto("/");
  await keepTrip(page, keeper);
  await keepTrip(page, doomed);
  await openByAddress(page, "keeper", "Keeper walk");
  const [first] = await expectAsks(page, 1);
  expect(carried(first, [q])).toBe(true);
  await reopen(page, "Doomed walk");
  const asks = await expectAsks(page, 2);
  expect(carried(asks[1], [p]), "the doomed trip asks about P only, Q being kept").toBe(true);
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
}

async function bin(page: Page, name: string): Promise<void> {
  await pressButton(await askToBinFromRow(page, name), "Delete");
  await expect(row(page, name)).toHaveCount(0);
}

async function deleteNow(page: Page, name: string): Promise<void> {
  await openBin(page);
  await pressButton(await askToDeleteNow(binEntry(page, name)), "Delete now");
}

/** Keeps the later trip and opens it: it asks about P alone, Q's answer still being kept. */
async function expectOnlyPFetched(page: Page): Promise<void> {
  await keepTrip(page, later);
  await openByAddress(page, "later", "Later walk");
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [p]), "asks about P, which only the removed trip held, and not about Q").toBe(true);
}

test.beforeEach(async ({ page }) => {
  await poiFromStart(page, { otherwise: [teahouse] });
});

// ---- On this device

test("'Delete now' clears the answers only that trip asked about, and keeps those another trip asked about", async ({ page }) => {
  await askFromBoth(page);
  await bin(page, "Doomed walk");
  await deleteNow(page, "Doomed walk");
  await expect.poll(() => storedTripIds(page)).not.toContain("doomed");

  await expectOnlyPFetched(page);
});

test("moving a trip to Recently deleted clears nothing", async ({ page }) => {
  await askFromBoth(page);
  await bin(page, "Doomed walk");

  await keepTrip(page, later);
  await openByAddress(page, "later", "Later walk");
  await expectNoMoreAsks(page, 0);
});

// The plan's revision 1, item 3: "Trips in Recently deleted still hold their tags."
test("the answers a trip in Recently deleted asked about are kept when another trip is deleted for good", async ({ page }) => {
  await askFromBoth(page);
  await bin(page, "Keeper walk");
  await bin(page, "Doomed walk");
  // With every trip binned the app shows the new-trip form, whose link has no count (trips.md,
  // "Deleting a trip").
  await binLink(page).click();
  await expect(binHeading(page)).toBeVisible();
  await pressButton(await askToDeleteNow(binEntry(page, "Doomed walk")), "Delete now");
  await expect.poll(() => storedTripIds(page)).not.toContain("doomed");

  await expectOnlyPFetched(page);
});

// trips.md, "Deleting a trip": removed for good "the next time the app lists trips" after 30 days.
// The trip's deleted.json is written as 31 days old, so the answers themselves stay fresh.
test("the removal after 30 days clears the answers only that trip asked about", async ({ page }) => {
  await askFromBoth(page);
  await seed(page, {}, { "doomed/deleted.json": deletedFile(daysAgo(31)) });
  await expect(listHeading(page)).toBeVisible();
  await expect.poll(() => storedTripIds(page)).not.toContain("doomed");

  await expectOnlyPFetched(page);
});

// "A failure fails the delete so it is tried again (not silent)": writing what is kept fails, as a
// full disk would; a Delete now writes nothing else (trip-format.md, "Deleting": it only removes).
test("when the kept answers cannot be cleared, 'Delete now' fails, the trip stays in Recently deleted, and a second try clears them", async ({ page }) => {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const control = window as unknown as { failWrites?: boolean };
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (control.failWrites === true) return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      return create.call(this, options);
    };
  });
  await askFromBoth(page);
  await bin(page, "Doomed walk");

  await page.evaluate(() => Object.assign(window, { failWrites: true }));
  await deleteNow(page, "Doomed walk");
  await expect(page.getByRole("alert")).toContainText("Couldn't delete the trip");
  await page.getByRole("alert").getByRole("button", { name: "View details" }).click();
  // The alert's summary and its details both carry it.
  await expect(page.getByText(/The disk is full \(test\)/).first()).toBeVisible();
  expect(await storedTripIds(page)).toContain("doomed");

  await page.goto("/");
  await expect(binRow(page, 1)).toBeVisible();
  await deleteNow(page, "Doomed walk");
  await expect.poll(() => storedTripIds(page)).not.toContain("doomed");

  await expectOnlyPFetched(page);
});

// ---- Sync (spec/features/sync.md, "Deleting a trip")

test("the removal by sync after 30 days clears the answers only that trip asked about", async ({ page }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await askFromBoth(page);
  await signInAndUpload(page, ana);
  await closePanel(page);

  // Another device of the account deleted the doomed trip 31 days ago.
  shared.drive.put("doomed/deleted.json", deletedFile(daysAgo(31)));
  await expect.poll(async () => {
    await syncNow(page);
    return storedTripIds(page);
  }, { timeout: SYNC_MS, intervals: [500, 1000, 2000] }).not.toContain("doomed");
  await expectNotInDrive(shared, "doomed/");

  await expectOnlyPFetched(page);
});

test("a removal arriving from another device clears there the answers only that trip asked about", async ({ page, browser }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await page.goto("/");
  await keepTrip(page, keeper);
  await keepTrip(page, doomed);
  await page.reload();
  await signInAndUpload(page, ana);
  await closePanel(page);

  // Device b pulls both trips and opens each, the keeper first, so its own kept answers carry them.
  const b = await secondDevice(browser, shared);
  await poiFromStart(b, { otherwise: [teahouse] });
  await b.goto("/");
  await answerNext(b, { kind: "granted", email: ana });
  await b.getByRole("link", { name: "Sign in with Google" }).or(b.getByRole("button", { name: "Sign in with Google" })).click();
  await expect(row(b, "Doomed walk")).toBeVisible({ timeout: SYNC_MS });
  await openByAddress(b, "keeper", "Keeper walk");
  await expectAsks(b, 1);
  await reopen(b, "Doomed walk");
  await expectAsks(b, 2);
  await backToTrips(b).click();

  // Device a removes the doomed trip for good. Not reloaded first: a reload loses the token, and
  // nothing would be sent without a tap (sync.md, "Renewing in a browser").
  await bin(page, "Doomed walk");
  await deleteNow(page, "Doomed walk");
  await expect.poll(() => shared.drive.paths(), { timeout: SYNC_MS }).toContain("removed/doomed.json");

  // Device b was reloaded to open its trips, so it takes a tap to sync again.
  await answerNext(b, { kind: "granted", email: ana });
  await b.getByRole("button", { name: "Account" }).click();
  await b.getByRole("button", { name: "Sync now" }).click();
  await expect.poll(async () => {
    await syncNow(b);
    return storedTripIds(b);
  }, { timeout: SYNC_MS, intervals: [500, 1000, 2000] }).not.toContain("doomed");

  await expectOnlyPFetched(b);
  await b.context().close();
});

// The plan's revision 1, item 3: "keepUnder (trip kept under a new id) re-tags, it does not clear."
// Sync keeps a trip under a new identifier, as "<name> (copy)", when Drive says it was removed for
// good elsewhere while this device held it unsynced (src/storage/sync-run.ts).
test("a trip kept as a copy, as sync keeps one removed elsewhere, keeps its answers, and they go with the copy", async ({ page }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await page.goto("/");
  await keepTrip(page, doomed);
  await openByAddress(page, "doomed", "Doomed walk");
  // P and Q go in one ask (map.md, "Asking for many places at once").
  const [both] = await expectAsks(page, 1);
  expect(carried(both, [p, q])).toBe(true);
  await backToTrips(page).click();

  await shared.drive.writeRemoval({ id: "doomed" as TripId, at: changeTime(Date.now() - DAY) });
  await signInAndUpload(page, ana);
  await closePanel(page);
  await expect(row(page, "Doomed walk (copy)")).toBeVisible({ timeout: SYNC_MS });
  await expect.poll(() => storedTripIds(page)).not.toContain("doomed");

  // Kept: a trip at P asks nothing.
  const atP = tripOf("at-p", "At P", [{ place: { ...p, id: "p-at" }, hhmm: "14:00" }]);
  await keepTrip(page, atP);
  await openByAddress(page, "at-p", "At P");
  await expectNoMoreAsks(page, 0);
  await backToTrips(page).click();

  // Gone with the copy: Q, which only the copy asked about, is asked about again; P, which
  // "At P" holds now, is not.
  await bin(page, "Doomed walk (copy)");
  await deleteNow(page, "Doomed walk (copy)");
  await expect(row(page, "Doomed walk (copy)")).toHaveCount(0);
  await keepTrip(page, later);
  await openByAddress(page, "later", "Later walk");
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [q])).toBe(true);
});
