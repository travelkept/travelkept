// Steps shared by both-photos-fill-in.spec.ts: a trip opens without waiting for its photos
// (spec/features/trips.md, "Several trips", "Opening"; spec/features/timeline.md, "Layout",
// "Photos at both sizes"; spec/features/photo-import.md, "Marks in the timeline", the cover rule).
//
// The photos' copies are read from the browser's file storage with FileSystemFileHandle.getFile
// (src/storage/device-folder.ts). `gatePhotoReads` stands in for a slow disk: it holds the reads of
// copies (files whose name ends in ".jpg") until the test releases them, records the order in which
// they were asked for, and can make the read of named copies fail as a broken disk would. trip.json
// is read through the same call and is never held.
import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredPhoto, type StoredTripJson } from "./card-helpers";

interface PhotoGate {
  photoReads: string[];
  releasePhotos: () => void;
  holdPhotos: () => void;
}

/**
 * Before the next navigation, wraps the browser's reading of stored files: a copy's read waits
 * while held (from the start when `held`), until `releasePhotos`; a copy whose name ends with one
 * of `failing` throws when read. Every copy asked for is recorded, in order, in `photoReads`.
 */
export async function gatePhotoReads(page: Page, { held = true, failing = [] as string[] } = {}): Promise<void> {
  await page.addInitScript(({ held, failing }) => {
    let open = !held;
    const waiting: (() => void)[] = [];
    const gate: PhotoGate = {
      photoReads: [],
      releasePhotos: () => {
        open = true;
        for (const go of waiting.splice(0)) go();
      },
      holdPhotos: () => {
        open = false;
      },
    };
    Object.assign(window, gate);
    const handle = FileSystemFileHandle.prototype as unknown as { getFile: (this: FileSystemFileHandle) => Promise<File> };
    const getFile = handle.getFile;
    handle.getFile = async function (this: FileSystemFileHandle) {
      if (this.name.endsWith(".jpg")) {
        (window as unknown as PhotoGate).photoReads.push(this.name);
        if (!open) await new Promise<void>((go) => waiting.push(go));
        if (failing.some((f) => this.name.endsWith(f))) throw new DOMException("The disk could not be read (test)", "NotReadableError");
      }
      return getFile.call(this);
    };
  }, { held, failing });
}

export const releasePhotos = (page: Page) => page.evaluate(() => { (window as unknown as PhotoGate).releasePhotos(); });
export const holdPhotos = (page: Page) => page.evaluate(() => { (window as unknown as PhotoGate).holdPhotos(); });
/** The copies asked for so far, by file name, in order. */
export const photoReads = (page: Page) => page.evaluate(() => [...(window as unknown as PhotoGate).photoReads]);

/** The end of a photo's copy's file name, which carries the start of its hash (spec/trip-format.md). */
export const fileEnd = (photo: StoredPhoto) => `_${photo.contentHash.slice(0, 12)}.jpg`;

/** How many pictures from stored copies the page shows: images and backgrounds from blob URLs. */
export const picturesShown = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("*")].filter((e) =>
    (e instanceof HTMLImageElement && e.src.startsWith("blob:")) || getComputedStyle(e).backgroundImage.includes("blob:")).length);

/**
 * How a card's title text looks: its colour, and the backgrounds of what lies under it up to the
 * card. A phone card's words keep their look over a photo while the photo loads (timeline.md,
 * "Photos at both sizes").
 */
export const wordsLook = (card: Locator, title: string) =>
  card.getByText(title, { exact: true }).first().evaluate((el) => {
    const looks = [getComputedStyle(el).color];
    for (let e: Element | null = el; e && !e.hasAttribute("data-log-id"); e = e.parentElement) looks.push(getComputedStyle(e).backgroundColor);
    return looks.join(" ");
  });

// ---- A day in Hangzhou: West Lake in the morning (two photos), Lingyin Temple after lunch (two).

const at = (hhmm: string) => ({ instant: new Date(`2026-12-05T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const shot = (id: string, n: number, logId: string, hhmm: string, lat: number, lng: number): StoredPhoto =>
  ({ id, logId, contentHash: String(n).padStart(12, "7").padEnd(64, "e"), time: at(hhmm), timeSource: "metadata", coords: { kind: "present", lat, lng } });

const hangzhou: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "hangzhou", name: "Hangzhou day", homeZone: "Asia/Shanghai" },
  places: [
    { id: "west-lake", lat: 30.2433, lng: 120.1503, name: "West Lake", source: "search" },
    { id: "lingyin", lat: 30.2408, lng: 120.1003, name: "Lingyin Temple", source: "search" },
  ],
  logs: [
    { id: "lake", time: at("09:00"), createdAt: at("09:00").instant, placeId: "west-lake" },
    { id: "temple", time: at("13:00"), createdAt: at("13:00").instant, placeId: "lingyin" },
  ],
  photos: [
    shot("lake-1", 1, "lake", "09:00", 30.2433, 120.1503),
    shot("lake-2", 2, "lake", "09:20", 30.2433, 120.1503),
    shot("temple-1", 3, "temple", "13:00", 30.2408, 120.1003),
    shot("temple-2", 4, "temple", "13:30", 30.2408, 120.1003),
  ],
};

export const hangzhouPhoto = (id: string): StoredPhoto => {
  const p = hangzhou.photos.find((x) => x.id === id);
  if (!p) throw new Error(`no photo ${id}`);
  return p;
};

/**
 * Writes Hangzhou with a copy for every photo but those in `without`, and opens it: the trip's
 * heading shows (storeTrip waits for it), whatever the photos' reads are doing.
 */
export async function openHangzhou(page: Page, without: string[] = []): Promise<void> {
  const copies = Object.fromEntries(hangzhou.photos.filter((p) => !without.includes(p.id)).map((p) => [p.id, "gps-and-zone.jpg"]));
  await storeTrip(page, hangzhou, copies);
}

// ---- The long trip (long-trip-helpers.ts): log l<i> holds photos ph<2i+1> and ph<2i+2>, whose
// hashes start with the photo's number to twelve digits.

/** The long trip's log index a copy's file name belongs to. */
export function longTripLog(file: string): number {
  const n = Number(/_(\d{12})\.jpg$/.exec(file)?.[1] ?? Number.NaN);
  return Math.floor((n - 1) / 2);
}

export const longTripFile = (photoNumber: number) => `_${String(photoNumber).padStart(12, "0")}.jpg`;

/** Waits until the page has asked for at least `n` copies, and gives the order they were asked in. */
export async function readsAtLeast(page: Page, n: number): Promise<string[]> {
  await expect.poll(async () => (await photoReads(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(n);
  return photoReads(page);
}
