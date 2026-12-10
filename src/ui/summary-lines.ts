import { plural } from "./format";
import type { ImportOutcome } from "./run-import";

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
  ];
  return lines.filter((l): l is string => l !== false);
}
