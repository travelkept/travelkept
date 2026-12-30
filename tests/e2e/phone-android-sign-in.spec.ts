import { expect, test, type Page } from "@playwright/test";
import { expectSheet } from "./account-layout-shared";
import { answerSignIn, routeTokenInfo, runInApp, signInMessages } from "./android-helpers";
import { goOffline } from "./map-helpers";
import { closeSheetIfOpen, sheetButton } from "./share-helpers";
import { attachDrive, expectSynced, sharedDrive, SYNC_MS, syncNow } from "./sync-shared";
import {
  accountButton, ana, answerUpload, dot, expectSignedIn, expectSignedOut, guardGoogle, keptValues, notice, openList, openPanel, panel,
  signInButton, signOutButton, tripName,
} from "./sign-in-shared";

// Google sign-in inside the Android app: spec/features/sync.md, "Signing in" ("In the Android
// app", "Where sign-in cannot work, it is not offered", "What the app asks for"); spec/platform.md,
// "The Android app" ("Google sign-in for Drive"); spec/drive-spike.md, "Sign-in in the Android
// app". Google refuses its web sign-in in the app's embedded page, so the page asks the app's
// bridge for a token (android-helpers.ts plays the app), and reads the email, lifetime and scopes
// from Google's tokeninfo endpoint, which routeTokenInfo plays. It looks and behaves as on the web.
// The app exists on Android phones only, so this runs at phone size.
//
// What the screens are expected to offer, beyond sign-in-shared.ts: in an app installed before
// sign-in existed, the account panel says "To sign in, install the latest app" with a link to the
// app's download, and has no "Sign in with Google".
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
const token = "ya29.app-token";
const appdata = "https://www.googleapis.com/auth/drive.appdata";
const driveFile = "https://www.googleapis.com/auth/drive.file";
const userEmail = "https://www.googleapis.com/auth/userinfo.email";
const fresh = { type: "sign-in", account: null, forget: null };

/**
 * Signs in from signed out in the app, the app granting `token` and tokeninfo naming `email`, on a
 * device with a trip: the first sign-in asks whether to upload it, and Upload is answered.
 */
async function signInInApp(page: Page, email = ana, granted = token) {
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-granted", token: granted });
  await signInButton(page).click();
  await answerUpload(page);
  await expectSignedIn(page, email);
}

test("shows the account button in an app that can sign in, asking nothing on its own", async ({ page }) => {
  await runInApp(page, { signIn: true });
  await openList(page);
  await expect(page.getByText(tripName)).toBeVisible();
  await expect(accountButton(page)).toBeVisible();

  await expectSignedOut(page);
  await shot(page, "app-account-signed-out.png");
  // "The app never asks the user to sign in on its own."
  expect(await signInMessages(page)).toEqual([]);
});

