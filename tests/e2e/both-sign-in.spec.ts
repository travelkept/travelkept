import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { FakeSignIn } from "../../src/providers";
import { createTrip } from "./import-helpers";

// Google sign-in on the web: spec/features/sync.md, "Signing in" and "Sync status";
// spec/drive-spike.md, "Sign-in on the web". The rules behind the states are in
// src/domain/account.test.ts and how Google's window is driven in src/providers/sign-in.test.ts;
// here is what a user meets.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip list's head has a button named "Account" (its name from aria-label): a person icon
//   and no text when signed out; the email's first letter, uppercased, once signed in. The status
//   dot is an element `.account-dot` inside it, with `data-status` set to the status (signed-in,
//   tap-to-sync, sign-in-expired), and is absent when signed out;
// - it opens a dialog named "Account", which closes on Escape and on a tap outside it;
// - failures are the app's error notice: an alert with "View details".
//
// In the development server's e2e mode (src/main.tsx) the composition root always offers sign-in,
// with `fakeSignIn()` from src/providers in place of Google, and puts it on `window.signIn` so
// these steps can tell it what Google answers and read what it was asked. Nothing here may reach
// Google: every request to it is recorded and fails the test.
test.use({ timezoneId: "Asia/Taipei" });

const ana = "ana@example.com";
const bob = "bob@example.com";
const tripName = "Kyoto weekend";

type FakeWindow = Window & { signIn?: FakeSignIn };
type Answer = Parameters<FakeSignIn["next"]>[0];
const missing = "No fake sign-in on window.signIn: src/main.tsx puts fakeSignIn() there in e2e mode";

/** Queues what Google answers to the next request. */
const answerNext = (page: Page, answer: Answer) =>
  page.evaluate(({ answer, missing }) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    fake.next(answer);
  }, { answer, missing });

/** How getting Google's window ready behaves from now on. */
const setPrepare = (page: Page, state: "ready" | "hold" | "fail") =>
  page.evaluate(({ state, missing }) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    fake.setPrepare(state);
  }, { state, missing });

/** The hint of every request to Google so far, oldest first, null for none. */
const requests = (page: Page): Promise<(string | null)[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    return fake.requests.map((hint) => hint ?? null);
  }, missing);

const accountButton = (page: Page) => page.getByRole("button", { name: "Account" });
const dot = (page: Page) => accountButton(page).locator(".account-dot");
const panel = (page: Page) => page.getByRole("dialog", { name: "Account" });
const signInButton = (page: Page) => panel(page).getByRole("button", { name: "Sign in with Google" });
const tapToSync = (page: Page) => panel(page).getByRole("button", { name: "Tap to sync" });
const signInAgain = (page: Page) => panel(page).getByRole("button", { name: "Sign in again" });
const signOutButton = (page: Page) => panel(page).getByRole("button", { name: "Sign out" });
const notice = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const forWhat = "Keep your trips on every device, in your own Google Drive.";
const signedInWords = "Signed in. Trips don't sync yet.";

// ---- Nothing reaches Google.

let googleRequests: string[] = [];

async function guardGoogle(context: BrowserContext) {
  googleRequests = [];
  await context.route(/^https?:\/\/([^/]*\.)?(accounts\.google\.com|googleapis\.com)(:\d+)?\//, (route) => {
    googleRequests.push(route.request().url());
    return route.abort();
  });
}

test.beforeEach(async ({ context }) => {
  await guardGoogle(context);
});

test.afterEach(() => {
  expect(googleRequests, "requests to Google").toEqual([]);
});

// ---- Steps.

/** Makes a trip, so the device has one, and opens the trip list. */
async function openList(page: Page, address = "/") {
  await createTrip(page, tripName);
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
}

async function openPanel(page: Page) {
  if ((await panel(page).count()) === 0) await accountButton(page).click();
  await expect(panel(page)).toBeVisible();
}

