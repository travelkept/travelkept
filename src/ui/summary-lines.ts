import type { LocalDate } from "../domain";
import { formatDayMonth, plural } from "./format";
import type { ImportOutcome, NamingOutcome } from "./run-import";

/**
 * The summary's short facts beside its title, each its own line of the " · "-joined text. A folder
 * that could not be read is its own line and no part of "not imported", which counts photos.
 */
export function asideLines({ summary, notImported, readErrors, skipped }: Pick<ImportOutcome, "summary" | "notImported" | "readErrors" | "skipped">): string[] {
  const lines = [
    summary.duplicates > 0 && `${String(summary.duplicates)} ${plural(summary.duplicates, "was", "were")} already in this trip`,
    notImported.length > 0 && `${String(notImported.length)} not imported`,
    readErrors.length > 0 && `${String(readErrors.length)} ${plural(readErrors.length, "folder", "folders")} could not be read`,
    skipped > 0 && `${String(skipped)} ${plural(skipped, "file skipped: not a photo", "files skipped: not photos")}`,
    // Photos this import did not bring but did place, so their change is not silent.
    summary.estimatedEarlier > 0 && `${String(summary.estimatedEarlier)} earlier ${plural(summary.estimatedEarlier, "photo", "photos")} placed by estimate`,
    (summary.fromHistoryEarlier ?? 0) > 0 && `${String(summary.fromHistoryEarlier)} earlier ${plural(summary.fromHistoryEarlier ?? 0, "photo", "photos")} placed from location history`,
  ];
  return lines.filter((l): l is string => l !== false);
}

/**
 * What naming the new places came to, one line each (spec/features/photo-import.md, "After
 * import"): how many were named from nearby points of interest and how many are left to name, with
 * their photos, or
 * that the device was offline, that the service was busy or did not answer, or that looking names
 * up automatically is turned off. A lookup that
 * failed for another reason is not a line: it is shown as an error, in full a click away.
 */
export function namingLines({ named, toName, toCheck = 0, toNamePhotos = 0, offline, busy, off }: NamingOutcome): string[] {
  const lines = [
    named > 0 && `Named ${String(named)} new ${plural(named, "place", "places")} from nearby points of interest`,
    // The photos too, in the unit of the to-do count beside it (spec/features/photo-import.md, "After import").
    toName > 0 && `${String(toName)} ${plural(toName, "place", "places")} to name · ${String(toNamePhotos)} ${plural(toNamePhotos, "photo", "photos")}`,
    toCheck > 0 && `${String(toCheck)} ${plural(toCheck, "place", "places")} to check`,
    offline === true && "You were offline, so new places were left unnamed",
    // Not an error: the open trip looks again by itself ("Looking up names").
    busy !== undefined && `The place-lookup service ${busy === "busy" ? "is busy" : "didn't answer"}, so the app will look again for the places left to name`,
    off === true && "Place names weren't looked up: turned off in the trip menu.",
  ];
  return lines.filter((l): l is string => l !== false);
}

/**
 * Why a lookup of places nearby failed, in plain words (spec/features/map.md, "A busy service"):
 * the service's own answer is for the details, not the line.
 */
export function lookupTrouble(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "BusyError") return "the map service is busy";
  if (name === "TimeoutError") return "the map service didn't answer";
  return "something went wrong with the map service";
}

/**
 * What went wrong with naming the new places, to show as errors: a lookup that failed and names
 * that could not be saved are different failures, the second leaving the import as first saved.
 * A failed lookup is said in plain words, with where the places it left went.
 */
export function namingFailures({ error, saveError, toName }: NamingOutcome): { what: string; error: unknown; said?: string }[] {
  const where = toName > 0 ? " These places are on the to-do list under Name places." : "";
  return [
    ...(error !== undefined ? [{ what: "Couldn't look up place names", error, said: `Couldn't look up place names: ${lookupTrouble(error)}.${where}` }] : []),
    ...(saveError !== undefined ? [{ what: "Couldn't save the names of new places", error: saveError }] : []),
  ];
}

/** What the app says when a trip's kept location history cannot be read, wherever it is shown or used. */
export const KEPT_UNREADABLE = "Couldn't read the location history kept on this device";

/** The background photo reader could not start, so the import ran on the page (spec/platform.md, "Work in the background"). */
export function startFailure(startError: unknown): { what: string; error: unknown; said?: string }[] {
  return startError === undefined ? [] : [{ what: "Couldn't start the background photo reader, so this import ran more slowly", error: startError }];
}

/**
 * What a location history says when it holds no position within the trip's span, in the span's
 * dates without the margin (spec/features/location-history.md, "The result").
 */
export function historyNothingBetween(first: LocalDate, last: LocalDate): string {
  return first === last ? `Your location history has nothing on ${formatDayMonth(first)}.` : `Your location history has nothing between ${formatDayMonth(first)} and ${formatDayMonth(last)}.`;
}
