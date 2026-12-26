import { expect, test, type Page } from "@playwright/test";
import { chooseImport, fixturePaths } from "./import-helpers";
import { goOffline } from "./map-helpers";
import {
  askToBinFromRow, askToDeleteNow, binEntry, binRow, deletedFile, forGoodWords, keptFile, moveWords, openBin, pressButton,
} from "./recently-deleted-shared";
import { openEdit } from "./edit-helpers";
import { openRename } from "./rename-trip-shared";
import { ana, answerNext, dot, guardGoogle, openPanel, panel, signOutButton, tapToSync } from "./sign-in-shared";
import {
  attachDrive, binFromRow, bo, closePanel, driveForGoodWords, driveMoveWords, driveTrip, expectInDrive, expectNotInDrive, expectSynced, question, secondDevice,
  sharedDrive, signInAndSync, signInAs, SYNC_MS, syncedWords, syncNow, type SharedDrive,
} from "./sync-shared";
import { backToTrips, filesUnder, kyoto, kyotoJson, kyotoPhotos, lisbon, listHeading, openFromList, row, seed, storedJson, taipei, tripHeading } from "./trip-list-shared";

// Drive sync on the web, the behaviour the same at either size: spec/features/sync.md ("Overview",
// "Signing in", "Sync status", "What is stored in Drive", "Conflicts", "Failure", "Deleting a
// trip"), spec/features/trips.md ("Creating a trip", "Deleting a trip"), and the plan for PR 3b.
// Two browser contexts on one shared fake Drive are two devices of one account (sync-shared.ts says
// how the app is wired for it). The panel's look in each state is in both-sync.spec.ts; the run's
// rules over every case are in tests/sync-run.test.ts and tests/sync-converge.test.ts.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

const seoul = { json: { schemaVersion: 1, trip: { id: "seoul", name: "Seoul", homeZone: "Asia/Seoul" }, places: [], logs: [], photos: [] } };
const busan = { json: { schemaVersion: 1, trip: { id: "busan", name: "Busan", homeZone: "Asia/Seoul" }, places: [], logs: [], photos: [] } };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Puts a trip into an account's Drive as that account's other device left it. */
function putTrip(shared: SharedDrive, email: string, trip: { json: { trip: { id: string } } }) {
  shared.of(email).put(`${trip.json.trip.id}/trip.json`, JSON.stringify(trip.json, null, 2));
}

/** Syncs `page` again and again, as the device would by itself, until `check` holds. */
const untilSynced = (page: Page, check: () => Promise<unknown>) =>
  expect.poll(async () => {
    await syncNow(page);
    return check();
  }, { timeout: SYNC_MS, intervals: [500, 1000, 2000] });

const rowCount = (page: Page, name: string) => () => row(page, name).count();

/** Device a holds Kyoto (two photos) and Taipei, signed in and synced; device b has pulled them. */
async function twoDevices(page: Page, browser: import("@playwright/test").Browser, shared: SharedDrive) {
  await attachDrive(page.context(), shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  const b = await secondDevice(browser, shared);
  await b.goto("/");
  await answerNext(b, { kind: "granted", email: ana });
  await b.getByRole("link", { name: "Sign in with Google" }).or(b.getByRole("button", { name: "Sign in with Google" })).click();
  await expect(row(b, "Taipei day")).toBeVisible({ timeout: SYNC_MS });
  return b;
}

async function newTripFromList(page: Page, name: string) {
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, name)).toBeVisible();
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
}

// ---- Between devices.

test("brings a trip made on one device to the other at its next sync", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await newTripFromList(page, "Hokkaido");
  await untilSynced(b, rowCount(b, "Hokkaido")).toBe(1);
  await b.context().close();
});