// "Where sign-in cannot work, it is not offered: in the Android app on a phone without Google
// Play services."
test("offers no account button on a phone without Google Play services, and the list works as before", async ({ page }) => {
  await runInApp(page, { signIn: false });
  await openList(page);
  await expect(page.getByText(tripName)).toBeVisible();
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();

  await expect(accountButton(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  expect(await signInMessages(page)).toEqual([]);
});

// "A copy built with no client ID" offers none in its app either: it has no Google project, so no
// Android client. "?no-sign-in" stands in for it on the development server.
for (const signIn of [true, undefined]) {
  test(`offers no account button in a copy with no sign-in, in an app ${signIn ? "that can sign in" : "older than sign-in"}`, async ({ page }) => {
    await runInApp(page, signIn === undefined ? {} : { signIn });
    await openList(page, "/?no-sign-in");
    await expect(page.getByText(tripName)).toBeVisible();
    await expect(accountButton(page)).toHaveCount(0);
    expect(await signInMessages(page)).toEqual([]);
  });
}

// Decided: an app installed before sign-in existed (its hello says nothing of it) shows the
// button, and its panel says to install the latest app, linking to the same download the install
// hint uses (spec/platform.md, "Installing"). "?served-at=" stands in for the site's address.
test("asks for the latest app, with its download, in an app installed before sign-in existed", async ({ page }) => {
  const servedAt = `/?served-at=${encodeURIComponent("https://alice.github.io/travelkept/")}`;
  const apk = "https://github.com/alice/travelkept/releases/latest/download/TravelKept.apk";
  await runInApp(page);
  await openList(page, servedAt);
  await expect(accountButton(page)).toBeVisible();

  await openPanel(page);
  await expect(panel(page)).toContainText("To sign in, install the latest app");
  await expect(panel(page).getByRole("link")).toHaveAttribute("href", apk);
  await expect(signInButton(page)).toHaveCount(0);
  await expect(signOutButton(page)).toHaveCount(0);
  await shot(page, "app-account-update-app.png");
  expect(await signInMessages(page)).toEqual([]);
});

test("signs in through the app and shows the account's initial and email", async ({ page }) => {
  const asked = await routeTokenInfo(page, { [token]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);

  await signInButton(page).click();
  // A fresh sign-in: no account to renew, no token to forget.
  await expect.poll(() => signInMessages(page)).toEqual([fresh]);
  await answerSignIn(page, { type: "sign-in-granted", token });
  await answerUpload(page);

  await expectSignedIn(page, ana);
  expect(asked()).toEqual([token]);
  await shot(page, "app-account-signed-in.png");
  // "The token lasts an hour and is kept in memory only, never stored."
  expect((await keptValues(page)).filter((k) => k.value.includes(token))).toEqual([]);
});

// "Without the app's own space the sign-in does not go through, and a notice says Google did not
// give access to Drive."
test("stays signed out, saying Google didn't give access to Drive, when the app's sign-in is refused", async ({ page }) => {
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-refused", reason: "consent refused (test)" });
  await signInButton(page).click();

  await expect(notice(page, "Google didn't give access to Drive")).toBeVisible();
  await expect(notice(page, "Google didn't give access to Drive").getByRole("button", { name: "View details" })).toBeVisible();
  await expectSignedOut(page);
});

test("stays signed out, saying Google didn't give access to Drive, when the app's own Drive space was unticked", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana, scope: [driveFile, userEmail].join(" ") } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-granted", token });
  await signInButton(page).click();

  await expect(notice(page, "Google didn't give access to Drive")).toBeVisible();
  await expectSignedOut(page);
});

// "Without the visible files, it does."
test("signs in when only the files the app makes were unticked", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana, scope: [appdata, userEmail].join(" ") } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await signInInApp(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("changes nothing when the user backs out of Google's sheet", async ({ page }) => {
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-closed" });
  await signInButton(page).click();

  await expect.poll(() => signInMessages(page)).toEqual([fresh]);
  await expect(signInButton(page)).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectSignedOut(page);
});

// spec/implementation-guidelines.md, "Errors": every failure is shown, the whole error a click away.
test("says it couldn't sign in when the app fails to, and stays signed out", async ({ page }) => {
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-failed", message: "Play services error 8 (test)" });
  await signInButton(page).click();

  const shown = notice(page, "Couldn't sign in with Google");
  await expect(shown).toBeVisible();
  await shown.getByRole("button", { name: "View details" }).click();
  await expect(shown).toContainText("Play services error 8 (test)");
  await expectSignedOut(page);
});

test("says it couldn't sign in when Google cannot tell whose the token is, and stays signed out", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { status: 500, body: "Backend error (test)" } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-granted", token });
  await signInButton(page).click();

  const shown = notice(page, "Couldn't sign in with Google");
  await expect(shown).toBeVisible();
  await expect(shown.getByRole("button", { name: "View details" })).toBeVisible();
  await expectSignedOut(page);
});

// "Signing out stops sync, forgets the token and the account, and keeps the device's trips."
// Decided: the app revokes its access, so it is told the token and the account.
test("signs out through the app, telling it the token and the account, and keeps the device's trips", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await signInInApp(page);

  await signOutButton(page).click();
  await expect.poll(() => signInMessages(page)).toEqual([fresh, { type: "sign-out", token, account: ana }]);
  await expectSignedOut(page);
  await expect(page.getByText(tripName)).toBeVisible();
  // Only sync's record of which account the trips went to keeps the email, as on the web.
  expect((await keptValues(page)).filter((k) => k.value.includes(ana)).map((k) => k.key).filter((k) => k !== "travelkept.sync")).toEqual([]);
});