/** Signs in from signed out, Google granting for `email`. */
async function signIn(page: Page, email = ana, expiresInSeconds?: number) {
  await openPanel(page);
  await answerNext(page, expiresInSeconds === undefined ? { kind: "granted", email } : { kind: "granted", email, expiresInSeconds });
  await signInButton(page).click();
  await expectSignedIn(page, email);
}

async function expectSignedOut(page: Page) {
  const button = accountButton(page);
  await expect(button).toBeVisible();
  await expect(dot(page)).toHaveCount(0);
  await expect(button.locator("svg")).not.toHaveCount(0);
  expect((await button.innerText()).trim(), "no letter on the button").toBe("");
  await openPanel(page);
  await expect(signInButton(page)).toBeVisible();
  await expect(panel(page).getByText(forWhat)).toBeVisible();
  await expect(signOutButton(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBeNull();
}

async function expectInitial(page: Page, email: string) {
  await expect.poll(async () => (await accountButton(page).innerText()).trim()).toBe(email.charAt(0).toUpperCase());
}

async function expectSignedIn(page: Page, email: string) {
  await expectInitial(page, email);
  await expect(dot(page)).toHaveAttribute("data-status", "signed-in");
  await openPanel(page);
  await expect(panel(page).getByText(email)).toBeVisible();
  await expect(panel(page).getByText(signedInWords)).toBeVisible();
  await expect(signOutButton(page)).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);
}

async function expectTapToSync(page: Page, email: string) {
  await expectInitial(page, email);
  await expect(dot(page)).toHaveAttribute("data-status", "tap-to-sync");
  await openPanel(page);
  await expect(panel(page).getByText(email)).toBeVisible();
  await expect(tapToSync(page)).toBeVisible();
  await expect(panel(page).getByText(signedInWords)).toHaveCount(0);
  await expect(signOutButton(page)).toBeVisible();
  // Routine, never shown as a fault, and as quiet as Pending: not drawn as the main action.
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(tapToSync(page)).not.toHaveClass(/\bprimary\b/);
}

async function expectExpired(page: Page, email: string) {
  await expectInitial(page, email);
  await expect(dot(page)).toHaveAttribute("data-status", "sign-in-expired");
  await openPanel(page);
  await expect(panel(page).getByText(email)).toBeVisible();
  await expect(panel(page).getByText("Sign-in expired")).toBeVisible();
  await expect(signInAgain(page)).toBeVisible();
  await expect(signOutButton(page)).toBeVisible();
}

/** Signs in, then makes the token run out by reloading: the token lives in memory only. */
async function reachTapToSync(page: Page, email = ana) {
  await signIn(page, email);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expectTapToSync(page, email);
}

/** Reaches Sign-in expired: Google refuses the renewal. */
async function reachExpired(page: Page, email = ana) {
  await reachTapToSync(page, email);
  await answerNext(page, { kind: "refused", reason: "access_denied (test)" });
  await tapToSync(page).click();
  await expectExpired(page, email);
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Every value kept in the page's local and session storage, by key. */
const keptValues = (page: Page) =>
  page.evaluate(() => [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((key) => ({ key, value: s.getItem(key) ?? "" }))));

// ---- Signed out.

/** How often the app got Google's window ready, which loads Google's script in a real copy. */
const prepares = (page: Page): Promise<number> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    return fake.prepares;
  }, missing);

test("shows a person icon with no dot at the top right of the list, and never asks on its own", async ({ page }) => {
  await openList(page);
  const button = accountButton(page);
  await expect(button).toBeVisible();
  await expect(dot(page)).toHaveCount(0);

  // "Sits at the top right of the trip list": above the trips, at the list's right edge.
  const box = await button.boundingBox();
  const row = await page.locator(".trip-row").first().boundingBox();
  if (!box || !row) throw new Error("account button or trip row not on screen");
  expect(box.y + box.height).toBeLessThanOrEqual(row.y);
  expect(box.x + box.width).toBeGreaterThan(row.x + row.width - 24);

  // "The app never asks the user to sign in on its own."
  await expect(panel(page)).toHaveCount(0);
  expect(await requests(page)).toEqual([]);
  // Nothing of Google's is loaded until the user opens the panel.
  expect(await prepares(page)).toBe(0);

  await expectSignedOut(page);
  expect(await prepares(page)).toBeGreaterThan(0);
  await shot(page, "sign-in-signed-out.png");
});