// spec/features/sync.md, "Conflicts": "Two devices adding different logs to the same trip both keep their logs."
test("keeps the photos two devices imported into one trip while apart", async ({ page, browser }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await seed(page, { lisbon });
  await signInAndSync(page, ana);
  await closePanel(page);
  const b = await secondDevice(browser, shared);
  await b.goto("/");
  await answerNext(b, { kind: "granted", email: ana });
  await b.getByRole("link", { name: "Sign in with Google" }).or(b.getByRole("button", { name: "Sign in with Google" })).click();
  await expect(row(b, "Lisbon")).toBeVisible({ timeout: SYNC_MS });

  // Opened while still online, so the map's worker loads and going offline later can wait for it.
  await openFromList(page, "Lisbon");
  await openFromList(b, "Lisbon");
  await goOffline(page, page.context());
  await goOffline(b, b.context());
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await expect.poll(async () => ((await storedJson(page, "lisbon")).photos as unknown[]).length).toBe(1);
  await chooseImport(b, fixturePaths(["gps-no-zone.jpg"]));
  await expect.poll(async () => ((await storedJson(b, "lisbon")).photos as unknown[]).length).toBe(1);

  await page.context().setOffline(false);
  await expect.poll(async () => (await driveTrip(shared, "lisbon"))?.photos.length, { timeout: SYNC_MS }).toBe(1);
  await b.context().setOffline(false);
  await expect.poll(async () => (await driveTrip(shared, "lisbon"))?.photos.length, { timeout: SYNC_MS }).toBe(2);
  await untilSynced(page, async () => ((await storedJson(page, "lisbon")).photos as unknown[]).length).toBe(2);
  // Both photos' copies are on both devices.
  for (const device of [page, b]) expect(Object.keys(await filesUnder(device, "lisbon")).filter((p) => p.startsWith("lisbon/photos/"))).toHaveLength(2);
  await b.context().close();
});

// The plan, rev 2 item 13: "An open trip shows what the run wrote when the run ends, as after any save."
test("shows in a trip open here what another device changed in it, once the sync ends", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await openFromList(b, "Kyoto weekend");

  await openFromList(page, "Kyoto weekend");
  const rename = await openRename(page);
  await rename.getByLabel("Name", { exact: true }).fill("Kyoto in autumn");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await driveTrip(shared, "kyoto"))?.trip.name, { timeout: SYNC_MS }).toBe("Kyoto in autumn");

  await untilSynced(b, () => tripHeading(b, "Kyoto in autumn").count()).toBe(1);
  await b.context().close();
});

// spec/features/sync.md, "Deleting a trip": "It stays there for 30 days, synced, so it shows in
// Recently deleted on every device. Restoring it brings it back on every device."
test("moves a trip deleted on one device to Recently deleted on the other, and brings it back when restored there", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await binFromRow(page, "Taipei day");
  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);
  await expect(binRow(b, 1)).toBeVisible();

  await openBin(b);
  await pressButton(binEntry(b, "Taipei day"), "Restore");
  await untilSynced(page, rowCount(page, "Taipei day")).toBe(1);
  await expect(binRow(page)).toHaveCount(0);
  await b.context().close();
});

test("removes from the other device a trip deleted for good, leaving its record in Drive", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await binFromRow(page, "Taipei day");
  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);

  await openBin(page);
  const confirm = await askToDeleteNow(binEntry(page, "Taipei day"));
  await expect(confirm).toContainText(driveForGoodWords);
  await pressButton(confirm, "Delete now");
  await expectInDrive(shared, "removed/taipei.json");
  await expectNotInDrive(shared, "taipei/");

  await untilSynced(b, () => binRow(b).count()).toBe(0);
  await expect(row(b, "Taipei day")).toHaveCount(0);
  await b.context().close();
});

