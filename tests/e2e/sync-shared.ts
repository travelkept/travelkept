import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { fakeRemoteTrips, type FakeRemoteTrips } from "../../src/providers/remote-trips";
import { goOffline } from "./map-helpers";
import { askToBinFromRow, pressButton } from "./recently-deleted-shared";
import { accountButton, answerNext, answerUpload, dot, openPanel, panel, signInButton, uploadQuestion } from "./sign-in-shared";
import { row, type StoredTrip } from "./trip-list-shared";

// Steps shared by both-sync.spec.ts and one-sync.spec.ts: Drive sync on the web
// (spec/features/sync.md; the plan for PR 3b).
//
// ---- How the app is wired for these tests (src/main.tsx, the development server's e2e mode).
//
// Drive is a `fakeRemoteTrips()` held here, in the test's own process, so that two browser
// contexts syncing with it are two devices of one account. The page reaches it through
// `window.drive`:
//
// - Before the app loads, `attachDrive` exposes a binding `window.__driveCall(op, args)` and adds an
//   init script that puts on `window.drive` an object with every method of `RemoteTrips` (list,
//   readRecord, writeRecord, readDeleted, writeDeleted, readPhoto, writePhoto, renamePhoto,
//   removePhotos, removeTrip, removeCopy, listRemovals, writeRemoval). Each passes its arguments
//   over the binding, Blobs as base64, and gives back what the fake gave, Blobs again as Blobs.
// - A failure comes back as a rejected promise with an Error whose `name` is "RemoteError" and whose
//   `kind` is the fake's kind ("offline", "unauthorized", "quota", "rate", "forbidden", "server").
//   It is not an instance of the app's own error class, so the app must read a failure's kind from
//   its `kind` property, never with `instanceof`.
// - src/main.tsx in e2e mode syncs with `window.drive` when the page has one at startup, and
//   otherwise with an in-page `fakeRemoteTrips()` (so the sign-in specs, which install none, sync
//   to an empty Drive and read "Synced at …"). It never uses `googleDrive` there: no request may
//   reach Google (`guardGoogle`).
// - Sign-in stays `window.signIn`, the fake of sign-in-shared.ts.
// - The app syncs as the plan says: at sign-in, a few seconds after each save, when the device comes
//   back online (the window's "online" event; `syncNow` goes offline and back to cause one), every 5
//   minutes while open, and on "Try again"; and only with a live token.
//
// src/providers/remote-trips.ts holds `fakeRemoteTrips`, imported here directly since this file runs
// in Node, not in the page: that module must not need a browser to load.
//
// ---- What the screens are expected to offer, by role and name.
//
// - The account panel (sign-in-shared.ts) shows the status in words: "Synced at 14:32", "Syncing 3 of
//   12", "Pending: offline, 2 trips changed on this device", "Couldn't sync: Drive is full" with a
//   link "Manage storage" to Google's storage page, "Couldn't sync: <reason>" with a button "Try
//   again" ("Drive didn't answer", "Drive is busy"), "Couldn't sync: Google didn't give access to
//   Drive" with "Sign in again", "Couldn't sync 1 trip: <reason>" with "Try again", the trips
//   changed on this device with a button "Sync now" (which replaced "Tap to sync", PM 06:02; it also shows with "Synced at"), "Sign-in expired" with "Sign in again"; and
//   "N trips kept on this device only" when trips belong to another account. The account button's
//   dot (`.account-dot`) has `data-status` set to the state: "synced", "syncing", "pending",
//   "failed", "tap-to-sync", "sign-in-expired".
// - The another-account question is a dialog whose text is "Upload the N trips on this device to
//   <email>?", with buttons "Upload" and "Keep on this device".
// - The new-trip form, on a device with no trip, has "Sign in with Google" (a button or a link).
// - The confirms, once the device has synced to an account: Delete trip says "It moves to Recently
//   deleted on all your devices and in your Google Drive, where you can restore it for 30 days.";
//   Delete now says "It is removed for good from this device and your Google Drive. Your other
//   devices remove it at their next sync. This cannot be undone."

export const bo = "bo@example.com";
export const syncedWords = /Synced at \d{2}:\d{2}/;
export const driveMoveWords = "It moves to Recently deleted on all your devices and in your Google Drive, where you can restore it for 30 days.";
export const driveForGoodWords = "It is removed for good from this device and your Google Drive. Your other devices remove it at their next sync. This cannot be undone.";
/** How long a sync may take to reach a device in these tests, a save's few seconds included. */
export const SYNC_MS = 20_000;

const METHODS = [
  "list", "readRecord", "writeRecord", "readDeleted", "writeDeleted", "readPhoto", "writePhoto", "renamePhoto", "removePhotos", "removeTrip", "removeCopy", "listRemovals", "writeRemoval",
] as const;

type Wire = { blob: string } | { value: unknown } | null;

