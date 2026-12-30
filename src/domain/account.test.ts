import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { skippedFailure, syncStatus, TOKEN_MARGIN_MS, waitingTrips, type Account, type SyncActivity, type SyncFailure } from "./index";

// The account's sync status: spec/features/sync.md, "Signing in", "Renewing in a browser", "Sync
// status" and "Failure", with the plan's decisions (PR 3b): the count is of trips changed on this
// device, not items; Pending is offline with something waiting, and offline with nothing waiting
// reads "Synced at"; a token that ran out reads its changed trips only while something waits, and as
// synced otherwise; a 401 with a live token counts as the token run out; "Sign-in expired" only when
// Google refused. The time of the last sync is kept per account, so after a reload (no token) with
// nothing waiting the panel still reads "Synced at 14:32".
//
// The surface these tests expect from src/domain/index.ts:
//
//   type SyncFailure =
//     | { kind: "offline" | "unauthorized" | "quota" | "rate" | "forbidden" | "server"; detail: string }
//     | { kind: "trips"; count: number; reason: "invalid" | "newer-version"; detail: string };  // trips skipped as unreadable or newer
//   interface SyncActivity { online: boolean; syncedAt?: number; running?: { done: number; total: number; photos?: PhotoProgress }; failure?: SyncFailure }
//   interface PhotoProgress { done: number; total: number; dir: "up" | "down" }   // PR 4: the current trip's photos
//   // PR 4: SyncFailure's kinds gain "network", a request that threw while the browser said it was online
//   type AccountStatus =
//     | { kind: "signed-out" } | { kind: "synced"; at?: number } | { kind: "syncing"; done: number; total: number; photos?: PhotoProgress }
//     | { kind: "pending"; changes: number } | { kind: "failed"; failure: SyncFailure }
//     | { kind: "tap-to-sync"; changes: number } | { kind: "sign-in-expired" };
//   syncStatus(account: Account | undefined, now: number, changes: number, activity: SyncActivity): AccountStatus
//   waitingTrips(trips: { account?: string; changed: boolean }[], unsentRemovals: number, account: string): number

const now = Date.UTC(2026, 11, 25, 9, 0, 0);
const syncedAt = Date.UTC(2026, 11, 25, 6, 32, 0);
const email = "ana@example.com";
const token = (expiresAt: number) => ({ value: "ya29.test", expiresAt });
const live: Account = { email, token: token(now + 3_600_000) };
const ranOut: Account = { email, token: token(now - 1) };
/** After a reload: the account is remembered, its token never. */
const reloaded: Account = { email };
const idle: SyncActivity = { online: true, syncedAt };
const offline: SyncActivity = { online: false, syncedAt };
const failing = (failure: SyncFailure): SyncActivity => ({ online: true, syncedAt, failure });

