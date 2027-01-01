import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { logById, shownImage, storeTrip } from "./card-helpers";
import { onPhone, surface } from "./edit-helpers";
import { beijingTrip, groupCard, openGroup, titles, type GroupLog, type GroupTrip, type SavedGroup } from "./group-helpers";
import { fixtureBytes } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { storedTripJson } from "./share-helpers";
import type { StoredTrip } from "./trip-list-shared";

// Steps shared by both-log-cover.spec.ts, one-log-cover.spec.ts, desktop-log-cover.spec.ts,
// both-group-cover.spec.ts, one-group-cover.spec.ts, desktop-group-cover.spec.ts and the cover
// test of one-sync.spec.ts: a cover the user chooses
// (spec/features/timeline.md, "A log's own cover", "A group's own cover", "Layout"; the rule in
// spec/features/photo-import.md, "Marks in the timeline"; spec/trip-format.md, `cover` on logs and
// groups).
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - on a trip that can be edited, a button "Change cover" over the log's large photo: in a phone's
//   sheet (`.sheet`, the dialog named by the log's title) and in a desktop's card (`[data-log-id]`);
//   and over the open group's large photo: in a phone's group sheet and in a desktop's group card
//   (`[data-group-id]`). None on a phone's collapsed group card in the row, none while logs are
//   being chosen, in the demo or the read-only view, for a log without photos, or while that log's
//   edit form is open. While the trip has work running or a log is being edited, it is disabled;
// - the button opens the cover picker: a dialog named "Change cover", holding the log's title (or
//   the group's name) as text, a button "Close", and tiles as buttons: first "Automatic" (showing the
//   photo the rule picks and the word "Automatic"), then one per photo, "Photo 2 of 3, 11:50" (for a
//   group "Photo 5 of 9, Hall of Supreme Harmony, 11:55"), each showing its photo (a tile's picture
//   carries no text alternative of its own starting "Photo n of", so the card's and the sheet's main
//   photo stay the only images so named). The current choice has aria-pressed="true", the others
//   "false" or none. A photo whose copy did not load shows "Photo not loaded" in its tile;
// - one tap on a tile saves and closes the picker, with focus back on the button; the photo viewer
//   has no cover control.
//
// Each photo of the trip has its own scene as its copy, so what a card, a pin, a group's square or
// the viewer shows can be told apart by its picture (`sceneOf`).

/** Which scene (tests/fixtures/photos/scene-*.jpg) each photo of the Beijing trip has as its copy. */
const scenes: Record<string, string> = {
  g1: "gate",
  a1: "skyline",
  a2: "mountain",
  h1: "sea",
  h2: "sunset",
  h3: "hill",
  c1: "gate",
  s1: "gate",
  d1: "mountain",
  d2: "sunset",
  j1: "sea",
  t1: "hill",
};
const sceneNames = ["gate", "hill", "mountain", "sea", "skyline", "sunset"];

type CoverLog = GroupLog & { cover?: string };
type CoverTrip = Omit<GroupTrip, "logs"> & { logs: CoverLog[] };

/** The hall's own title, as its card shows it; the hall's photos h1 (11:42), h2 (11:50), h3 (11:55). */
export const hall = titles.hall;
export const group = "Forbidden City";
/** Log a's title (its unnamed point's coordinates); its photos a1 (11:18), a2 (11:25). */
export const aTitle = titles.a;

/**
 * The Beijing trip of group-helpers.ts, with `covers` chosen: a log's id, or "group:<id>" for a
 * group, to the photo chosen as its cover. Every photo there is placed from its own coordinates, so a
 * log's cover by the rule is its earliest photo: the hall's is h1, a's is a1.
 */
export function coverTrip(groups: SavedGroup[] = [], covers: Record<string, string> = {}): CoverTrip {
  const trip = beijingTrip(groups);
  return {
    ...trip,
    logs: trip.logs.map((l): CoverLog => {
      const cover = covers[l.id];
      return cover === undefined ? l : { ...l, cover };
    }),
    ...(trip.groups
      ? {
          groups: trip.groups.map((g) => {
            const cover = covers[`group:${g.id}`];
            return cover === undefined ? g : { ...g, cover };
          }),
        }
      : {}),
  };
}

