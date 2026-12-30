/**
 * Reads a trip's photo copies after the trip shows, a few at a time, those asked for first
 * (spec/features/timeline.md, "Photos at both sizes").
 */
import type { Photo, PhotoId } from "../domain";
import type { TripUrls } from "./open-trip";

/** How one photo ended: a picture, no copy on the device, or a copy that could not be read. */
export type PhotoResult = { url: string } | { missing: true } | { failed: unknown };

export class PhotoLoader {
  private readonly waiting: Photo[] = [];
  /**
   * Waiting, being read or shown, so not to be queued again. A photo that ends with no picture
   * leaves, so queueing it again, as after a sync, tries it again.
   */
  private readonly taken = new Set<PhotoId>();
  private reading = 0;
  private stopped = false;
  private readonly read: (photo: Photo) => Promise<Blob | undefined>;
  private readonly urls: TripUrls;
  private readonly onResult: (id: PhotoId, result: PhotoResult) => void;
  private readonly limit: number;

  constructor(read: (photo: Photo) => Promise<Blob | undefined>, urls: TripUrls, onResult: (id: PhotoId, result: PhotoResult) => void, limit = 4) {
    this.read = read;
    this.urls = urls;
    this.onResult = onResult;
    this.limit = limit;
  }

  queue(photos: readonly Photo[]): void {
    if (this.stopped) return;
    for (const photo of photos) {
      if (this.taken.has(photo.id)) continue;
      this.taken.add(photo.id);
      this.waiting.push(photo);
    }
    this.fill();
  }

  /** Moves those still waiting to the front, in the order given. */
  prefer(ids: readonly PhotoId[]): void {
    const front = ids.flatMap((id) => {
      const at = this.waiting.findIndex((p) => p.id === id);
      return at < 0 ? [] : this.waiting.splice(at, 1);
    });
    this.waiting.unshift(...front);
  }

  /** Reads nothing more, and says nothing about the reads already running: the trip was left. */
  stop(): void {
    this.stopped = true;
    this.waiting.length = 0;
  }

  private fill(): void {
    while (!this.stopped && this.reading < this.limit) {
      const photo = this.waiting.shift();
      if (!photo) return;
      this.reading += 1;
      void this.load(photo);
    }
  }

  private async load(photo: Photo): Promise<void> {
    let end: { copy: Blob | undefined } | { failed: unknown };
    try {
      end = { copy: await this.read(photo) };
    } catch (failed) {
      end = { failed };
    }
    this.reading -= 1;
    if (this.stopped) return;
    const result: PhotoResult = "failed" in end ? end : end.copy ? { url: this.urls.make(end.copy) } : { missing: true };
    if (!("url" in result)) this.taken.delete(photo.id);
    this.onResult(photo.id, result);
    this.fill();
  }
}

/**
 * Gathers what arrives within `wait` milliseconds of the first and hands it over together, so
 * hundreds of photos arriving one by one draw the trip a few times rather than once each: each
 * drawing of a long trip took longer than reading its photos. `stop` drops what is gathered.
 */
export function gathered<T>(wait: number, deliver: (items: T[]) => void): { add: (item: T) => void; stop: () => void } {
  const items: T[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    add: (item) => {
      items.push(item);
      timer ??= setTimeout(() => {
        timer = undefined;
        deliver(items.splice(0));
      }, wait);
    },
    stop: () => {
      clearTimeout(timer);
      timer = undefined;
      items.length = 0;
    },
  };
}