// spec/features/sync.md, "Signing in": "Signing in on a new device pulls everything"; "A device's first
// sign-in ... uploads the trips already on the device, with no question"; "Trips made apart are
// never merged."
// The user's decision: a trip already in Recently deleted at the first sign-in is not uploaded; it
// stays on that device, keeps its countdown, and uploads once restored while signed in.
test("uploads a device's own trips with no question at its first sign-in, leaving Recently deleted on the device, pulls the account's, and keeps trips made apart as two", async ({ page, browser }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);

  const b = await secondDevice(browser, shared);
  const ownKyoto = { json: { ...kyotoJson, trip: { ...kyotoJson.trip, id: "kyoto-b" } }, photos: kyotoPhotos };
  await seed(b, { "kyoto-b": ownKyoto, lisbon });
  await binFromRow(b, "Lisbon");
  await signInAs(b, ana);
  await expect(question(b)).toHaveCount(0);
  await expectSynced(b);
  await closePanel(b);

  await expect(row(b, "Kyoto weekend")).toHaveCount(2);
  await expect(row(b, "Taipei day")).toHaveCount(1);
  await expect(binRow(b, 1)).toBeVisible();
  expect(shared.drive.paths()).toContain("kyoto-b/trip.json");
  expect(shared.drive.paths().filter((p) => p.startsWith("lisbon/"))).toEqual([]);
  // Nothing waits to sync for it, other devices never see it, and its countdown is kept.
  await openPanel(b);
  await expect(panel(b)).toContainText(syncedWords);
  await closePanel(b);
  await untilSynced(page, rowCount(page, "Kyoto weekend")).toBe(2);
  await expect(binRow(page)).toHaveCount(0);
  await openBin(b);
  await expect(binEntry(b, "Lisbon")).toContainText("30 days left");

  // Restored while signed in, it uploads like any other trip.
  await pressButton(binEntry(b, "Lisbon"), "Restore");
  await expectInDrive(shared, "lisbon/trip.json");
  await b.context().close();
});

// ---- The confirms (spec/features/sync.md, "Deleting a trip", "The confirms"; the PM: the words key
// on "has synced to an account", not on being signed in).

test("speaks of every device and Google Drive in the delete confirms once the device has synced, signed out too", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);

  const ask = await askToBinFromRow(page, "Kyoto weekend");
  await expect(ask).toContainText(driveMoveWords);
  await expect(ask).not.toContainText(moveWords);
  await pressButton(ask, "Delete");
  await openBin(page);
  const forGood = await askToDeleteNow(binEntry(page, "Kyoto weekend"));
  await expect(forGood).toContainText(driveForGoodWords);
  await expect(forGood).not.toContainText(forGoodWords);
  await pressButton(forGood, "Cancel");
  await backToTrips(page).click();

  await openPanel(page);
  await signOutButton(page).click();
  await closePanel(page);
  await expect(await askToBinFromRow(page, "Taipei day")).toContainText(driveMoveWords);
});

test("speaks of every device and Google Drive on a second device that has only pulled", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await binFromRow(page, "Taipei day");
  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);
  await openBin(b);
  const forGood = await askToDeleteNow(binEntry(b, "Taipei day"));
  await expect(forGood).toContainText(driveForGoodWords);
  await expect(forGood).not.toContainText(forGoodWords);
  await b.context().close();
});

test("speaks of this device alone in the confirms while signed in but never synced", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  shared.drive.fail("server");
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Drive didn't answer", { timeout: SYNC_MS });
  await closePanel(page);
  await expect(await askToBinFromRow(page, "Kyoto weekend")).toContainText(moveWords);
});

test("speaks of this device alone in Delete now for a trip never uploaded, on a device that has synced", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await binFromRow(page, "Taipei day");
  await signInAndSync(page, ana);
  await closePanel(page);

  await openBin(page);
  const forGood = await askToDeleteNow(binEntry(page, "Taipei day"));
  await expect(forGood).toContainText(forGoodWords);
  await expect(forGood).not.toContainText(driveForGoodWords);
  await pressButton(forGood, "Cancel");
  await backToTrips(page).click();
  // A listed trip uploads at the next sync, so its delete still speaks of everywhere.
  await expect(await askToBinFromRow(page, "Kyoto weekend")).toContainText(driveMoveWords);
});

// ---- Deleting while signed out (spec/features/sync.md, "Deleting a trip", "Signed out after syncing").