const copies = (trip: CoverTrip, without: string[] = []) =>
  Object.fromEntries(trip.photos.filter((p) => !without.includes(p.id)).map((p) => [p.id, `scene-${scenes[p.id] ?? "sea"}.jpg`]));

/** Writes the trip, each photo's copy its scene, and opens it. */
export async function openCoverTrip(page: Page, trip: CoverTrip): Promise<void> {
  await storeTrip(page, trip, copies(trip));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

/** The trip as trip-list-shared.ts seeds one: its JSON and its copies by file name, as storeTrip names them. */
export function coverStoredTrip(trip: CoverTrip): StoredTrip {
  const byId = copies(trip);
  const photos = Object.fromEntries(
    trip.photos.map((p) => {
      const local = new Date(Date.parse(p.time.instant) + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
      return [`${local}_${p.contentHash.slice(0, 12)}.jpg`, byId[p.id] ?? "scene-sea.jpg"];
    }),
  );
  return { json: trip, photos };
}

/** The end of a photo's copy's file name, which carries the start of its hash. */
export const copyEnd = (trip: CoverTrip, photoId: string) => `_${(trip.photos.find((p) => p.id === photoId)?.contentHash ?? "").slice(0, 12)}.jpg`;

const sceneRefs = Object.fromEntries(sceneNames.map((n) => [n, fixtureBytes(`scene-${n}.jpg`).toString("base64")]));

/**
 * Which scene `target` shows: a desktop card's main photo, else the first picture in it (a phone
 * card's cover, the first tile of a group's mosaic, a pin, a group's square). "" while it shows none.
 */
export async function sceneOf(target: Locator): Promise<string> {
  const url = await shownImage(target);
  if (url === "") return "";
  return target.page().evaluate(async ({ url, refs }) => {
    const sample = async (src: string) => {
      const bitmap = await createImageBitmap(await (await fetch(src)).blob());
      const canvas = new OffscreenCanvas(4, 4);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(bitmap, 0, 0, 4, 4);
      bitmap.close();
      return [...ctx.getImageData(0, 0, 4, 4).data];
    };
    const seen = await sample(url);
    let best = "";
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const [name, b64] of Object.entries(refs)) {
      const ref = await sample(`data:image/jpeg;base64,${b64}`);
      const distance = ref.reduce((sum, v, i) => sum + (v - (seen[i] ?? 0)) ** 2, 0);
      if (distance < bestDistance) {
        best = name;
        bestDistance = distance;
      }
    }
    return best;
  }, { url, refs: sceneRefs });
}

/** Waits until `target` shows `scene`. */
export const expectScene = (target: Locator, scene: string, message?: string) => expect.poll(() => sceneOf(target), { message: message ?? `shows ${scene}` }).toBe(scene);

// ---- What the screens offer

export const card = logById;
/** The pin of the hall's place. */
export const hallPin = (page: Page) => mapArea(page).getByRole("button", { name: /^39\.915, 116\.397/ });
/** The group's square on the map, zoomed out: "Forbidden City, 6 stops". */
export const groupMarker = (page: Page, name = group) => mapArea(page).getByRole("button", { name: new RegExp(`^${name}, \\d+ stops$`) });
export const palaceCard = (page: Page) => groupCard(page, group);

/** The "Change cover" button in `where`: a phone's sheet, a desktop's card, an open group. */
export const changeCover = (where: Locator) => where.getByRole("button", { name: "Change cover", exact: true });
/** The cover picker. */
export const picker = (page: Page) => page.getByRole("dialog", { name: "Change cover", exact: true });
/** The picker's tiles, in order: "Automatic", then "Photo n of N, …". */
export const pickerTiles = (page: Page) => picker(page).getByRole("button", { name: /^(Automatic$|Photo \d+ of \d+,)/ });
/** The picker's "Automatic" tile, or the tile of its photo `n` (from 1). */
export const tile = (page: Page, which: "Automatic" | number) =>
  which === "Automatic"
    ? picker(page).getByRole("button", { name: "Automatic", exact: true })
    : picker(page).getByRole("button", { name: new RegExp(`^Photo ${String(which)} of \\d+,`) });
/** The tile told as the current choice. */
export const expectPressed = (tileButton: Locator) => expect(tileButton).toHaveAttribute("aria-pressed", "true");
export const expectNotPressed = (tileButton: Locator) => expect(tileButton).not.toHaveAttribute("aria-pressed", "true");
export const closePicker = (page: Page) => picker(page).getByRole("button", { name: "Close", exact: true });

/**
 * Where a log shows its large photo, the way each size does: on a phone a tap on its card opens its
 * sheet (unless open), on a desktop its card is already in full.
 */
export async function openLogSurface(page: Page, logId: string, title: string): Promise<Locator> {
  const where = surface(page, logId, title);
  if (onPhone() && !(await where.isVisible())) await logById(page, logId).click();
  await expect(where).toBeVisible();
  return where;
}

/** Opens the log's cover picker from its button, and gives where the button is. */
export async function openLogPicker(page: Page, logId: string, title: string): Promise<Locator> {
  const where = await openLogSurface(page, logId, title);
  await changeCover(where).click();
  await expect(picker(page)).toBeVisible();
  return where;
}

/** Opens the palace group (on a phone, its sheet) and its cover picker, and gives the open group. */
export async function openGroupPicker(page: Page): Promise<Locator> {
  const open = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await changeCover(open).click();
  await expect(picker(page)).toBeVisible();
  return open;
}

/** Taps a tile, which saves and closes the picker. */
export async function pickCover(page: Page, which: "Automatic" | number): Promise<void> {
  await tile(page, which).click();
  await expect(picker(page)).toHaveCount(0);
}

/** On a phone, closes the open sheet; a desktop's card has nothing to close. */
export async function closeSheet(page: Page): Promise<void> {
  if (!onPhone()) return;
  const sheet = page.locator(".sheet");
  await sheet.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(sheet).toHaveCount(0);
}

/**
 * The covers in the saved trip.json, read straight from the browser's file storage without the
 * photos' copies (one may be made to fail): each log's and each group's, by id, where written.
 */
export async function savedCovers(page: Page, tripId = "beijing-groups"): Promise<{ logs: Record<string, unknown>; groups: Record<string, unknown> }> {
  // Retries a read that a save swaps the file under.
  const trip = (await storedTripJson(page, tripId)) as unknown as { logs: Record<string, unknown>[]; groups?: Record<string, unknown>[] };
  const covers = (rows: Record<string, unknown>[]) => Object.fromEntries(rows.filter((r) => "cover" in r).map((r) => [String(r.id), r.cover]));
  return { logs: covers(trip.logs), groups: covers(trip.groups ?? []) };
}

/**
 * Before the next navigation, holds the reads of the copies whose file names end with one of `ends`
 * until `releaseCopies`, as a slow disk would for those files alone.
 */
export async function holdCopies(page: Page, ends: string[]): Promise<void> {
  await page.addInitScript((ends) => {
    const waiting: (() => void)[] = [];
    let open = false;
    Object.assign(window, {
      releaseCopies: () => {
        open = true;
        for (const go of waiting.splice(0)) go();
      },
    });
    const handle = FileSystemFileHandle.prototype as unknown as { getFile: (this: FileSystemFileHandle) => Promise<File> };
    const getFile = handle.getFile;
    handle.getFile = async function (this: FileSystemFileHandle) {
      if (!open && ends.some((e) => this.name.endsWith(e))) await new Promise<void>((go) => waiting.push(go));
      return getFile.call(this);
    };
  }, ends);
}
export const releaseCopies = (page: Page) => page.evaluate(() => { (window as unknown as { releaseCopies: () => void }).releaseCopies(); });

/** Exports the open trip from the trip menu (spec/features/trips.md, "Exporting a trip") and gives the zip's path. */
export async function exportZip(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();
  const saved = await download;
  const path = test.info().outputPath(saved.suggestedFilename());
  await saved.saveAs(path);
  return path;
}

/** A fresh context on this browser: another device, with no trip. */
export async function anotherDevice(browser: Browser): Promise<Page> {
  return (await browser.newContext({ timezoneId: "Asia/Shanghai" })).newPage();
}
