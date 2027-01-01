import type { AccountStatus, SyncFailure } from "../domain";
import { timeOfDay } from "./format";
import type { Language } from "./language";
import { brands, wordsFor, type Words } from "./words";

/** Where the user frees or buys space when Drive is full. */
const STORAGE_PAGE = "https://one.google.com/storage";

export type AccountAction =
  | { label: string; quiet: boolean; href: string }
  /** "sign-in" lets the user choose the account; "sync" and "retry" renew the token first when it has run out. */
  | { label: string; quiet: boolean; does: "sign-in" | "sync" | "retry" | "update" };

// Quiet: syncing happens by itself, so asking for it is never the screen's main action.
const syncNow = ({ sync }: Words): AccountAction => ({ label: sync.syncNow, quiet: true, does: "sync" });
const signInAgain = ({ sync }: Words): AccountAction => ({ label: sync.signInAgain, quiet: false, does: "sign-in" });

function failedWords(failure: SyncFailure, catalogue: Words): { words: string; action: AccountAction } {
  const { errors } = catalogue;
  const tryAgain: AccountAction = { label: catalogue.sync.tryAgain, quiet: false, does: "retry" };
  const failed = (reason: string, action: AccountAction) => ({ words: errors.syncFailed(reason), action });
  switch (failure.kind) {
    case "quota":
      return failed(errors.driveFull, { label: catalogue.sync.manageStorage, quiet: false, href: STORAGE_PAGE });
    case "forbidden":
      return failed(errors.noDriveAccess(brands.google), signInAgain(catalogue));
    case "rate":
      return failed(errors.driveBusy, tryAgain);
    case "sign-in":
      return failed(errors.noRenew(brands.google), tryAgain);
    case "network":
      return { words: errors.reachDrive(brands.google), action: tryAgain };
    case "refused":
      return failed(errors.driveRefused(brands.google), tryAgain);
    // The status reads these two as Pending and as a token run out, so they never get this far.
    case "offline":
    case "unauthorized":
    case "server":
      return failed(errors.driveSilent, tryAgain);
    case "trips": {
      const newer = failure.reason === "newer-version";
      const why = { "newer-version": errors.syncNewer, removal: errors.syncRemoval, invalid: errors.syncInvalid }[failure.reason];
      return { words: why(failure.count), action: newer ? { label: catalogue.sync.checkForUpdate, quiet: false, does: "update" } : tryAgain };
    }
  }
}

export const percent = ({ done, total }: { done: number; total: number }) => Math.round((100 * done) / total);

/** What the account panel says for a status, and the one thing to do about it (spec/features/sync.md, "Sync status"). */
export function accountWords(status: AccountStatus, language: Language = "en"): { words?: string; action?: AccountAction } {
  const catalogue = wordsFor(language);
  const { sync, account } = catalogue;
  switch (status.kind) {
    case "signed-out":
      return { words: sync.keepTrips(brands.google), action: { label: account.signInWith(brands.google), quiet: false, does: "sign-in" } };
    case "synced":
      return { ...(status.at !== undefined && { words: sync.syncedAt(timeOfDay(status.at)) }), action: syncNow(catalogue) };
    case "syncing": {
      const { photos } = status;
      if (!photos) return { words: sync.syncing(status.done, status.total) };
      const way = photos.dir === "up" ? sync.uploading : sync.downloading;
      return { words: way(photos.done, photos.total, percent(photos)) };
    }
    case "pending":
      return { words: sync.pending(sync.changed(status.changes)) };
    case "failed":
      return failedWords(status.failure, catalogue);
    case "tap-to-sync":
      // Routine, as quiet as Pending, never drawn as the screen's main action.
      return { words: sync.changed(status.changes), action: syncNow(catalogue) };
    case "sign-in-expired":
      return { words: sync.expired, action: signInAgain(catalogue) };
  }
}
