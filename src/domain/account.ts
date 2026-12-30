// The signed-in account and what its sync status is (spec/features/sync.md, "Signing in" and "Sync
// status").

export interface Account {
  email: string;
  /** Held in memory only, so a remembered account has none after a reload. */
  token?: { value: string; expiresAt: number; grantedAt?: number };
  /** Google refused a renewal, or answered it for another account. */
  expired?: true;
}

/** How Drive or the app failed, as sync knows it. */
export type SyncErrorKind = "offline" | "network" | "unauthorized" | "quota" | "rate" | "forbidden" | "server";

/** Why the last run did not end with everything synced. */
export type SyncFailure =
  | { kind: SyncErrorKind; detail: string }
  /** Drive refused a token just granted, twice: not a token run out, which renewing would mend. */
  | { kind: "refused"; detail: string }
  /** The Android app could not renew the sign-in by itself (spec/platform.md, "The Android app"). */
  | { kind: "sign-in"; detail: string }
  /** Trips skipped because a copy of them cannot be read, or is from a newer app. */
  | { kind: "trips"; count: number; reason: "invalid" | "newer-version" | "removal"; detail: string };

/**
 * The failure the trips a run skipped make, undefined when all it skipped are only left for the next
 * run. An update is asked for, or the record of removal named, only when that is so of every one.
 */
export function skippedFailure(
  skipped: readonly { id: string; reason: "busy" | "changed" | "invalid" | "newer-version" | "removal"; detail: string }[],
): SyncFailure | undefined {
  const unread = skipped.filter((s) => s.reason !== "busy" && s.reason !== "changed");
  if (unread.length === 0) return undefined;
  const all = (reason: "newer-version" | "removal") => unread.every((s) => s.reason === reason);
  const reason = all("newer-version") ? "newer-version" : all("removal") ? "removal" : "invalid";
  return { kind: "trips", count: unread.length, reason, detail: unread.map((s) => `${s.id}: ${s.detail}`).join("\n") };
}

/** How many of the current trip's photos have gone up, or come down. */
export interface PhotoProgress {
  done: number;
  total: number;
  dir: "up" | "down";
}

/** What sync is doing, and how it last went. */
export interface SyncActivity {
  online: boolean;
  syncedAt?: number;
  running?: { done: number; total: number; photos?: PhotoProgress };
  failure?: SyncFailure;
  /** The Android app renews the token with no tap, so it never asks for one. */
  renewsQuietly?: boolean;
}

export type AccountStatus =
  | { kind: "signed-out" }
  /** `at` is absent until a first run for this account has ended well. */
  | { kind: "synced"; at?: number }
  | { kind: "syncing"; done: number; total: number; photos?: PhotoProgress }
  /** Offline with `changes` trips waiting on this device. */
  | { kind: "pending"; changes: number }
  | { kind: "failed"; failure: SyncFailure }
  /** The token has run out and `changes` trips wait on this device. */
  | { kind: "tap-to-sync"; changes: number }
  | { kind: "sign-in-expired" };

/** A token counts as run out this early, so a request never starts with one about to lapse. */
export const TOKEN_MARGIN_MS = 60_000;

/** How long after its grant a token counts as fresh. */
const FRESH_TOKEN_MS = 5 * 60_000;

/** Whether the account's token was granted so lately that Drive refusing it is not it running out. */
export function justGranted(account: Account | undefined, now: number): boolean {
  const at = account?.token?.grantedAt;
  return at !== undefined && now - at < FRESH_TOKEN_MS;
}

/**
 * The status of `account` at `now`, with `changes` trips waiting on this device to sync. With
 * nothing to sync, neither a token that ran out nor being offline is news, so both read as synced
 * (spec/features/sync.md, "Renewing in a browser").
 */
export function syncStatus(account: Account | undefined, now: number, changes: number, activity: SyncActivity): AccountStatus {
  if (!account) return { kind: "signed-out" };
  if (account.expired) return { kind: "sign-in-expired" };
  const { running, failure, online, syncedAt, renewsQuietly } = activity;
  if (running) return { kind: "syncing", ...running };
  const synced: AccountStatus = { kind: "synced", ...(syncedAt !== undefined && { at: syncedAt }) };
  const offline: AccountStatus = changes > 0 ? { kind: "pending", changes } : synced;
  // Drive refusing a token is the token run out, whatever time it claimed to have left.
  // The Android app never asks for a tap: it renews as soon as sync needs a token, so until then
  // the status reads as while the token lasts (spec/features/sync.md, "Sync status").
  const tap: AccountStatus = changes > 0 && renewsQuietly !== true ? { kind: "tap-to-sync", changes } : synced;
  if (failure) {
    if (failure.kind === "offline") return offline;
    return failure.kind === "unauthorized" ? tap : { kind: "failed", failure };
  }
  if (!online) return offline;
  const live = account.token !== undefined && now < account.token.expiresAt - TOKEN_MARGIN_MS;
  return live ? synced : tap;
}

/**
 * How many trips wait to sync to `account`: those of this device changed since they last agreed
 * with Drive, and the removals Drive does not have yet. A trip of another account, or one kept on
 * this device, does not count,
 * and one of no account yet takes this one at its first upload, so it does.
 */
export function waitingTrips(trips: readonly { account?: string | undefined; kept?: boolean; changed: boolean }[], unsentRemovals: number, account: string): number {
  return unsentRemovals + trips.filter((t) => t.changed && !t.kept && (t.account === undefined || t.account === account)).length;
}