describe("the sync status", () => {
  it("is signed out with no account, whatever else", () => {
    expect(syncStatus(undefined, now, 0, idle)).toEqual({ kind: "signed-out" });
    expect(syncStatus(undefined, now, 3, { online: true, running: { done: 1, total: 3 } })).toEqual({ kind: "signed-out" });
  });

  it("is Synced at the last sync while the token lasts and nothing is running or failed", () => {
    expect(syncStatus(live, now, 0, idle)).toEqual({ kind: "synced", at: syncedAt });
  });

  it("is Syncing, n of the trips to sync, while a run goes", () => {
    expect(syncStatus(live, now, 2, { online: true, syncedAt, running: { done: 3, total: 12 } })).toEqual({ kind: "syncing", done: 3, total: 12 });
    expect(syncStatus(live, now, 0, { online: true, running: { done: 0, total: 1 } })).toEqual({ kind: "syncing", done: 0, total: 1 });
  });

  // The PR 4 plan, item 4 and rev 2 A6: while a trip's photos move, the status carries them, the
  // current trip's photos to send or fetch, beside the trips.
  it("carries the current trip's photos while they move", () => {
    const up = { done: 12, total: 28, dir: "up" as const };
    expect(syncStatus(live, now, 1, { online: true, syncedAt, running: { done: 0, total: 1, photos: up } })).toEqual({ kind: "syncing", done: 0, total: 1, photos: up });
    const down = { done: 40, total: 160, dir: "down" as const };
    expect(syncStatus(live, now, 0, { online: true, running: { done: 1, total: 3, photos: down } })).toEqual({ kind: "syncing", done: 1, total: 3, photos: down });
  });

  it("is Pending, with the trips changed on this device, when offline with something waiting", () => {
    expect(syncStatus(live, now, 2, offline)).toEqual({ kind: "pending", changes: 2 });
  });

  // The plan: "Offline with nothing waiting → 'Synced at …'."
  it("is Pending rather than a token run out when offline with a token that ran out", () => {
    expect(syncStatus(ranOut, now, 2, offline)).toEqual({ kind: "pending", changes: 2 });
    expect(syncStatus(reloaded, now, 1, offline)).toEqual({ kind: "pending", changes: 1 });
  });

  it("reads Synced at when offline with nothing waiting", () => {
    expect(syncStatus(live, now, 0, offline)).toEqual({ kind: "synced", at: syncedAt });
  });

  it("reads an offline failure as offline", () => {
    expect(syncStatus(live, now, 1, failing({ kind: "offline", detail: "Failed to fetch" }))).toEqual({ kind: "pending", changes: 1 });
    expect(syncStatus(live, now, 0, failing({ kind: "offline", detail: "Failed to fetch" }))).toEqual({ kind: "synced", at: syncedAt });
  });

  it("counts the trips waiting, asking for a tap, when the token ran out and trips wait", () => {
    expect(syncStatus(ranOut, now, 2, idle)).toEqual({ kind: "tap-to-sync", changes: 2 });
  });

  it("reads Synced at when the token ran out with nothing waiting", () => {
    expect(syncStatus(ranOut, now, 0, idle)).toEqual({ kind: "synced", at: syncedAt });
  });

  // The plan: "401 with a live token → the token counts as run out (Tap to sync if something waits)",
  // and "Token running out mid-run → stops, Tap to sync".
  it("reads Drive refusing a token that should still last as the token run out", () => {
    expect(syncStatus(live, now, 2, failing({ kind: "unauthorized", detail: "401" }))).toEqual({ kind: "tap-to-sync", changes: 2 });
    expect(syncStatus(live, now, 0, failing({ kind: "unauthorized", detail: "401" }))).toEqual({ kind: "synced", at: syncedAt });
  });

  it("reads after a reload as before it: Synced at the time kept, or the trips waiting", () => {
    expect(syncStatus(reloaded, now, 0, idle)).toEqual({ kind: "synced", at: syncedAt });
    expect(syncStatus(reloaded, now, 1, idle)).toEqual({ kind: "tap-to-sync", changes: 1 });
  });

  it("counts the token as run out a minute before it does", () => {
    expect(TOKEN_MARGIN_MS).toBe(60_000);
    expect(syncStatus({ email, token: token(now + TOKEN_MARGIN_MS + 1) }, now, 1, idle).kind).not.toBe("tap-to-sync");
    expect(syncStatus({ email, token: token(now + TOKEN_MARGIN_MS) }, now, 1, idle)).toEqual({ kind: "tap-to-sync", changes: 1 });
  });

  it.each<SyncFailure>([
    { kind: "quota", detail: "storageQuotaExceeded" },
    { kind: "forbidden", detail: "insufficientPermissions" },
    { kind: "rate", detail: "userRateLimitExceeded, 3 tries" },
    { kind: "server", detail: "503" },
    // PM decision (05:44-05:45): a request that threw while the browser said it was online.
    { kind: "network", detail: "TypeError: Failed to fetch (POST https://www.googleapis.com/upload/drive/v3/files)" },
    { kind: "trips", count: 1, reason: "invalid", detail: "trip.json: logs[0].time is missing" },
    { kind: "trips", count: 2, reason: "newer-version", detail: "schemaVersion 2" },
    { kind: "refused", detail: "401" },
  ])("is Failed with the reason when a run failed: $kind", (failure) => {
    expect(syncStatus(live, now, 1, failing(failure))).toEqual({ kind: "failed", failure });
    expect(syncStatus(live, now, 0, failing(failure))).toEqual({ kind: "failed", failure });
  });

  // Neither is what it may look like: a request that threw while online is not offline, so never
  // Pending, and Drive refusing a token just granted is not the token run out.
  it.each<SyncFailure>([
    { kind: "network", detail: "TypeError: Failed to fetch" },
    { kind: "refused", detail: "401" },
  ])("reads a $kind failure as Failed, with trips waiting or none, whether the token has run out or not", (failure) => {
    for (const account of [live, ranOut]) {
      for (const changes of [0, 2]) expect(syncStatus(account, now, changes, failing(failure))).toEqual({ kind: "failed", failure });
    }
  });

  it("is Sign-in expired once Google refused, whatever else", () => {
    expect(syncStatus({ email, expired: true }, now, 0, idle)).toEqual({ kind: "sign-in-expired" });
    expect(syncStatus({ email, expired: true, token: token(now + 3_600_000) }, now, 2, failing({ kind: "quota", detail: "" }))).toEqual({ kind: "sign-in-expired" });
  });
});