/**
 * The Drives of the accounts the test signs in with, shared by every device attached, with a gate
 * the test can hold. A real Drive is chosen by the token Google gave; the fake sign-in's token names
 * no account, so the test says which account's Drive answers with `use`, when it signs in with
 * another account (ana's by default).
 */
export interface SharedDrive {
  /** The Drive answering now. */
  readonly drive: FakeRemoteTrips;
  /** Makes `email`'s Drive the one answering from now on, giving it. */
  use(email: string): FakeRemoteTrips;
  /** `email`'s Drive, made empty on first use. */
  of(email: string): FakeRemoteTrips;
  /** Holds every call from the pages until `release`, so a run can be seen partway. */
  hold(): void;
  release(): void;
  /** How many calls are waiting at the gate. */
  waiting(): number;
}

export function sharedDrive(): SharedDrive {
  const drives = new Map<string, FakeRemoteTrips>();
  const of = (email: string) => {
    const found = drives.get(email) ?? fakeRemoteTrips();
    drives.set(email, found);
    return found;
  };
  let current = of("ana@example.com");
  let gate: { promise: Promise<void>; open: () => void } | undefined;
  let waiting = 0;
  const shared: SharedDrive & { pass(): Promise<void> } = {
    get drive() {
      return current;
    },
    use(email) {
      current = of(email);
      return current;
    },
    of,
    hold() {
      if (gate) return;
      let open = () => {};
      const promise = new Promise<void>((resolve) => { open = resolve; });
      gate = { promise, open };
    },
    release() {
      gate?.open();
      gate = undefined;
    },
    waiting: () => waiting,
    async pass() {
      while (gate) {
        waiting += 1;
        await gate.promise.finally(() => { waiting -= 1; });
      }
    },
  };
  return shared;
}

const toBlob = (base64: string) => new Blob([Buffer.from(base64, "base64")]);
const fromBlob = async (blob: Blob) => Buffer.from(await blob.arrayBuffer()).toString("base64");

