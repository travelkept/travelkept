// Shared steps for the timeline's cards (spec/features/timeline.md, "Layout"): on a phone a card
// opens its log in a sheet; on a desktop every card is shown in full, with its title as a button
// that makes the log current, a main photo that opens the photo viewer, and a row of thumbnails.
// Everything is read from what is on screen and what assistive technology is told.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixtureBytes } from "./import-helpers";

const onPhone = () => test.info().project.name === "phone";

export const logById = (page: Page, id: string) => page.locator(`[data-log-id="${id}"]`);

/**
 * A desktop card's title button, which makes its log current. Without the title at hand, it is the
 * card's first button that is not one of its photo controls.
 */
export function titleButton(card: Locator, title?: string): Locator {
  if (title !== undefined) return card.getByRole("button", { name: title, exact: true });
  return card.getByRole("button", { name: /^(?!(Previous photo|Next photo|Show photo|Photo \d|Open photo|View photo|Estimated)\b)/ }).first();
}

/** The photo a desktop card shows large: its text alternative reads "Photo 2 of 4, 12:15". */
export const mainPhoto = (card: Locator) => card.getByRole("img", { name: /^Photo \d+ of \d+/ });

/** A desktop card's thumbnail buttons, "Show photo 2, 12:15" and ", estimated" when it was. */
export const thumbnails = (card: Locator) => card.getByRole("button", { name: /^Show photo \d+, / });

/** Whether a thumbnail is marked as the one shown, for assistive technology. */
export const isMarkedShown = (thumb: Locator) =>
  thumb.evaluate((el) => el.getAttribute("aria-pressed") === "true" || ["true", "page", "step", "location"].includes(el.getAttribute("aria-current") ?? ""));

/** The desktop photo viewer of a log, named by the log's title. */
export const viewer = (page: Page, title: string) => page.getByRole("dialog", { name: title, exact: true });

/**
 * Makes a log current the way each layout does it by clicking: on a phone a tap opens its sheet,
 * on a desktop a click on the card's title.
 */
export async function selectLog(card: Locator): Promise<void> {
  if (onPhone()) await card.click();
  else await titleButton(card).click();
}

/**
 * The blob URL of the picture `target` shows: a desktop card's main photo, else the first image
 * inside it or background it draws (a phone card's cover, a pin).
 */
export function shownImage(target: Locator): Promise<string> {
  return target.evaluate((el) => {
    for (const img of el.querySelectorAll("img")) {
      if (/^Photo \d+ of \d+/.test(img.alt) && img.src.startsWith("blob:")) return img.src;
    }
    for (const e of [el, ...el.querySelectorAll("*")]) {
      if (e instanceof HTMLImageElement && e.src.startsWith("blob:")) return e.src;
      const match = /url\("(blob:[^"]+)"\)/.exec(getComputedStyle(e).backgroundImage);
      if (match?.[1]) return match[1];
    }
    return "";
  });
}

/** The pixel width of the picture at `url`, 0 for none. */
export function widthOf(page: Page, url: string): Promise<number> {
  return page.evaluate(async (u) => {
    if (u === "") return 0;
    const bitmap = await createImageBitmap(await (await fetch(u)).blob());
    const { width } = bitmap;
    bitmap.close();
    return width;
  }, url);
}

export interface StoredPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: { instant: string; zone: string; zoneSource: string };
  [field: string]: unknown;
}

export interface StoredTripJson {
  schemaVersion: number;
  trip: { id: string; name: string; homeZone: string };
  places: unknown[];
  logs: unknown[];
  photos: StoredPhoto[];
}

/**
 * Writes `tripJson` straight into the browser's file storage, in the layout of
 * spec/trip-format.md, with a copy for each photo named in `copies` (photo id to fixture file); a
 * photo left out has no copy, as one whose copy is missing on the device. Every photo is at +08:00.
 * Then opens the trip.
 */
export async function storeTrip(page: Page, tripJson: StoredTripJson, copies: Record<string, string>): Promise<void> {
  const files = tripJson.photos.flatMap((p) => {
    const fixtureFile = copies[p.id];
    if (fixtureFile === undefined) return [];
    const local = new Date(Date.parse(p.time.instant) + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
    return [{ name: `${local}_${p.contentHash.slice(0, 12)}.jpg`, jpeg: fixtureBytes(fixtureFile).toString("base64") }];
  });
  await page.goto("/");
  await page.evaluate(
    async ({ id, text, files }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle(id, { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const photos = await trip.getDirectoryHandle("photos", { create: true });
      for (const f of files) await write(photos, f.name, new Blob([Uint8Array.from(atob(f.jpeg), (c) => c.charCodeAt(0))]));
    },
    { id: tripJson.trip.id, text: JSON.stringify(tripJson), files },
  );
  await page.goto(`/?trip=${tripJson.trip.id}`);
  await expect(page.getByRole("heading", { name: tripJson.trip.name })).toBeVisible();
}
