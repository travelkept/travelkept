const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** The question the delete asks (spec/features/timeline.md, "Deleting logs", "Confirming"). */
export function deleteQuestion(logs: number, photos: number): string {
  return photos > 0 ? `Delete ${plural(logs, "log", "logs")} and ${plural(photos, "photo", "photos")}?` : `Delete ${plural(logs, "log", "logs")}?`;
}

/** The note shown after a delete. */
export function deletedNote(logs: number): string {
  return `${plural(logs, "log", "logs")} deleted`;
}

/**
 * What Save will do about the photos marked in the edit form (spec/features/timeline.md,
 * "Removing photos"); none while nothing is marked. `adding` is how many photos are being added.
 */
export function removeNote(removed: number, had: number, adding: number): string | undefined {
  if (removed === 0) return undefined;
  if (removed === had && adding === 0) return `${removed === 1 ? "The photo" : `All ${String(removed)} photos`} will be removed. The log stays, without photos.`;
  return `${plural(removed, "photo", "photos")} will be removed when you save.`;
}
