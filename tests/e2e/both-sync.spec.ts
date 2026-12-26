import { expect, test, type Page } from "@playwright/test";
import { goOffline } from "./map-helpers";
import { askToBinFromRow, askToDeleteNow, binEntry, binLink, newTripHeading, openBin, pressButton } from "./recently-deleted-shared";
import { accountButton, ana, answerNext, dot, guardGoogle, openPanel, panel, prepares, signOutButton, tapToSync } from "./sign-in-shared";
import {
  attachDrive, binFromRow, bo, closePanel, driveForGoodWords, driveMoveWords, expectInDrive, expectSynced, question, secondDevice, sharedDrive, signInAndSync, signInAs, SYNC_MS, syncedWords,
} from "./sync-shared";
import { backToTrips, kyoto, lisbon, listHeading, row, seed, taipei } from "./trip-list-shared";

// Drive sync on the web, what a user sees at either size: spec/features/sync.md, "Signing in",
// "Sync status", "Failure"; the plan for PR 3b, whose words are settled. The account panel in each
// state, the dot's state, the another-account question and the new-trip form's link, with a
// screenshot of each. The behaviour behind them is in one-sync.spec.ts, the run in
// tests/sync-run.test.ts, the states and words in src/domain/account.test.ts and
// src/ui/account-words.test.ts. Drive is a fake shared through `window.drive` (sync-shared.ts).
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

test("uploads the device's trips at the first sign-in and says when it synced", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);

  await expectInDrive(shared, "kyoto/trip.json");
  expect(shared.drive.paths()).toEqual(expect.arrayContaining(["kyoto/trip.json", "taipei/trip.json", ...Object.keys(kyoto.photos ?? {}).map((n) => `kyoto/photos/${n}`)]));
  await expect(panel(page)).toContainText(ana);
  await expect(signOutButton(page)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "sync-synced.png");
});

test("counts the trips synced so far while a sync runs", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei, lisbon });
  shared.hold();
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText(/Syncing \d+ of 3/);
  await expect(dot(page)).toHaveAttribute("data-status", "syncing");
  await shot(page, "sync-syncing.png");

  shared.release();
  await expectSynced(page);
});

test("says Pending while offline with trips changed on this device", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);

  await goOffline(page, context);
  shared.drive.fail("offline");
  await binFromRow(page, "Taipei day");
  await openPanel(page);
  await expect(panel(page)).toContainText("Pending: offline, 1 trip changed on this device", { timeout: SYNC_MS });
  await expect(dot(page)).toHaveAttribute("data-status", "pending");
  await shot(page, "sync-pending.png");

  // "Sync resumes by itself."
  shared.drive.heal();
  await context.setOffline(false);
  await expectSynced(page);
  await expectInDrive(shared, "taipei/deleted.json");
});

test("says Drive is full, with Manage storage opening Google's storage page", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  shared.drive.fail("quota");
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Drive is full", { timeout: SYNC_MS });
  const manage = panel(page).getByRole("link", { name: "Manage storage" });
  await expect(manage).toBeVisible();
  await expect(manage).toHaveAttribute("href", "https://one.google.com/storage");
  await expect(dot(page)).toHaveAttribute("data-status", "failed");
  // Never a notice over the screen, never blocking ("Failure").
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "sync-drive-full.png");
});

test("says Drive didn't answer, with Try again, which syncs", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto });
  shared.drive.fail("server");
  await signInAs(page, ana);
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Drive didn't answer", { timeout: SYNC_MS });
  await expect(dot(page)).toHaveAttribute("data-status", "failed");
  await shot(page, "sync-failed.png");

  shared.drive.heal();
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expectSynced(page);
  await expectInDrive(shared, "kyoto/trip.json");
});

// spec/features/sync.md, "Renewing in a browser": "When it has run out and there is something to
// sync, the status is 'Tap to sync': a tap renews it ... It is routine, not a fault." A reload is the
// same as a token run out.
test("offers Tap to sync once the token ran out with a trip changed, and syncs on the tap", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await page.reload();
  await expect(listHeading(page)).toBeVisible();
  await binFromRow(page, "Taipei day");

  await openPanel(page);
  await expect(panel(page)).toContainText("1 trip changed on this device");
  await expect(tapToSync(page)).toBeVisible();
  await expect(dot(page)).toHaveAttribute("data-status", "tap-to-sync");
  await shot(page, "sync-tap-to-sync.png");

  await answerNext(page, { kind: "granted", email: ana });
  await tapToSync(page).click();
  await expectSynced(page);
  await expectInDrive(shared, "taipei/deleted.json");
});

// "'Sign-in expired' is only for when Google refuses."
test("says Sign-in expired when Google refuses the renewal", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await page.reload();
  await binFromRow(page, "Taipei day");
  await openPanel(page);
  await answerNext(page, { kind: "refused", reason: "access revoked (test)" });
  await tapToSync(page).click();

  await expect(panel(page)).toContainText("Sign-in expired");
  await expect(panel(page).getByRole("button", { name: "Sign in again" })).toBeVisible();
  await expect(dot(page)).toHaveAttribute("data-status", "sign-in-expired");
  await shot(page, "sync-sign-in-expired.png");
});