test("deletes from Drive and the other device, at the next sign-in, a trip deleted while signed out", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await openPanel(page);
  await signOutButton(page).click();
  await closePanel(page);
  await binFromRow(page, "Taipei day");
  await page.waitForTimeout(1000);
  expect(shared.drive.paths()).not.toContain("taipei/deleted.json");

  await signInAs(page, ana);
  await expect(question(page)).toHaveCount(0);
  await expectInDrive(shared, "taipei/deleted.json");
  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);
  await expect(binRow(b, 1)).toBeVisible();
  await b.context().close();
});

test("removes for good from Drive and the other device, at the next sign-in, a trip Deleted now while signed out", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  await openPanel(page);
  await signOutButton(page).click();
  await closePanel(page);
  await binFromRow(page, "Taipei day");
  await openBin(page);
  await pressButton(await askToDeleteNow(binEntry(page, "Taipei day")), "Delete now");
  // The emptied screen goes back to the list, which holds the other trip.
  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Kyoto weekend")).toHaveCount(1);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();

  await signInAs(page, ana);
  await expectInDrive(shared, "removed/taipei.json");
  await expectNotInDrive(shared, "taipei/");
  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);
  await expect(binRow(b)).toHaveCount(0);
  await b.context().close();
});

// spec/features/sync.md, "Deleting a trip", "After 30 days": the first signed-in device to sync after
// the 30 days removes it from Drive, and the others remove their copy at their next sync.
test("removes a trip 30 days in Recently deleted from Drive and from every device", async ({ page, browser }) => {
  const shared = sharedDrive();
  const b = await twoDevices(page, browser, shared);
  // Another device of the account deleted Taipei 31 days ago.
  shared.drive.put("taipei/deleted.json", deletedFile(daysAgo(31)));

  const c = await secondDevice(browser, shared);
  await c.goto("/");
  await answerNext(c, { kind: "granted", email: ana });
  await c.getByRole("link", { name: "Sign in with Google" }).or(c.getByRole("button", { name: "Sign in with Google" })).click();
  await expect(row(c, "Kyoto weekend")).toBeVisible({ timeout: SYNC_MS });
  await expectInDrive(shared, "removed/taipei.json");
  await expectNotInDrive(shared, "taipei/");
  await expect(row(c, "Taipei day")).toHaveCount(0);
  await expect(binRow(c)).toHaveCount(0);

  await untilSynced(b, rowCount(b, "Taipei day")).toBe(0);
  await expect(binRow(b)).toHaveCount(0);
  await untilSynced(page, rowCount(page, "Taipei day")).toBe(0);
  await b.context().close();
  await c.context().close();
});

// ---- When sync runs, and what it says.

test("syncs a change a few seconds after it is saved, with nothing else to start it", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  await binFromRow(page, "Taipei day");
  await expectInDrive(shared, "taipei/deleted.json");
});

// The plan, rev 2 item 9: the time of the last sync is kept, so a reload with nothing waiting still reads it.
test("reads the same Synced at time after a reload with nothing waiting", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  await signInAndSync(page, ana);
  const before = /Synced at \d{2}:\d{2}/.exec(await panel(page).innerText())?.[0];
  await page.reload();
  await openPanel(page);
  await expect(panel(page)).toContainText(before ?? "Synced at");
  await expect(dot(page)).toHaveAttribute("data-status", "synced");
  await expect(tapToSync(page)).toHaveCount(0);
});

// The plan: "Offline with nothing waiting → 'Synced at …'."
test("reads Synced at while offline with nothing waiting", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  await signInAndSync(page, ana);
  await goOffline(page, context);
  shared.drive.fail("offline");
  await closePanel(page);
  await openPanel(page);
  await expect(panel(page)).toContainText(syncedWords);
  await expect(panel(page)).not.toContainText("Pending");
  await expect(dot(page)).toHaveAttribute("data-status", "synced");
});

