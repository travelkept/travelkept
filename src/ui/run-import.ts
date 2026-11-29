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
  /** New photos whose coordinates the device removed (spec/platform.md). */
  strippedCount: number;
  /** The trip as saved. */
  contents: TripContents;
  /** The stored copy of each new photo. */
  copies: Map<PhotoId, Blob>;
}

export interface ImportDeps {
  contents: TripContents;
  /** Fields of trip.json this app does not know, kept as they are when it is saved. */
  unknown?: TripFile["unknown"];
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
  now: number;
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
  // One at a time, so only one full-size photo is decoded in memory at once.
  for (const [i, file] of files.entries()) {
    deps.onProgress?.(i + 1, files.length);
    try {
      const read = await deps.readPhoto(file);
      if (read.kind === "unsupported") {
        notImported.push({ name: file.name, reason: "unsupported", format: read.format });
        continue;
      }
      readings.push(read.reading);
      pixels.set(read.reading.contentHash, read.pixels);
    } catch (error) {
      notImported.push({ name: file.name, reason: "unreadable", error });
    }
  }

  const result = importPhotos(contents, readings, now);
  const copies = new Map<PhotoId, Blob>();
  for (const photo of result.photos) {
    const source = pixels.get(photo.contentHash);
    if (!source) throw new Error(`no pixels read for photo ${photo.id}`);
    const copy = await deps.writeCopy(source, photo);
    await store.savePhoto(photo, copy);
    copies.set(photo.id, copy);
  }

  const updated = new Map(result.updatedLogs.map((l) => [l.id, l]));
  const saved: TripContents = {
    ...contents,
    places: [...contents.places, ...result.places],
    logs: [...contents.logs.map((l) => updated.get(l.id) ?? l), ...result.logs],
    photos: [...contents.photos, ...result.photos],
  };
  await store.save({ contents: saved, unknown: deps.unknown ?? new Map<string, never>() });

  return {
    summary: result.summary,
    notImported,
    strippedCount: result.photos.filter((p) => p.coords.kind === "stripped").length,
    contents: saved,
    copies,
  };
}
