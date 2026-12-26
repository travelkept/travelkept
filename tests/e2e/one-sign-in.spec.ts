import { expect, test } from "@playwright/test";
import {
  accountButton, ana, answerNext, answerUpload, expectSignedIn, expectSignedOut, guardGoogle, keptValues, notice, openList, openPanel,
  panel, requests, setPrepare, signIn, signInButton, signOutButton, tripName,
} from "./sign-in-shared";

// Every device here holds a trip, so its first sign-in asks whether to upload it (the user's decision,
// PR 4); the steps answer Upload.
//
// Google sign-in on the web, what is the same at either size: spec/features/sync.md, "Signing in",
// "Renewing in a browser" and "Sync status". How Google is asked for a renewal is in
// src/providers/sign-in.test.ts and the status rules in src/domain/account.test.ts. What the screen
// does with a renewal, now that sync makes trips wait, is in one-sync.spec.ts and both-sync.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

test("changes nothing when the user closes Google's window", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await answerNext(page, { kind: "closed" });
  await signInButton(page).click();
  await expect.poll(() => requests(page)).toEqual([null]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectSignedOut(page);
});

// "Without the app's own space the sign-in does not go through, and a notice says Google did not
// give access to Drive."
test("stays signed out, saying Google didn't give access to Drive, when Google refuses a first sign-in", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await answerNext(page, { kind: "refused", reason: "drive.appdata not granted (test)" });
  await signInButton(page).click();

  await expect(notice(page, "Google didn't give access to Drive")).toBeVisible();
  await expect(notice(page, "Google didn't give access to Drive").getByRole("button", { name: "View details" })).toBeVisible();
  await expectSignedOut(page);
});

// spec/implementation-guidelines.md, "Errors": every failure is shown, the whole error a click away.
test("says it couldn't sign in when Google's window fails to open, and stays as it was", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await answerNext(page, { kind: "fail", message: "Popup blocked (test)" });
  await signInButton(page).click();

  const shown = notice(page, "Couldn't sign in with Google");
  await expect(shown).toBeVisible();
  await shown.getByRole("button", { name: "View details" }).click();
  await expect(shown).toContainText("Popup blocked (test)");
  await expectSignedOut(page);
});

test("holds the sign-in button until Google's window is ready", async ({ page }) => {
  await openList(page);
  await setPrepare(page, "hold");
  await openPanel(page);
  await expect(signInButton(page)).toBeDisabled();

  await setPrepare(page, "ready");
  await expect(signInButton(page)).toBeEnabled();
  await answerNext(page, { kind: "granted", email: ana });
  await signInButton(page).click();
  await answerUpload(page);
  await expectSignedIn(page, ana);
});

// Offline, Google's script cannot load: said only when the user taps, and a later tap tries again.
test("says it couldn't reach Google when Google's window cannot be readied, and tries again on the next tap", async ({ page }) => {
  await openList(page);
  await setPrepare(page, "fail");
  await openPanel(page);
  await expect(signInButton(page)).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await signInButton(page).click();
  const shown = notice(page, "Couldn't reach Google to sign in");
  await expect(shown).toBeVisible();
  await expect(shown.getByRole("button", { name: "View details" })).toBeVisible();
  expect(await requests(page)).toEqual([]);
  await expectSignedOut(page);

  await setPrepare(page, "ready");
  await answerNext(page, { kind: "granted", email: ana });
  await signInButton(page).click();
  await answerUpload(page);
  await expectSignedIn(page, ana);
});

test("asks Google once per tap, holding the button while Google's window is open", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  // Nothing queued: Google's window stays open until answered below.
  await signInButton(page).click();
  await expect(signInButton(page)).toBeDisabled();
  expect(await requests(page)).toEqual([null]);
  // Closing the panel and opening it again does not free the button while Google's window is open.
  await accountButton(page).click();
  await expect(panel(page)).toHaveCount(0);
  await openPanel(page);
  await expect(signInButton(page)).toBeDisabled();
  expect(await requests(page)).toEqual([null]);

  await answerNext(page, { kind: "granted", email: ana });
  await answerUpload(page);
  await expectSignedIn(page, ana);
  expect(await requests(page)).toEqual([null]);
});

// "When it has run out and there is nothing to sync, nothing changes: no dot, no prompt, the status
// reads as while the token lasts." No dot here means no new one: the synced dot stays.
test("reads as synced, asking nothing, once the token runs out with nothing to sync", async ({ page }) => {
  await page.clock.install();
  await openList(page);
  await signIn(page, ana, 3600);

  await page.clock.fastForward("02:00:00");
  await expectSignedIn(page, ana);
  await expect(panel(page)).not.toContainText("changed on this device");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await requests(page)).toEqual([null]);
});

// "The account is remembered on the device, its token never, so a reload is the same as a token run out."
test("remembers the account across a reload, never its token, and reads as synced", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expectSignedIn(page, ana);
  await expect(panel(page)).not.toContainText("changed on this device");
  // The reload starts the fake afresh, so this is every request made since.
  expect(await requests(page)).toEqual([]);

  const kept = await keptValues(page);
  expect(kept).toContainEqual({ key: "travelkept.account", value: ana });
  expect(kept.filter((k) => /token|expires|ya29/i.test(k.key) || /token|expires|ya29/i.test(k.value))).toEqual([]);
  // Besides the account, only the device's sync state names it: the account it last synced with.
  expect(kept.filter((k) => k.key !== "travelkept.account" && k.key !== "travelkept.sync" && k.value.includes(ana))).toEqual([]);
});

// "Signing out stops sync, forgets the token and the account, and keeps the device's trips." The
// plan for sync (PR 3b): the account the device last synced with is kept, in its sync state, so
// signing in with another one later asks before uploading.
test("signs out while signed in, keeping the device's trips", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);
  await signOutButton(page).click();
  await expectSignedOut(page);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByText(tripName)).toBeVisible();
  await expectSignedOut(page);
  expect((await keptValues(page)).filter((k) => k.value.includes(ana)).map((k) => k.key)).toEqual(["travelkept.sync"]);
});

// Where sign-in is not offered: a copy built with no client ID, which "?no-sign-in" stands in for
// on the development server.
test("offers no account button in a copy with no sign-in, and the list works as before", async ({ page }) => {
  await openList(page, "/?no-sign-in");
  await expect(page.getByText(tripName)).toBeVisible();
  await expect(accountButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
});