// The plan, rev 2 item 8: "401 with a live token → the token counts as run out (Tap to sync if something waits)".
test("offers Tap to sync when Drive refuses a token that should still last, with a trip waiting", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  shared.drive.fail("unauthorized");
  await binFromRow(page, "Taipei day");
  await openPanel(page);
  await expect(tapToSync(page)).toBeVisible({ timeout: SYNC_MS });
  await expect(panel(page)).toContainText("1 trip changed on this device");
  // Routine, not a fault: no notice.
  await expect(page.getByRole("alert")).toHaveCount(0);

  shared.drive.heal();
  await answerNext(page, { kind: "granted", email: ana });
  await tapToSync(page).click();
  await expectSynced(page);
  await expectInDrive(shared, "taipei/deleted.json");
});

// spec/features/sync.md, "Failure": "Drive quota or permission errors are shown as such, with the
// action the user can take"; the plan: 403 without Drive access is not "Sign-in expired".
test("says Google didn't give access to Drive, offering Sign in again", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  shared.drive.fail("forbidden");
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Google didn't give access to Drive", { timeout: SYNC_MS });
  await expect(panel(page).getByRole("button", { name: "Sign in again" })).toBeVisible();
  await expect(panel(page)).not.toContainText("Sign-in expired");
});

// The plan, rev 2 item 1: a trip whose copy cannot be read is skipped, nothing written on either
// side; the others sync; the status says "Couldn't sync 1 trip: <reason>" with "Try again".
test("says it couldn't sync a trip whose copy in Drive cannot be read, leaves that copy, and syncs the others", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  shared.drive.put("kyoto/trip.json", "{broken by hand");
  await binFromRow(page, "Kyoto weekend");
  await binFromRow(page, "Taipei day");

  await expectInDrive(shared, "taipei/deleted.json");
  await openPanel(page);
  await expect(panel(page)).toContainText(/Couldn't sync 1 trip: \S/, { timeout: SYNC_MS });
  await expect(panel(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(dot(page)).toHaveAttribute("data-status", "failed");
  expect(await shared.drive.read("kyoto/trip.json")?.text()).toBe("{broken by hand");
  expect(shared.drive.paths()).not.toContain("kyoto/deleted.json");
});

// spec/features/sync.md, "Failure": "A sync that fails leaves the local copy untouched and tries again later."
test("leaves the device's trips untouched when a sync fails partway, and syncs on Try again", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  // Drive changed by another device, and a change here: the run reads, then fails writing.
  shared.drive.put("taipei/deleted.json", deletedFile(daysAgo(1)));
  shared.drive.fail("server", { op: "writeRecord" });
  shared.drive.fail("server", { op: "writeDeleted" });
  await openFromList(page, "Kyoto weekend");
  const rename = await openRename(page);
  await rename.getByLabel("Name", { exact: true }).fill("Kyoto in autumn");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await backToTrips(page).click();
  const kyotoFiles = await filesUnder(page, "kyoto");
  const taipeiFiles = await filesUnder(page, "taipei");

  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Drive didn't answer", { timeout: SYNC_MS });
  expect(await filesUnder(page, "kyoto")).toEqual(kyotoFiles);
  expect(await filesUnder(page, "taipei")).toEqual(taipeiFiles);
  await expect(row(page, "Taipei day")).toHaveCount(1);
  expect((await driveTrip(shared, "kyoto"))?.trip.name).toBe("Kyoto weekend");

  shared.drive.heal();
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expectSynced(page);
  expect((await driveTrip(shared, "kyoto"))?.trip.name).toBe("Kyoto in autumn");
  await closePanel(page);
  await expect(row(page, "Taipei day")).toHaveCount(0);
});

// spec/trip-format.md, "Where the folders live": the kept location history never leaves the device.
test("never uploads a trip's kept location history", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei }, keptFile("kyoto"));
  await signInAndSync(page, ana);
  await expectInDrive(shared, "taipei/trip.json");
  expect(shared.drive.paths().filter((p) => !p.startsWith("kyoto/") && !p.startsWith("taipei/"))).toEqual([]);
  expect(shared.drive.paths().filter((p) => /history/i.test(p))).toEqual([]);
});