// spec/features/sync.md, "Signing in": "Signing in with another account than the one the device last
// synced with never moves the device's trips into it silently."
test("asks before uploading the device's trips to another account", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei, lisbon });
  await signInAndSync(page, ana);
  await signOutButton(page).click();
  await closePanel(page);

  shared.use(bo);
  await signInAs(page, bo);
  const asked = question(page);
  await expect(asked).toBeVisible();
  await expect(asked).toContainText(`Upload the 3 trips on this device to ${bo}?`);
  await expect(asked.getByRole("button", { name: "Upload", exact: true })).toBeVisible();
  await expect(asked.getByRole("button", { name: "Keep on this device", exact: true })).toBeVisible();
  await expect(asked.getByRole("button", { name: "Not now", exact: true })).toBeVisible();
  await shot(page, "sync-another-account.png");

  // Closed without an answer, it is asked again when the panel opens.
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
  await openPanel(page);
  await expect(asked).toContainText(`Upload the 3 trips on this device to ${bo}?`);
});

test("says how many trips are kept on this device only after keeping them from another account", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await signOutButton(page).click();
  await closePanel(page);

  shared.use(bo);
  await signInAs(page, bo);
  await question(page).getByRole("button", { name: "Keep on this device", exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await expectSynced(page);
  await expect(panel(page)).toContainText("2 trips kept on this device only");
  await expect(panel(page)).toContainText(syncedWords);
  await shot(page, "sync-kept-on-device.png");
});

// spec/features/trips.md, "Creating a trip": "On a device with no trip, the form also has a 'Sign in
// with Google' link"; spec/features/sync.md, "Signing in": "Signing in there pulls every trip and
// opens the trip list."
test("offers sign-in on the new-trip form of a device with no trip, and opens the list with the account's trips", async ({ browser, context, page }) => {
  const shared = sharedDrive();
  // The account's trips, from another device.
  const other = await secondDevice(browser, shared);
  await seed(other, { kyoto, taipei });
  await signInAndSync(other, ana);
  await expectInDrive(shared, "taipei/trip.json");
  await other.context().close();

  await attachDrive(context, shared);
  await page.goto("/");
  await expect(newTripHeading(page)).toBeVisible();
  const link = page.getByRole("link", { name: "Sign in with Google" }).or(page.getByRole("button", { name: "Sign in with Google" }));
  await expect(link).toBeVisible();
  await expect(binLink(page)).toHaveCount(0);
  await shot(page, "sync-new-trip-sign-in.png");
  // Nothing goes to Google before the user reaches for signing in.
  expect(await prepares(page)).toBe(0);
  await link.hover();
  await expect.poll(() => prepares(page)).toBeGreaterThan(0);

  await answerNext(page, { kind: "granted", email: ana });
  await link.click();
  await expect(listHeading(page)).toBeVisible({ timeout: SYNC_MS });
  await expect(row(page, "Kyoto weekend")).toBeVisible({ timeout: SYNC_MS });
  await expect(row(page, "Taipei day")).toBeVisible();
  await expect.poll(async () => (await accountButton(page).innerText()).trim()).toBe("A");
});

test("has the account button on the new-trip form once signed in, when there is still no trip", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await page.goto("/");
  await answerNext(page, { kind: "granted", email: ana });
  await page.getByRole("button", { name: "Sign in with Google" }).click();

  await expect.poll(async () => (await accountButton(page).innerText()).trim()).toBe("A");
  await expect(newTripHeading(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toHaveCount(0);
  await openPanel(page);
  await expect(panel(page)).toContainText(ana);
  await expect(signOutButton(page)).toBeVisible();
  const open = await panel(page).boundingBox();
  const onForm = await accountButton(page).boundingBox();
  if (!open || !onForm) throw new Error("not drawn");
  expect(open.x).toBeGreaterThanOrEqual(0);
  await shot(page, "sync-new-trip-signed-in.png");

  // At the screen's top right, where it is on the trip list, not above the centred form.
  await closePanel(page);
  await page.getByLabel("Name", { exact: true }).fill("Hokkaido");
  await page.getByRole("button", { name: "Create trip" }).click();
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();
  const onList = await accountButton(page).boundingBox();
  if (!onList) throw new Error("not drawn");
  expect(onForm.y).toBeLessThanOrEqual(48);
  expect(Math.abs(onForm.y - onList.y)).toBeLessThanOrEqual(4);
  expect(Math.abs(onForm.x - onList.x)).toBeLessThanOrEqual(1);
});

// spec/features/sync.md, "Deleting a trip", "The confirms": once the device has synced, Delete trip
// and Delete now speak of Google Drive and the other devices.
test("speaks of Google Drive in the delete confirms once the device has synced", async ({ context, page }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await seed(page, { kyoto, taipei });
  await signInAndSync(page, ana);
  await closePanel(page);

  const move = await askToBinFromRow(page, "Taipei day");
  await expect(move).toContainText(driveMoveWords);
  await shot(page, "sync-delete-confirm.png");
  await pressButton(move, "Delete");
  await expect(row(page, "Taipei day")).toHaveCount(0);
  await expectInDrive(shared, "taipei/deleted.json");

  await openBin(page);
  const forGood = await askToDeleteNow(binEntry(page, "Taipei day"));
  await expect(forGood).toContainText(driveForGoodWords);
  await shot(page, "sync-delete-now-confirm.png");
});
