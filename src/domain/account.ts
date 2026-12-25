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
export type AccountStatus = { kind: "signed-out" } | { kind: "signed-in" } | { kind: "tap-to-sync" } | { kind: "sign-in-expired" };

/** A token counts as run out this early, so a request never starts with one about to lapse. */
export const TOKEN_MARGIN_MS = 60_000;

export function accountStatus(account: Account | undefined, now: number): AccountStatus {
  if (!account) return { kind: "signed-out" };
  if (account.expired) return { kind: "sign-in-expired" };
  const live = account.token !== undefined && now < account.token.expiresAt - TOKEN_MARGIN_MS;
  return { kind: live ? "signed-in" : "tap-to-sync" };
}