/** Makes `context` a device syncing with `shared`: installs `window.drive` before the app loads. */
export async function attachDrive(context: BrowserContext, shared: SharedDrive): Promise<void> {
  await context.exposeBinding("__driveCall", async (_source, op: string, args: Wire[]) => {
    await (shared as SharedDrive & { pass(): Promise<void> }).pass();
    const method = (shared.drive as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[op];
    if (!method || !(METHODS as readonly string[]).includes(op)) return { error: { kind: "server", message: `No such Drive call: ${op}` } };
    const decoded = args.map((a) => (a !== null && typeof a === "object" && "blob" in a ? toBlob(a.blob) : a !== null && typeof a === "object" && "value" in a ? a.value : a));
    try {
      const answer = await method.apply(shared.drive, decoded);
      return { ok: answer instanceof Blob ? { blob: await fromBlob(answer) } : { value: answer ?? null } };
    } catch (e) {
      const kind = (e as { kind?: unknown }).kind;
      return { error: { kind: typeof kind === "string" ? kind : "server", message: e instanceof Error ? e.message : String(e) } };
    }
  });
  await context.addInitScript((methods: readonly string[]) => {
    type Answer = { ok: { blob: string } | { value: unknown } } | { error: { kind: string; message: string } };
    const call = (op: string, args: unknown[]) => (window as unknown as { __driveCall: (op: string, args: unknown[]) => Promise<Answer> }).__driveCall(op, args);
    const toWire = async (v: unknown) => {
      if (!(v instanceof Blob)) return { value: v === undefined ? null : v };
      let binary = "";
      for (const b of new Uint8Array(await v.arrayBuffer())) binary += String.fromCharCode(b);
      return { blob: btoa(binary) };
    };
    const drive: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
    for (const op of methods) {
      drive[op] = async (...args: unknown[]) => {
        const answer = await call(op, await Promise.all(args.map(toWire)));
        if ("error" in answer) throw Object.assign(new Error(answer.error.message), { name: "RemoteError", kind: answer.error.kind });
        if ("blob" in answer.ok) return new Blob([Uint8Array.from(atob(answer.ok.blob), (c) => c.charCodeAt(0))]);
        return answer.ok.value === null ? undefined : answer.ok.value;
      };
    }
    Object.assign(window, { drive });
  }, METHODS);
}

/** A second device: a fresh browser context on the same Drive, kept away from Google. */
export async function secondDevice(browser: Browser, shared: SharedDrive): Promise<Page> {
  const context = await browser.newContext();
  await context.route(/^https?:\/\/([^/]*\.)?(accounts\.google\.com|googleapis\.com)(:\d+)?\//, (route) => route.abort());
  await attachDrive(context, shared);
  return context.newPage();
}

// ---- Steps.

/** Signs in from signed out, Google granting for `email`, without checking the status after. */
export async function signInAs(page: Page, email: string, expiresInSeconds?: number) {
  await openPanel(page);
  await answerNext(page, expiresInSeconds === undefined ? { kind: "granted", email } : { kind: "granted", email, expiresInSeconds });
  await signInButton(page).click();
  await expect.poll(async () => (await accountButton(page).innerText()).trim()).toBe(email.charAt(0).toUpperCase());
}

/** Waits until the panel reads "Synced at …" with the synced dot. */
export async function expectSynced(page: Page) {
  await openPanel(page);
  await expect(panel(page)).toContainText(syncedWords, { timeout: SYNC_MS });
  await expect(dot(page)).toHaveAttribute("data-status", "synced");
}

/** Signs in on a device with trips, answers Upload to the first sign-in's question, and waits for the sync to end. */
export async function signInAndUpload(page: Page, email: string) {
  await signInAs(page, email);
  await answerUpload(page);
  await expectSynced(page);
}

/**
 * A trip of `count` photos, one log each, a minute apart, for a transfer long enough to be seen
 * partway. Every photo is the same fixture under its own hash.
 */
export function manyPhotos(id: string, name: string, count: number): StoredTrip {
  const start = Date.parse("2026-10-20T03:00:00Z");
  const logs = [];
  const photos = [];
  const files: Record<string, string> = {};
  for (let n = 0; n < count; n += 1) {
    const instant = new Date(start + n * 60_000).toISOString();
    const time = { instant, zone: "+09:00", zoneSource: "metadata" };
    const hash = `${n.toString(16).padStart(4, "0")}${id.length.toString(16)}`.padEnd(12, "e").padEnd(64, "0");
    logs.push({ id: `${id}-log-${String(n)}`, time, createdAt: instant });
    photos.push({ id: `${id}-photo-${String(n)}`, logId: `${id}-log-${String(n)}`, contentHash: hash, time, timeSource: "metadata", coords: { kind: "absent" } });
    const local = new Date(start + 9 * 3_600_000 + n * 60_000).toISOString();
    files[`${local.slice(0, 10)}_${local.slice(11, 19).replace(/:/g, "-")}_${hash.slice(0, 12)}.jpg`] = "gps-and-zone.jpg";
  }
  return { json: { schemaVersion: 1, trip: { id, name, homeZone: "Asia/Tokyo" }, places: [], logs, photos }, photos: files };
}

/** Holds every Drive call once the `nth` photo upload (from 1) has begun, so a run is seen partway. */
export function holdAtUpload(shared: SharedDrive, nth: number) {
  let seen = 0;
  const watch = () => {
    shared.drive.before("writePhoto", () => {
      seen += 1;
      if (seen >= nth) shared.hold();
      else watch();
    });
  };
  watch();
}

/** The photo copies Drive holds for trip `id`, by name. */
export const drivePhotos = (shared: SharedDrive, id: string) => shared.drive.paths().filter((p) => p.startsWith(`${id}/photos/`)).map((p) => p.slice(`${id}/photos/`.length));

/** A progress bar's value as a percent, from aria-valuenow or a <progress> element's value. */
export const percentOf = (bar: Locator) =>
  bar.evaluate((el) => {
    const now = Number(el.getAttribute("aria-valuenow") ?? (el as HTMLProgressElement).value);
    const max = Number(el.getAttribute("aria-valuemax") ?? ((el as HTMLProgressElement).max || 100));
    return Math.round((100 * now) / max);
  });

/** Causes a sync the way a device does on its own: going offline and coming back. */
export async function syncNow(page: Page) {
  await goOffline(page, page.context());
  await page.context().setOffline(false);
}

export const closePanel = async (page: Page) => {
  if ((await panel(page).count()) > 0) await accountButton(page).click();
  await expect(panel(page)).toHaveCount(0);
};

/** Drive's trip.json of `id`, parsed. */
export async function driveTrip(shared: SharedDrive, id: string): Promise<{ trip: { id: string; name: string }; logs: { id: string }[]; photos: { id: string }[] } | undefined> {
  const text = await shared.drive.read(`${id}/trip.json`)?.text();
  return text === undefined ? undefined : (JSON.parse(text) as { trip: { id: string; name: string }; logs: { id: string }[]; photos: { id: string }[] });
}

/** Waits until Drive holds `path`. */
export const expectInDrive = (shared: SharedDrive, path: string) => expect.poll(() => shared.drive.paths(), { timeout: SYNC_MS }).toContain(path);

/** Waits until Drive holds nothing under `prefix`. */
export const expectNotInDrive = (shared: SharedDrive, prefix: string) => expect.poll(() => shared.drive.paths().filter((p) => p.startsWith(prefix)), { timeout: SYNC_MS }).toEqual([]);

/** Moves a trip to Recently deleted from its row on the list, giving the confirm's text first. */
export async function binFromRow(page: Page, name: string): Promise<string> {
  const confirm = await askToBinFromRow(page, name);
  const words = await confirm.innerText();
  await pressButton(confirm, "Delete");
  await expect(row(page, name)).toHaveCount(0);
  return words;
}

export const question = uploadQuestion;