test("closes the account panel on Escape and on a tap outside it", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  await openPanel(page);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  await page.mouse.click(8, viewport.height - 8);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});

// ---- Signing in.

test("signs in through Google's account chooser and shows the account's initial and status", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);

  // A fresh sign-in asks with no account named, so Google shows its chooser.
  expect(await requests(page)).toEqual([null]);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBe(ana);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "sign-in-signed-in.png");
  // The list itself, with the button beside the heading and the panel closed.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await page.mouse.move(0, 0);
  await shot(page, "sign-in-list.png");
});

test("changes nothing when the user closes Google's window", async ({ page }) => {
  await openList(page);
  await openPanel(page);
  await answerNext(page, { kind: "closed" });
  await signInButton(page).click();
  await expect.poll(() => requests(page)).toEqual([null]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectSignedOut(page);

  await reachTapToSync(page);
  await answerNext(page, { kind: "closed" });
  await tapToSync(page).click();
  await expect.poll(() => requests(page)).toEqual([ana]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectTapToSync(page, ana);
});

// "Without the app's own space the sign-in does not go through, and the panel says Google did not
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
  await expectSignedIn(page, ana);
});

// ---- Tap to sync.

test("shows Tap to sync once the token runs out, without a reload, and renews it for the same account", async ({ page }) => {
  await page.clock.install();
  await openList(page);
  await signIn(page, ana, 3600);

  // Counted as run out a minute early: still signed in at 58 and a half minutes.
  await page.clock.fastForward("58:30");
  await expectSignedIn(page, ana);
  await page.clock.fastForward("01:00");
  await expectTapToSync(page, ana);
  await shot(page, "sign-in-tap-to-sync.png");

  // The renewal names the account, so Google's window has no choice to offer.
  await answerNext(page, { kind: "granted", email: ana });
  await tapToSync(page).click();
  await expectSignedIn(page, ana);
  expect(await requests(page)).toEqual([null, ana]);
});

test("remembers the account across a reload, never its token, and shows Tap to sync", async ({ page }) => {
  await openList(page);
  await reachTapToSync(page, ana);

  const kept = await keptValues(page);
  expect(kept).toContainEqual({ key: "travelkept.account", value: ana });
  expect(kept.filter((k) => /token|expires|ya29/i.test(k.key) || /token|expires|ya29/i.test(k.value))).toEqual([]);
  expect(kept.filter((k) => k.key !== "travelkept.account" && k.value.includes(ana))).toEqual([]);
});

test("shows Tap to sync after a reload from Sign-in expired", async ({ page }) => {
  await openList(page);
  await reachExpired(page, ana);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expectTapToSync(page, ana);
});

test("says it couldn't sign in when the renewal's window fails to open, still Tap to sync", async ({ page }) => {
  await openList(page);
  await reachTapToSync(page, ana);
  await answerNext(page, { kind: "fail", message: "Popup blocked (test)" });
  await tapToSync(page).click();
  await expect(notice(page, "Couldn't sign in with Google")).toBeVisible();
  await expect(dot(page)).toHaveAttribute("data-status", "tap-to-sync");
  await expect(tapToSync(page)).toBeVisible();
});

// ---- Sign-in expired.

