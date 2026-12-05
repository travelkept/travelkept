import type { TripId } from "../domain";
import type { TripFile, TripStore } from "../storage";
import type { PhotoUrls } from "./shown-photos";

/** A trip kept on the device, as opened. */
export interface OpenTrip {
  file: TripFile;
  photos: PhotoUrls;
}

/**
 * The object URLs made for one open trip's photos, revoked together when the trip is left, so
 * moving between trips does not keep every photo seen in memory. Work can outlive the screen, as a
 * photo import that ends after the user went back to the list, so a URL made once the trip was
 * left is revoked at once: no screen shows it and nothing would revoke it later.
 */
export class TripUrls {
  private readonly urls: string[] = [];
  private left = false;

  make(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    if (this.left) URL.revokeObjectURL(url);
    else this.urls.push(url);
    return url;
  }

  revokeAll(): void {
    this.left = true;
    for (const url of this.urls.splice(0)) URL.revokeObjectURL(url);
  }
}

/** A stored trip with its photos; why its file was refused; or undefined when there is no such trip. */
export async function openTrip(store: TripStore, id: TripId, urls: TripUrls): Promise<{ trip: OpenTrip } | { refused: { reason: string; detail: string } } | undefined> {
  const result = await store.load(id);
  if (!result) return undefined;
  if (!result.ok) return { refused: result };
  const photos: PhotoUrls = {};
  for (const photo of result.file.contents.photos) {
    const blob = await store.photo(photo);
    if (blob) photos[photo.id] = urls.make(blob);
  }
  return { trip: { file: result.file, photos } };
}

/** Saves the trip as one zip where the browser saves downloads (spec/features/trips.md, "Exporting a trip"). */
export async function downloadTrip(store: TripStore, id: TripId, fileName: string): Promise<void> {
  const zip = await store.exportArchive(id);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(zip);
  link.download = fileName;
  link.click();
  // The download has its own copy once started, so the object URL can go on the next turn.
  setTimeout(() => { URL.revokeObjectURL(link.href); });
}
