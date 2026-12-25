// The signed-in account and what its status is (spec/features/sync.md, "Signing in" and "Sync
// status").

export interface Account {
  email: string;
  /** Held in memory only, so a remembered account has none after a reload. */
  token?: { value: string; expiresAt: number };
  /** Google refused a renewal, or answered it for another account. */
  expired?: true;
}

// TODO: the sync PR adds synced, syncing, pending and failed.
export type AccountStatus =
  | { kind: "signed-out" }
  | { kind: "signed-in" }
  /** The token has run out and `changes` wait on this device, so one tap renews it and syncs. */
  | { kind: "tap-to-sync"; changes: number }
  | { kind: "sign-in-expired" };

/** A token counts as run out this early, so a request never starts with one about to lapse. */
export const TOKEN_MARGIN_MS = 60_000;

/**
 * The status of `account` at `now`, with `changes` waiting on this device to sync. A token that ran
 * out with nothing to sync is no news, so it reads as signed in (spec/features/sync.md, "Renewing
 * in a browser").
 */
export function accountStatus(account: Account | undefined, now: number, changes: number): AccountStatus {
  if (!account) return { kind: "signed-out" };
  if (account.expired) return { kind: "sign-in-expired" };
  const live = account.token !== undefined && now < account.token.expiresAt - TOKEN_MARGIN_MS;
  return live || changes === 0 ? { kind: "signed-in" } : { kind: "tap-to-sync", changes };
}
