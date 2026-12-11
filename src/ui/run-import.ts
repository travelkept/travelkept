/**
 * Importing selected photos into a trip, from reading to saving (spec/features/photo-import.md):
 * read each file, place the photos, write their reduced copies, then `trip.json` last.
 */
import { importPhotos, type ImportResult, type Photo, type PhotoId, type PhotoReading, type TripContents } from "../domain";
import type { ReadPhoto } from "../providers";
import type { TripFile, TripStore } from "../storage";

/** A selected file that did not become a photo of the trip, and why. */
export type NotImported =
  | { name: string; reason: "unsupported"; format: string }
  | { name: string; reason: "unreadable"; error: unknown };

export interface ImportOutcome {
  summary: ImportResult["summary"];
  notImported: NotImported[];
  /** Folders or files of a drop that could not be read; what could be read was imported. */
  readErrors: unknown[];
  /** Files that are not photos, which the import skipped (spec/features/photo-import.md, "Choosing photos"). */
  skipped: number;
  /** New photos whose coordinates the device removed (spec/platform.md). */
  strippedCount: number;
  /** The trip as saved. */
  contents: TripContents;
  /** The stored copy of each new photo. */
  copies: Map<PhotoId, Blob>;
  /** The photos the import added, as opposed to ones it moved or found already in the trip. */
  newPhotoIds: PhotoId[];
}

export interface ImportDeps {
  contents: TripContents;
  /** Fields of trip.json this app does not know, kept as they are when it is saved. */
  unknown?: TripFile["unknown"];
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
  now: number;
  /** What could not be read of a drop before the import, to show with its summary. */
  readErrors?: unknown[];
  onProgress?: (done: number, total: number) => void;
}

/**
 * A file that cannot be read is named in the outcome and the rest import. A failed write throws:
 * the copies go first and `trip.json` last, so the trip as saved stays as it was, and copies
 * already written are reused when the same photos are imported again, their names coming from
 * their content (spec/features/photo-import.md, "When something fails").
 */
export async function runImport(files: File[], deps: ImportDeps): Promise<ImportOutcome> {
  const { contents, store, now } = deps;
  const readings: PhotoReading[] = [];
  const pixels = new Map<string, Blob>();
  const notImported: NotImported[] = [];
  let skipped = 0;
  // One at a time, so only one full-size photo is decoded in memory at once.
  for (const [i, file] of files.entries()) {
    deps.onProgress?.(i + 1, files.length);
    try {
      const read = await deps.readPhoto(file);
      switch (read.kind) {
        case "not-a-photo":
          skipped += 1;
          break;
        case "unsupported":
          notImported.push({ name: file.name, reason: "unsupported", format: read.format });
          break;
        case "read":
          readings.push(read.reading);
          pixels.set(read.reading.contentHash, read.pixels);
          break;
      }
    } catch (error) {
      notImported.push({ name: file.name, reason: "unreadable", error });
    }
  }

  const result = importPhotos(contents, readings, now);
  const isNew = new Set(result.newPhotoIds);
  const added = result.contents.photos.filter((p) => isNew.has(p.id));
  const copies = new Map<PhotoId, Blob>();
  // Only new photos need copies: photos the import moved between logs keep the copy they have,
  // its name coming from their content (spec/trip-format.md, "Layout").
  for (const photo of added) {
    const source = pixels.get(photo.contentHash);
    if (!source) throw new Error(`no pixels read for photo ${photo.id}`);
    const copy = await deps.writeCopy(source, photo);
    await store.savePhoto(photo, copy);
    copies.set(photo.id, copy);
  }

  await store.save({ contents: result.contents, unknown: deps.unknown ?? new Map<string, never>() });

  return {
    summary: result.summary,
    notImported,
    skipped,
    readErrors: deps.readErrors ?? [],
    strippedCount: added.filter((p) => p.coords.kind === "stripped").length,
    contents: result.contents,
    copies,
    newPhotoIds: result.newPhotoIds,
  };
}