test("shows Sign-in expired when Google refuses a renewal, and Sign in again opens the chooser", async ({ page }) => {
  await openList(page);
  await reachExpired(page, ana);
  await shot(page, "sign-in-expired.png");

  await answerNext(page, { kind: "granted", email: ana });
  await signInAgain(page).click();
  await expectSignedIn(page, ana);
  // After the reload the fake starts afresh: the renewal named the account, Sign in again names none.
  expect(await requests(page)).toEqual([ana, null]);
});

test("signs in as whichever account Sign in again chooses, remembering it in place of the old one", async ({ page }) => {
  await openList(page);
  await reachExpired(page, ana);
  await answerNext(page, { kind: "granted", email: bob });
  await signInAgain(page).click();
  await expectSignedIn(page, bob);
  await expect(panel(page).getByText(ana)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBe(bob);
});

// "A renewal that comes back for another account than the one shown is not taken."
test("takes no renewal that comes back for another account, showing Sign-in expired for the one shown", async ({ page }) => {
  await openList(page);
  await reachTapToSync(page, ana);
  await answerNext(page, { kind: "granted", email: bob });
  await tapToSync(page).click();

  await expectExpired(page, ana);
  await expect(panel(page).getByText(bob)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBe(ana);
});

// "Tap to sync looks as quiet as Pending"; "Sign-in expired" is its own; the interim signed-in dot
// is none of the table's colours. The looks are the design's; here only that they differ.
test("draws a different dot for signed in, Tap to sync and Sign-in expired", async ({ page }) => {
  const colour = () => dot(page).evaluate((element) => getComputedStyle(element).backgroundColor);
  await openList(page);
  await signIn(page, ana);
  const signedIn = await colour();
  await page.reload();
  await expect(dot(page)).toHaveAttribute("data-status", "tap-to-sync");
  const tap = await colour();
  await openPanel(page);
  await answerNext(page, { kind: "refused", reason: "access_denied (test)" });
  await tapToSync(page).click();
  await expect(dot(page)).toHaveAttribute("data-status", "sign-in-expired");
  const expired = await colour();
  expect(new Set([signedIn, tap, expired]).size, `${signedIn}, ${tap}, ${expired}`).toBe(3);
});

// ---- Signing out: forgets the token and the account, keeps the device's trips.

async function signOutAndCheck(page: Page) {
  await openPanel(page);
  await signOutButton(page).click();
  await expectSignedOut(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByText(tripName)).toBeVisible();
  await expectSignedOut(page);
  expect((await keptValues(page)).filter((k) => k.value.includes(ana))).toEqual([]);
}

test("asks Google once per tap, and an answer arriving after Sign out does not sign back in", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);
  await page.reload();
  await expectTapToSync(page, ana);
  // Google's window is open: the button waits for it, so a second tap cannot ask twice.
  await tapToSync(page).click();
  await expect(tapToSync(page)).toBeDisabled();
  expect(await requests(page)).toEqual([ana]);
  await signOutButton(page).click();
  await expectSignedOut(page);
  await answerNext(page, { kind: "granted", email: ana });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectSignedOut(page);
  expect(await page.evaluate(() => localStorage.getItem("travelkept.account"))).toBeNull();
});

test("signs out while signed in, keeping the device's trips", async ({ page }) => {
  await openList(page);
  await signIn(page, ana);
  await signOutAndCheck(page);
});

test("signs out from Tap to sync", async ({ page }) => {
  await openList(page);
  await reachTapToSync(page, ana);
  await signOutAndCheck(page);
});

test("signs out from Sign-in expired", async ({ page }) => {
  await openList(page);
  await reachExpired(page, ana);
  await signOutAndCheck(page);
});

// ---- Where sign-in is not offered: a copy built with no client ID, which "?no-sign-in" stands
// in for on the development server.

test("offers no account button in a copy with no sign-in, and the list works as before", async ({ page }) => {
  await openList(page, "/?no-sign-in");
  await expect(page.getByText(tripName)).toBeVisible();
  await expect(accountButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
});
