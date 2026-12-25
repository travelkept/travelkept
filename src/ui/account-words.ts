import type { AccountStatus } from "../domain";
import { plural } from "./format";

/** What the account panel says for a status, and the one thing to do about it. */
export function accountWords(status: AccountStatus): { words?: string; action?: { label: string; renew: boolean; quiet: boolean } } {
  switch (status.kind) {
    case "signed-out":
      return { words: "Keep your trips on every device, in your own Google Drive.", action: { label: "Sign in with Google", renew: false, quiet: false } };
    case "signed-in":
      // TODO: the sync PR replaces this with the states of the table in spec/features/sync.md, "Sync status".
      // Also a token that ran out with nothing to sync, which is no news.
      return { words: "Signed in. Trips don't sync yet." };
    case "tap-to-sync":
      // Routine, as quiet as Pending, never drawn as the screen's main action (spec/features/sync.md, "Sync status").
      return { words: `${String(status.changes)} ${plural(status.changes, "change", "changes")} on this device`, action: { label: "Tap to sync", renew: true, quiet: true } };
    case "sign-in-expired":
      return { words: "Sign-in expired", action: { label: "Sign in again", renew: false, quiet: false } };
  }
}