// spec/features/sync.md, "Signing in": "Signing out stops sync"; the plan: the run writes nothing more.
test("stops a sync partway when the user signs out, writing nothing more to Drive", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei, lisbon });
  shared.hold();
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText(/Syncing \d+ of 3/);
  await expect.poll(() => shared.waiting()).toBeGreaterThan(0);
  await signOutButton(page).click();
  const inFlight = shared.waiting();
  const before = shared.drive.calls.length;
  shared.release();
  await page.waitForTimeout(3000);
  const writes = shared.drive.calls.slice(before).filter((c) => /^(write|remove|rename)/.test(c));
  expect(writes.length).toBeLessThanOrEqual(inFlight);
  expect(shared.drive.calls.length - before).toBeLessThanOrEqual(inFlight);
});

// ---- Another account (spec/features/sync.md, "Signing in"; the plan, rev 2 items 4 and 12).

/** A device that synced Kyoto and Taipei with ana and signed out; bo's Drive holds Seoul and Busan. */
async function syncedWithAnaThenSignedOut(page: Page, shared: SharedDrive) {
  await attachDrive(page.context(), shared);
  putTrip(shared, bo, seoul);
  putTrip(shared, bo, busan);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await signOutButton(page).click();
  await closePanel(page);
  shared.use(bo);
}

