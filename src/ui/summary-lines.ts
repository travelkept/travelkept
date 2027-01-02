import type { LocalDate } from "../domain";
import { currentWords } from "./current-words";
import { formatShortSpan } from "./format";
import type { Language } from "./language";
import type { ImportOutcome, NamingOutcome } from "./run-import";
import { wordsFor } from "./words";

/**
 * The summary's short facts beside its title, each its own line of the " · "-joined text. A folder
 * that could not be read is its own line and no part of "not imported", which counts photos.
 */
export function asideLines(language: Language, { summary, notImported, readErrors, skipped }: Pick<ImportOutcome, "summary" | "notImported" | "readErrors" | "skipped">): string[] {
  const words = wordsFor(language).importSummary;
  const lines = [
    summary.duplicates > 0 && words.duplicates(summary.duplicates),
    notImported.length > 0 && words.notImportedCount(notImported.length),
    readErrors.length > 0 && words.unreadFolders(readErrors.length),
    skipped > 0 && words.skippedFiles(skipped),
    // Photos this import did not bring but did place, so their change is not silent.
    summary.estimatedEarlier > 0 && words.estimatedEarlier(summary.estimatedEarlier),
    (summary.fromHistoryEarlier ?? 0) > 0 && words.fromHistoryEarlier(summary.fromHistoryEarlier ?? 0),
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
export function namingLines(language: Language, { named, toName, toCheck = 0, toNamePhotos = 0, offline, busy, off }: NamingOutcome): string[] {
  const words = wordsFor(language).importSummary;
  const lines = [
    named > 0 && words.named(named),
    // The photos too, in the unit of the to-do count beside it (spec/features/photo-import.md, "After import").
    toName > 0 && words.toName(toName, toNamePhotos),
    toCheck > 0 && words.toCheck(toCheck),
    offline === true && words.offline,
    // Not an error: the open trip looks again by itself ("Looking up names").
    busy !== undefined && (busy === "busy" ? words.serviceBusy : words.serviceSilent),
    off === true && words.lookupsOff,
  ];
  return lines.filter((l): l is string => l !== false);
}

/**
 * Why a lookup of places nearby failed, in plain words (spec/features/map.md, "A busy service"):
 * the service's own answer is for the details, not the line.
 */
export function lookupTrouble(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const words = currentWords().errors;
  if (name === "BusyError") return words.serviceBusy;
  if (name === "TimeoutError") return words.serviceSilent;
  return words.serviceWrong;
}

/**
 * What went wrong with naming the new places, to show as errors: a lookup that failed and names
 * that could not be saved are different failures, the second leaving the import as first saved.
 * A failed lookup is said in plain words, with where the places it left went.
 */
export function namingFailures({ error, saveError, toName }: NamingOutcome): { what: string; error: unknown; said?: string }[] {
  const words = currentWords().errors;
  const said = () => {
    const line = words.sentence(words.lookUpPlaceNames, lookupTrouble(error));
    return toName > 0 ? words.thenOnToDo(line) : line;
  };
  return [
    ...(error !== undefined ? [{ what: words.lookUpPlaceNames, error, said: said() }] : []),
    ...(saveError !== undefined ? [{ what: words.saveNewNames, error: saveError }] : []),
  ];
}

/** The background photo reader could not start, so the import ran on the page (spec/platform.md, "Work in the background"). */
export function startFailure(startError: unknown): { what: string; error: unknown; said?: string }[] {
  return startError === undefined ? [] : [{ what: currentWords().errors.photoReaderStart, error: startError }];
}

/**
 * What a location history says when it holds no position within the trip's span, in the span's
 * dates without the margin (spec/features/location-history.md, "The result").
 */
export function historyNothingBetween(language: Language, first: LocalDate, last: LocalDate): string {
  const words = wordsFor(language).importSummary;
  // A day and month alone: the short span of one day is just that.
  const day = (date: LocalDate) => formatShortSpan(language, date, date);
  return first === last ? words.nothingOn(day(first)) : words.nothingBetween(day(first), day(last));
}