// "The account is remembered on the device, its token never": after a reload there is no token
// to give, and the app is still told the account to sign out.
test("signs out after a reload, telling the app the account with no token", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await signInInApp(page);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expectSignedIn(page, ana);
  // The reload starts the fake bridge afresh: these are every message since.
  await signOutButton(page).click();
  await expect.poll(() => signInMessages(page)).toEqual([{ type: "sign-out", token: null, account: ana }]);
  await expectSignedOut(page);
});

// spec/platform.md, "The Android app": sign-in and saving share the bridge; an answer to one never
// settles or fails the other.
test("saves an export started while a sign-in is on its way, and signs in when the app answers", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana } });
  await runInApp(page, { signIn: true, save: "hold" });
  await openList(page);
  await openPanel(page);
  await signInButton(page).click();
  await expect.poll(() => signInMessages(page)).toEqual([fresh]);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  await page.getByRole("button", { name: `Menu for ${tripName}`, exact: true }).click();
  await page.getByRole("button", { name: "Export trip", exact: true }).click();
  // Through the export sheet (spec/features/trips.md, "Exporting a trip"): in the app, Save alone.
  await sheetButton(page, "Export").click();
  await sheetButton(page, "Save").click();
  await expect.poll(async () => (await page.evaluate(() => window.fakeBridge?.saves.length)) ?? 0, { message: "the app was handed the export" }).toBe(1);
  await closeSheetIfOpen(page);

  // The sign-in is answered while the save waits on the app.
  await answerSignIn(page, { type: "sign-in-granted", token });
  // The export holds the app's save while the first sign-in's question is answered.
  await answerUpload(page);
  await expectSignedIn(page, ana);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.evaluate(() => window.fakeBridge?.release());
  await page.keyboard.press("Escape");
  await expect(page.getByText(tripName)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// The same page in a browser on the same phone signs in on the web, so the tests above are about the app.
test("offers the web's sign-in in the phone's browser", async ({ page }) => {
  await openList(page);
  await expect(accountButton(page)).toBeVisible();
  await openPanel(page);
  await expect(signInButton(page)).toBeVisible();
  await expect(panel(page)).not.toContainText("install the latest app");
});

// The app's page is the phone's: the account panel is the bottom sheet there too.
test("opens the account panel as a bottom sheet in the app, signed out and signed in", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await expectSheet(page);
  await signInInApp(page);
  await expectSynced(page);
  await expectSheet(page);
  await shot(page, "app-account-sheet.png");
});

// ---- Renewing with no tap (spec/platform.md, "The Android app": "The page asks for a token when
// it needs one, and the app renews it with no tap once the user has agreed"; spec/features/sync.md,
// "Sync status": "The Android app never shows Tap to sync"). Sync is what needs a token; syncNow
// makes it run, as coming back online does.

const renewed = "ya29.renewed";