describe("the sync status, for any account, time, count and activity", () => {
  const accounts: fc.Arbitrary<Account> = fc.record(
    {
      email: fc.emailAddress(),
      token: fc.record({ value: fc.string({ minLength: 1 }), expiresAt: fc.integer({ min: 0, max: 4_000_000_000_000 }) }),
      expired: fc.constant(true as const),
    },
    { requiredKeys: ["email"] },
  );
  const failures: fc.Arbitrary<SyncFailure> = fc.oneof(
    fc.record({ kind: fc.constantFrom("offline", "unauthorized", "quota", "rate", "forbidden", "server" as const), detail: fc.string() }),
    fc.record({ kind: fc.constant("trips" as const), count: fc.integer({ min: 1, max: 5 }), reason: fc.constantFrom("invalid", "newer-version" as const), detail: fc.string() }),
  );
  const activities: fc.Arbitrary<SyncActivity> = fc.record(
    {
      online: fc.boolean(),
      syncedAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
      running: fc.integer({ min: 1, max: 20 }).chain((total) => fc.record({ done: fc.integer({ min: 0, max: total }), total: fc.constant(total) })),
      failure: failures,
    },
    { requiredKeys: ["online"] },
  );
  const times = fc.integer({ min: 0, max: 4_000_000_000_000 });
  const counts = fc.nat(1000);

  it("is signed out exactly when there is no account", () => {
    fc.assert(fc.property(fc.option(accounts, { nil: undefined }), times, counts, activities, (account, at, n, activity) => (syncStatus(account, at, n, activity).kind === "signed-out") === (account === undefined)));
  });

  it("is Sign-in expired exactly when Google refused", () => {
    fc.assert(fc.property(accounts, times, counts, activities, (account, at, n, activity) => (syncStatus(account, at, n, activity).kind === "sign-in-expired") === (account.expired === true)));
  });

  it("never asks for a tap, nor says Pending, with nothing waiting", () => {
    fc.assert(fc.property(accounts, times, activities, (account, at, activity) => !["tap-to-sync", "pending"].includes(syncStatus(account, at, 0, activity).kind)));
  });

  it("gives the count it was given whenever it shows one", () => {
    fc.assert(
      fc.property(accounts, times, counts, activities, (account, at, n, activity) => {
        const status = syncStatus(account, at, n, activity);
        return status.kind !== "tap-to-sync" && status.kind !== "pending" ? true : status.changes === n;
      }),
    );
  });

  it("is Synced at the time it was given whenever it says synced", () => {
    fc.assert(
      fc.property(accounts, times, counts, activities, (account, at, n, activity) => {
        const status = syncStatus(account, at, n, activity);
        return status.kind !== "synced" || status.at === activity.syncedAt;
      }),
    );
  });
});

