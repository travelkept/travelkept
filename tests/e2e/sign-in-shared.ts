import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { FakeSignIn } from "../../src/providers";
import { createTrip } from "./import-helpers";

// What the sign-in specs share (spec/features/sync.md, "Signing in" and "Sync status").
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip list's head has a button named "Account" (its name from aria-label): a person icon
//   and no text when signed out; the email's first letter, uppercased, once signed in. The status
//   dot is an element `.account-dot` inside it, with `data-status` set to the status, and is absent
//   when signed out;
// - it opens a dialog named "Account", which closes on Escape and on a tap outside it;
// - failures are the app's error notice: an alert with "View details".
//
// In the development server's e2e mode (src/main.tsx) the composition root always offers sign-in,
// with `fakeSignIn()` from src/providers in place of Google, and puts it on `window.signIn` so
// these steps can tell it what Google answers and read what it was asked. Signed in, the app syncs:
// with no shared Drive installed (sync-shared.ts) it syncs to an in-page fake one, so a sign-in
// ends reading "Synced at …".

export const ana = "ana@example.com";
export const tripName = "Kyoto weekend";

type FakeWindow = Window & { signIn?: FakeSignIn };
type Answer = Parameters<FakeSignIn["next"]>[0];
const missing = "No fake sign-in on window.signIn: src/main.tsx puts fakeSignIn() there in e2e mode";

/** Queues what Google answers to the next request. */
export async function answerNext(page: Page, answer: Answer) {
  // A page only just opened has loaded before the app has made its sign-in, which takes a moment
  // longer on a busy machine.
  await page.waitForFunction(() => (window as FakeWindow).signIn !== undefined, undefined, { timeout: 15_000 });
  await page.evaluate(({ answer, missing }) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    fake.next(answer);
  }, { answer, missing });
}

/** How getting Google's window ready behaves from now on. */
export const setPrepare = (page: Page, state: "ready" | "hold" | "fail") =>
  page.evaluate(({ state, missing }) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    fake.setPrepare(state);
  }, { state, missing });

/** The hint of every request to Google so far, oldest first, null for none. */
export const requests = (page: Page): Promise<(string | null)[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    return fake.requests.map((hint) => hint ?? null);
  }, missing);

/** How often the app got Google's window ready, which loads Google's script in a real copy. */
export const prepares = (page: Page): Promise<number> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).signIn;
    if (!fake) throw new Error(missing);
    return fake.prepares;
  }, missing);

export const accountButton = (page: Page) => page.getByRole("button", { name: "Account" });
export const dot = (page: Page) => accountButton(page).locator(".account-dot");
export const panel = (page: Page) => page.getByRole("dialog", { name: "Account" });
export const signInButton = (page: Page) => panel(page).getByRole("button", { name: "Sign in with Google" });
/**
 * "Sync now" (the user's decision, PM 06:02): shown whenever signed in and no run is going, it syncs at
 * once, renewing the token in Google's window first when it has run out. It replaced "Tap to sync".
 */
export const syncNowButton = (page: Page) => panel(page).getByRole("button", { name: "Sync now" });
export const signOutButton = (page: Page) => panel(page).getByRole("button", { name: "Sign out" });
export const notice = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const forWhat = "Keep your trips on every device, in your own Google Drive.";
/** Signed in with sync on: the panel says when the device last synced (spec/features/sync.md, "Sync status"). */
const signedInWords = /Synced at \d{2}:\d{2}/;

// ---- Nothing reaches Google.

async function guardContext(context: BrowserContext, seen: string[]) {
  await context.route(/^https?:\/\/([^/]*\.)?(accounts\.google\.com|googleapis\.com)(:\d+)?\//, (route) => {
    seen.push(route.request().url());
    return route.abort();
  });
}

/**
 * Records and fails every request to Google, in each test of the file that calls this. A call
 * rather than hooks at module level, which would reach only the first spec to import this file.
 */
export function guardGoogle() {
  let seen: string[] = [];
  test.beforeEach(async ({ context }) => {
    seen = [];
    await guardContext(context, seen);
  });
  test.afterEach(() => {
    expect(seen, "requests to Google").toEqual([]);
  });
}

// ---- Steps.

/** Makes a trip, so the device has one, and opens the trip list. */
export async function openList(page: Page, address = "/") {
  await createTrip(page, tripName);
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
}

export async function openPanel(page: Page) {
  if ((await panel(page).count()) === 0) await accountButton(page).click();
  await expect(panel(page)).toBeVisible();
}

/** The question whether to upload the device's trips to the account signed in to. */
export const uploadQuestion = (page: Page) => page.getByRole("dialog").filter({ hasText: /Upload the \d+ trips? on this device to / });

/**
 * Answers Upload to the question a device with trips gets at its first sign-in (the user's decision,
 * PR 4, replacing December's "uploads with no question"; spec/features/sync.md, "Signing in").
 */
export async function answerUpload(page: Page) {
  const asked = uploadQuestion(page);
  await expect(asked).toBeVisible({ timeout: 15_000 });
  await asked.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(asked).toHaveCount(0);
}

/** Signs in from signed out, Google granting for `email`, on a device with a trip: Upload is answered. */
export async function signIn(page: Page, email = ana, expiresInSeconds?: number) {
  await openPanel(page);
  await answerNext(page, expiresInSeconds === undefined ? { kind: "granted", email } : { kind: "granted", email, expiresInSeconds });
  await signInButton(page).click();
  await answerUpload(page);
  await expectSignedIn(page, email);
}

export async function expectSignedOut(page: Page) {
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

export async function expectSignedIn(page: Page, email: string) {
  await expect.poll(async () => (await accountButton(page).innerText()).trim()).toBe(email.charAt(0).toUpperCase());
  await expect(dot(page)).toHaveAttribute("data-status", "synced", { timeout: 15_000 });
  await openPanel(page);
  await expect(panel(page).getByText(email)).toBeVisible();
  await expect(panel(page).getByText(signedInWords)).toBeVisible();
  await expect(signOutButton(page)).toBeVisible();
  await expect(signInButton(page)).toHaveCount(0);
}

/** Every value kept in the page's local and session storage, by key. */
export const keptValues = (page: Page) =>
  page.evaluate(() => [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((key) => ({ key, value: s.getItem(key) ?? "" }))));