test("uploads nothing to another account until asked, asking again after a reload and after Not now, and Upload can still be chosen later", async ({ page }) => {
  const shared = sharedDrive();
  await syncedWithAnaThenSignedOut(page, shared);
  await signInAs(page, bo);
  await expect(question(page)).toContainText(`Upload the 2 trips on this device to ${bo}?`);
  await page.waitForTimeout(1000);
  expect(shared.of(bo).paths().sort()).toEqual(["busan/trip.json", "seoul/trip.json"]);
  await expect(row(page, "Seoul")).toHaveCount(0);

  // Pending in the device's sync state, it is asked again whenever the list opens.
  await page.reload();
  await expect(question(page)).toContainText(`Upload the 2 trips on this device to ${bo}?`);
  await page.goto("/?trip=kyoto");
  await page.goto("/");
  await expect(question(page)).toBeVisible();

  // Put off, nothing syncs and nothing waits for it, and the panel asks again.
  await question(page).getByRole("button", { name: "Not now", exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await openPanel(page);
  await expect(question(page)).toContainText(`Upload the 2 trips on this device to ${bo}?`);

  expect(shared.of(bo).paths().sort()).toEqual(["busan/trip.json", "seoul/trip.json"]);

  // Put off is not refused: Upload can still be chosen later, from the panel. The reload above
  // forgot the token, so the upload then waits for the tap that renews it.
  await question(page).getByRole("button", { name: "Upload", exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await openPanel(page);
  await answerNext(page, { kind: "granted", email: bo });
  await tapToSync(page).click();
  await expectSynced(page);
  expect(shared.of(bo).paths()).toEqual(expect.arrayContaining(["kyoto/trip.json", "taipei/trip.json", "seoul/trip.json", "busan/trip.json"]));
});

test("uploads the device's trips to the new account on Upload, and pulls its trips beside them", async ({ page }) => {
  const shared = sharedDrive();
  await syncedWithAnaThenSignedOut(page, shared);
  await signInAs(page, bo);
  await question(page).getByRole("button", { name: "Upload", exact: true }).click();
  await expectSynced(page);
  await expect(panel(page)).not.toContainText("kept on this device only");
  expect(shared.of(bo).paths()).toEqual(expect.arrayContaining(["kyoto/trip.json", "taipei/trip.json", "seoul/trip.json", "busan/trip.json"]));
  await closePanel(page);
  for (const name of ["Kyoto weekend", "Taipei day", "Seoul", "Busan"]) await expect(row(page, name)).toHaveCount(1);
});

test("keeps the device's trips off the new account on Keep, pulls its trips beside them, and syncs them again with the first account", async ({ page }) => {
  const shared = sharedDrive();
  await syncedWithAnaThenSignedOut(page, shared);
  await signInAs(page, bo);
  await question(page).getByRole("button", { name: "Keep on this device", exact: true }).click();
  await expectSynced(page);
  await expect(panel(page)).toContainText("2 trips kept on this device only");
  await closePanel(page);
  await expect(row(page, "Seoul")).toHaveCount(1);
  await expect(row(page, "Busan")).toHaveCount(1);
  expect(shared.of(bo).paths().sort()).toEqual(["busan/trip.json", "seoul/trip.json"]);

  // A change to a kept trip waits for its own account.
  await binFromRow(page, "Taipei day");
  await page.waitForTimeout(1000);
  await openPanel(page);
  await expect(panel(page)).toContainText(syncedWords);
  // Taipei is in Recently deleted now, so only Kyoto is a trip kept here.
  await expect(panel(page)).toContainText("1 trip kept on this device only");
  expect(shared.of(bo).paths().sort()).toEqual(["busan/trip.json", "seoul/trip.json"]);

  await signOutButton(page).click();
  await closePanel(page);
  shared.use(ana);
  await signInAs(page, ana);
  await expect(question(page)).toContainText(`Upload the 2 trips on this device to ${ana}?`);
  await question(page).getByRole("button", { name: "Keep on this device", exact: true }).click();
  await expectInDrive(shared, "taipei/deleted.json");
  expect(shared.of(ana).paths().filter((p) => p.startsWith("seoul/") || p.startsWith("busan/"))).toEqual([]);
  await expect(panel(page)).toContainText("2 trips kept on this device only");
});

// The plan, rev 2 item 12: '"Sign in again" with another account leads to it.'
test("asks about the device's trips when Sign in again comes back with another account", async ({ page }) => {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await page.reload();
  await binFromRow(page, "Taipei day");
  await openPanel(page);
  await answerNext(page, { kind: "refused", reason: "access revoked (test)" });
  await tapToSync(page).click();
  await expect(panel(page)).toContainText("Sign-in expired");

  shared.use(bo);
  await answerNext(page, { kind: "granted", email: bo });
  await panel(page).getByRole("button", { name: "Sign in again" }).click();
  // Taipei, in Recently deleted and never uploaded to bo, is not among them.
  await expect(question(page)).toContainText(`Upload the 1 trip on this device to ${bo}?`);
  expect(shared.of(bo).paths()).toEqual([]);
});

// The plan, rev 2 item 13: a trip with an edit form open is skipped, and synced by a later run.
test("leaves a trip alone while a log's edit form is open, and syncs it on a later run", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);
  await openFromList(page, "Kyoto weekend");
  const form = await openEdit(page, "gold", "Note");

  // Another device renamed both trips. Taipei comes after Kyoto in a run.
  const rename = (json: { trip: { name: string } }, name: string) =>
    JSON.stringify({ ...json, trip: { ...json.trip, name, changedAt: new Date().toISOString() } }, null, 2);
  shared.drive.put("kyoto/trip.json", rename(kyotoJson, "Kyoto elsewhere"));
  shared.drive.put("taipei/trip.json", rename(taipei.json as { trip: { name: string } }, "Taipei elsewhere"));
  const tripName = async (id: string) => ((await storedJson(page, id)).trip as { name: string }).name;
  await untilSynced(page, () => tripName("taipei")).toBe("Taipei elsewhere");
  expect(await tripName("kyoto")).toBe("Kyoto weekend");

  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await untilSynced(page, () => tripName("kyoto")).toBe("Kyoto elsewhere");
  await expect(tripHeading(page, "Kyoto elsewhere")).toBeVisible();
});

// spec/features/sync.md, "Failure": a trip saved by a newer version offers the app-update check.
test("asks for a new version of the app on Check for update", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  shared.drive.put("later/trip.json", JSON.stringify({ schemaVersion: 99, trip: { id: "later", name: "Later" } }));
  await seed(page, { kyoto });
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync 1 trip: saved by a newer version of the app", { timeout: SYNC_MS });

  const checks = () => page.evaluate(() => (window as { updateChecks?: number }).updateChecks ?? 0);
  const before = await checks();
  await panel(page).getByRole("button", { name: "Check for update" }).click();
  expect(await checks()).toBe(before + 1);
});