/** Signs in, waits for the first sync, then reloads: the account is remembered, its token not. */
async function signedInThenReloaded(page: Page) {
  await routeTokenInfo(page, { [token]: { email: ana }, [renewed]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await signInInApp(page);
  await expectSynced(page);
  await page.reload();
  await expectSignedIn(page, ana);
}

test("renews the sign-in with no tap when sync needs a token after a reload", async ({ page }) => {
  await signedInThenReloaded(page);
  // Nothing is asked until sync needs it (the bridge's record starts afresh with the page).
  expect(await signInMessages(page)).toEqual([]);

  await answerSignIn(page, { type: "sign-in-granted", token: renewed });
  await syncNow(page);
  // A renewal for the account shown, with no token to forget after the reload.
  await expect.poll(() => signInMessages(page)).toEqual([{ type: "sign-in", account: ana, forget: null }]);
  await expectSynced(page);
  await expect(panel(page)).not.toContainText("changed on this device");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// Play services may hand back a cached token with little time left: sync renews it at once.
test("renews with no tap when the token has run out, telling the app to forget the old one", async ({ page }) => {
  await routeTokenInfo(page, { [token]: { email: ana, expiresIn: 5 }, [renewed]: { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await openPanel(page);
  await answerSignIn(page, { type: "sign-in-granted", token });
  await answerSignIn(page, { type: "sign-in-granted", token: renewed });
  await signInButton(page).click();
  await answerUpload(page);

  await expect.poll(() => signInMessages(page)).toEqual([fresh, { type: "sign-in", account: ana, forget: token }]);
  await expectSynced(page);
  await expect(dot(page)).not.toHaveAttribute("data-status", "tap-to-sync");
});

// "Sign-in expired" is only for when Google refuses (spec/features/sync.md, "Sync status").
test("says Sign-in expired when Google refuses the renewal, and Sign in again chooses afresh", async ({ page }) => {
  await signedInThenReloaded(page);
  await answerSignIn(page, { type: "sign-in-refused", reason: "Google needs you to sign in again" });
  await syncNow(page);

  await openPanel(page);
  await expect(panel(page)).toContainText("Sign-in expired");
  await expect(dot(page)).toHaveAttribute("data-status", "sign-in-expired");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await answerSignIn(page, { type: "sign-in-granted", token: renewed });
  await panel(page).getByRole("button", { name: "Sign in again" }).click();
  await expect.poll(async () => (await signInMessages(page)).at(-1)).toEqual(fresh);
  await expectSynced(page);
});

// A renewal that fails is said in the status, never as a notice that pops up ("Sign-in is quiet
// and never nags"), and "Try again" tries it again.
test("says Google didn't renew the sign-in when the renewal fails, and Try again renews", async ({ page }) => {
  await signedInThenReloaded(page);
  await answerSignIn(page, { type: "sign-in-failed", message: "Play services failed (test)" });
  await syncNow(page);

  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Google didn't renew the sign-in", { timeout: SYNC_MS });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "app-account-renewal-failed.png");

  await answerSignIn(page, { type: "sign-in-granted", token: renewed });
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expectSynced(page);
});

test("asks nothing while offline", async ({ page, context }) => {
  await signedInThenReloaded(page);
  await goOffline(page, context);
  await page.waitForTimeout(500);
  expect(await signInMessages(page)).toEqual([]);
  await openPanel(page);
  await expect(panel(page)).not.toContainText("changed on this device");
});

// Drive refusing a token granted a while ago is the token run out (spec/features/sync.md, "Signing
// in"): the app renews it with no tap, telling Play services to forget the refused one. A renewed
// token Drive refuses too was only just granted, so it is said, rather than renewed again and again.
test("renews with no tap when Drive refuses the token, and says so when it refuses the renewed one too", async ({ page, context }) => {
  const shared = sharedDrive();
  await attachDrive(context, shared);
  await page.clock.install();
  await routeTokenInfo(page, { [token]: { email: ana }, [renewed]: { email: ana }, "ya29.third": { email: ana }, "ya29.fourth": { email: ana } });
  await runInApp(page, { signIn: true });
  await openList(page);
  await signInInApp(page);
  await expectSynced(page);

  await page.clock.fastForward("06:00");
  shared.drive.fail("unauthorized", { times: 1 });
  await answerSignIn(page, { type: "sign-in-granted", token: renewed });
  await syncNow(page);
  await expect.poll(() => signInMessages(page), { timeout: SYNC_MS }).toContainEqual({ type: "sign-in", account: ana, forget: token });
  await expectSynced(page);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The old token is refused, then the one renewed for it, and its one more try.
  await page.clock.fastForward("06:00");
  shared.drive.fail("unauthorized", { times: 3 });
  await answerSignIn(page, { type: "sign-in-granted", token: "ya29.third" });
  await syncNow(page);
  await expect.poll(() => signInMessages(page), { timeout: SYNC_MS }).toContainEqual({ type: "sign-in", account: ana, forget: renewed });
  await openPanel(page);
  await expect(panel(page)).toContainText("Couldn't sync: Google Drive refused access", { timeout: SYNC_MS });
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Try again renews, forgetting the refused token, or the app could hand the same one back.
  shared.drive.heal();
  await answerSignIn(page, { type: "sign-in-granted", token: "ya29.fourth" });
  await panel(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await signInMessages(page)).at(-1)).toEqual({ type: "sign-in", account: ana, forget: "ya29.third" });
  await expectSynced(page);
});