// The plan: waiting trips are the device's trips whose trip.json or deleted.json differ from what
// was last agreed with Drive, plus removal records not yet in Drive; trips of another account do not
// count ("trips kept on this device only"), and a trip of no account yet takes this one at its first
// upload, so it counts.
describe("the trips waiting to sync", () => {
  const ana = "ana@example.com";
  const bo = "bo@example.com";

  it("counts the trips changed on this device", () => {
    expect(waitingTrips([{ account: ana, changed: true }, { account: ana, changed: false }, { account: ana, changed: true }], 0, ana)).toBe(2);
  });

  it("counts a trip never uploaded, which takes this account", () => {
    expect(waitingTrips([{ changed: true }, { changed: true }], 0, ana)).toBe(2);
  });

  it("never counts a trip of another account", () => {
    expect(waitingTrips([{ account: bo, changed: true }, { account: ana, changed: true }], 0, ana)).toBe(1);
    expect(waitingTrips([{ account: bo, changed: true }], 0, ana)).toBe(0);
  });

  it("counts each removal record Drive does not have yet", () => {
    expect(waitingTrips([], 2, ana)).toBe(2);
    expect(waitingTrips([{ account: ana, changed: true }], 1, ana)).toBe(2);
  });

  it("is never more than the trips of this account and the removals, nor less than zero", () => {
    const trip = fc.record({ account: fc.option(fc.constantFrom(ana, bo), { nil: undefined }), changed: fc.boolean() }, { requiredKeys: ["changed"] });
    fc.assert(
      fc.property(fc.array(trip), fc.nat(5), (trips, removals) => {
        const n = waitingTrips(trips, removals, ana);
        return n >= removals && n <= removals + trips.filter((t) => t.account !== bo).length && n === removals + trips.filter((t) => t.account !== bo && t.changed).length;
      }),
    );
  });
});

// spec/features/sync.md, "Failure": the trips a run skipped as unreadable.
describe("the failure the skipped trips make", () => {
  const skip = (reason: "busy" | "changed" | "invalid" | "newer-version" | "removal", id = "t") => ({ id, reason, detail: `${reason} detail` });

  it("is none for trips left only for the next run", () => {
    expect(skippedFailure([])).toBeUndefined();
    expect(skippedFailure([skip("busy"), skip("changed")])).toBeUndefined();
  });

  it("asks for an update only when every trip it could not sync is from a newer version", () => {
    expect(skippedFailure([skip("newer-version", "a"), skip("newer-version", "b"), skip("busy")])).toMatchObject({ kind: "trips", count: 2, reason: "newer-version" });
    expect(skippedFailure([skip("newer-version", "a"), skip("invalid", "b")])).toMatchObject({ kind: "trips", count: 2, reason: "invalid" });
    expect(skippedFailure([skip("newer-version", "a"), skip("removal", "b")])).toMatchObject({ count: 2, reason: "invalid" });
  });

  it("speaks of the record of removal only when that is what could not be read of each", () => {
    expect(skippedFailure([skip("removal")])).toMatchObject({ count: 1, reason: "removal" });
    expect(skippedFailure([skip("removal"), skip("invalid")])).toMatchObject({ count: 2, reason: "invalid" });
  });
});

// spec/features/sync.md, "Sync status": "The Android app never shows Tap to sync", since it renews
// the token with no tap (spec/platform.md, "The Android app").
describe("the status in an app that renews sign-in by itself", () => {
  const now = 1_000_000_000;
  const ran = { email: "ana@example.com", token: { value: "t", expiresAt: now - 1 } };
  const refused = { email: "ana@example.com" };

  it("never asks for a tap, whatever waits", () => {
    fc.assert(
      fc.property(fc.nat(9), fc.boolean(), fc.constantFrom(undefined, { kind: "unauthorized" as const, detail: "401" }), (changes, online, failure) => {
        for (const account of [ran, refused]) {
          const status = syncStatus(account, now, changes, { online, renewsQuietly: true, ...(failure && { failure }) });
          if (status.kind === "tap-to-sync") return false;
        }
        return true;
      }),
    );
  });

  it("reads as while the token lasts once it has run out, online", () => {
    expect(syncStatus(ran, now, 2, { online: true, renewsQuietly: true, syncedAt: now - 60_000 })).toEqual({ kind: "synced", at: now - 60_000 });
  });

  it("still says Pending offline and Sign-in expired", () => {
    expect(syncStatus(ran, now, 2, { online: false, renewsQuietly: true })).toEqual({ kind: "pending", changes: 2 });
    expect(syncStatus({ email: "ana@example.com", expired: true }, now, 2, { online: true, renewsQuietly: true })).toEqual({ kind: "sign-in-expired" });
  });

  it("says a renewal that failed", () => {
    const failure = { kind: "sign-in" as const, detail: "Play services failed" };
    expect(syncStatus(ran, now, 2, { online: true, renewsQuietly: true, failure })).toEqual({ kind: "failed", failure });
  });
});
