import type { Language } from "./language";
import { wordsFor } from "./words";

// NOTE: the language comes last and defaults to English, as the callers of `placeName` do, until
// every screen has its Chinese (spec/platform.md, "The interface language").

/** The question the delete asks (spec/features/timeline.md, "Deleting logs", "Confirming"). */
export function deleteQuestion(logs: number, photos: number, language: Language = "en"): string {
  const { deleteLogs } = wordsFor(language);
  return photos > 0 ? deleteLogs.questionWithPhotos(logs, photos) : deleteLogs.question(logs);
}

/** The note shown after a delete. */
export function deletedNote(logs: number, language: Language = "en"): string {
  return wordsFor(language).deleteLogs.deleted(logs);
}

/**
 * What Save will do about the photos marked in the edit form (spec/features/timeline.md,
 * "Removing photos"); none while nothing is marked. `adding` is how many photos are being added.
 */
export function removeNote(removed: number, had: number, adding: number, language: Language = "en"): string | undefined {
  if (removed === 0) return undefined;
  const { edit } = wordsFor(language);
  if (removed === had && adding === 0) return edit.removeAll(removed);
  return edit.removeSome(removed);
}
