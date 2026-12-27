import type { AccountStatus, SyncFailure } from "../domain";
import { plural, timeOfDay } from "./format";

/** Where the user frees or buys space when Drive is full. */
const STORAGE_PAGE = "https://one.google.com/storage";

export type AccountAction =
  | { label: string; quiet: boolean; href: string }
  /** "sign-in" lets the user choose the account; "sync" and "retry" renew the token first when it has run out. */
  | { label: string; quiet: boolean; does: "sign-in" | "sync" | "retry" | "update" };

const changed = (trips: number) => `${String(trips)} ${plural(trips, "trip", "trips")} changed on this device`;

const tryAgain: AccountAction = { label: "Try again", quiet: false, does: "retry" };
// Quiet: syncing happens by itself, so asking for it is never the screen's main action.
const syncNow: AccountAction = { label: "Sync now", quiet: true, does: "sync" };
const signInAgain: AccountAction = { label: "Sign in again", quiet: false, does: "sign-in" };

function failedWords(failure: SyncFailure): { words: string; action: AccountAction } {
  const failed = (reason: string, action: AccountAction) => ({ words: `Couldn't sync: ${reason}`, action });
  switch (failure.kind) {
    case "quota":
      return failed("Drive is full", { label: "Manage storage", quiet: false, href: STORAGE_PAGE });
    case "forbidden":
      return failed("Google didn't give access to Drive", signInAgain);
    case "rate":
      return failed("Drive is busy", tryAgain);
    case "sign-in":
      return failed("Google didn't renew the sign-in", tryAgain);
    case "network":
      return { words: "Couldn't reach Google Drive", action: tryAgain };
    case "refused":
      return failed("Google Drive refused access", tryAgain);
    // The status reads these two as Pending and as a token run out, so they never get this far.
    case "offline":
    case "unauthorized":
    case "server":
      return failed("Drive didn't answer", tryAgain);
    case "trips": {
      const trips = `${String(failure.count)} ${plural(failure.count, "trip", "trips")}`;
      const newer = failure.reason === "newer-version";
      const why = {
        "newer-version": "saved by a newer version of the app",
        removal: `${plural(failure.count, "its record", "their records")} of removal can't be read`,
        invalid: `${plural(failure.count, "its file", "their files")} can't be read`,
      }[failure.reason];
      return { words: `Couldn't sync ${trips}: ${why}`, action: newer ? { label: "Check for update", quiet: false, does: "update" } : tryAgain };
    }
  }
}

export const percent = ({ done, total }: { done: number; total: number }) => Math.round((100 * done) / total);

/** What the account panel says for a status, and the one thing to do about it (spec/features/sync.md, "Sync status"). */
export function accountWords(status: AccountStatus): { words?: string; action?: AccountAction } {
  switch (status.kind) {
    case "signed-out":
      return { words: "Keep your trips on every device, in your own Google Drive.", action: { label: "Sign in with Google", quiet: false, does: "sign-in" } };
    case "synced":
      return { ...(status.at !== undefined && { words: `Synced at ${timeOfDay(status.at)}` }), action: syncNow };
    case "syncing": {
      const { photos } = status;
      if (!photos) return { words: `Syncing ${String(status.done)} of ${String(status.total)}` };
      const way = photos.dir === "up" ? "Uploading" : "Downloading";
      return { words: `${way} ${String(photos.done)} of ${String(photos.total)} photos · ${String(percent(photos))}%` };
    }
    case "pending":
      return { words: `Pending: offline, ${changed(status.changes)}` };
    case "failed":
      return failedWords(status.failure);
    case "tap-to-sync":
      // Routine, as quiet as Pending, never drawn as the screen's main action.
      return { words: changed(status.changes), action: syncNow };
    case "sign-in-expired":
      return { words: "Sign-in expired", action: signInAgain };
  }
}
