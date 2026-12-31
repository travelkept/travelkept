import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { logById, mainPhoto, shownImage, storeTrip, thumbnails } from "./card-helpers";
import { onPhone, surface } from "./edit-helpers";
import { anyViewer, beijingTrip, closeViewer, groupCard, titles, type GroupLog, type GroupTrip, type SavedGroup } from "./group-helpers";
import { fixtureBytes } from "./import-helpers";
import { mapArea } from "./map-helpers";
import type { StoredTrip } from "./trip-list-shared";

// Steps shared by both-log-cover.spec.ts, one-log-cover.spec.ts, both-group-cover.spec.ts,
// one-group-cover.spec.ts and the cover test of one-sync.spec.ts: a cover the user chooses
// (spec/features/timeline.md, "A log's own cover", "A group's own cover", "Layout"; the rule in
// spec/features/photo-import.md, "Marks in the timeline"; spec/trip-format.md, `cover` on logs and
// groups).
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - in the photo viewer opened from a log's card (desktop) or sheet (phone), on a trip that can be
//   edited, in its head beside Close: on a photo that is not the log's cover a button "Set as
//   cover"; on the photo that is the cover by the rule the text "Cover" and no button; on the chosen
//   cover the text "Cover" and a button "Use automatic cover";
// - for a stop of a group, and in the viewer opened from a group, "Set as cover" offers two choices
//   (menu items or buttons) "Cover of <log title>" and "Cover of <group name>", leaving out one the
//   photo already is; the texts "Cover" and "Group cover" say which it is; each chosen cover has its
//   own "Use automatic cover", named "Use automatic cover of <log title>" and "Use automatic cover of
//   <group name>" when both show;
// - while the trip has work running, those buttons are disabled;
// - none of it in the viewer opened from the to-do list, in the demo or the read-only view.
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

export const setAsCover = (page: Page) => anyViewer(page).getByRole("button", { name: "Set as cover", exact: true });
export const coverChoice = (page: Page, name: string) =>
  page.getByRole("menuitem", { name: `Cover of ${name}`, exact: true }).or(page.getByRole("button", { name: `Cover of ${name}`, exact: true }));
export const coverLabel = (page: Page) => anyViewer(page).getByText("Cover", { exact: true });
export const groupCoverLabel = (page: Page) => anyViewer(page).getByText("Group cover", { exact: true });
/** "Use automatic cover", or "Use automatic cover of <name>" when both a log's and a group's show. */
export const useAutomatic = (page: Page, name?: string) =>
  anyViewer(page).getByRole("button", { name: name === undefined ? "Use automatic cover" : `Use automatic cover of ${name}`, exact: true });
/** Anything of the cover control. */
export const anyCoverControl = (page: Page) =>
  anyViewer(page)
    .getByRole("button", { name: /^(Set as cover|Use automatic cover)/ })
    .or(coverLabel(page))
    .or(groupCoverLabel(page));
/** The control's buttons. */
export const coverButtons = (page: Page) => anyViewer(page).getByRole("button", { name: /^(Set as cover|Use automatic cover)/ });

/**
 * Opens the photo viewer of a log on its photo `n` (from 1), the way each size does: on a phone a tap
 * on the card opens the sheet (unless open), on a desktop the card is already in full; the
 * thumbnail shows that photo large, and a tap on it opens the viewer.
 */
export async function openLogViewer(page: Page, logId: string, title: string, n = 1): Promise<void> {
  const where = surface(page, logId, title);
  if (onPhone() && !(await where.isVisible())) await logById(page, logId).click();
  await expect(where).toBeVisible();
  await thumbnails(where).nth(n - 1).click();
  await mainPhoto(where).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyViewer(page)).toContainText(new RegExp(`\\b${String(n)} / \\d+`));
}

/** Closes the viewer, and on a phone the sheet under it. */
export async function closeLog(page: Page): Promise<void> {
  await closeViewer(page).click();
  await expect(anyViewer(page)).toHaveCount(0);
  if (onPhone()) {
    const close = page.locator(".sheet").getByRole("button", { name: "Close", exact: true });
    if ((await close.count()) > 0) await close.first().click();
  }
}

/** Sets the photo the viewer shows as a cover, choosing for whom when it offers a choice. */
export async function chooseCoverFor(page: Page, name?: string): Promise<void> {
  await setAsCover(page).click();
  if (name !== undefined) await coverChoice(page, name).click();
}

/**
 * The covers in the saved trip.json, read straight from the browser's file storage without the
 * photos' copies (one may be made to fail): each log's and each group's, by id, where written.
 */
export async function savedCovers(page: Page, tripId = "beijing-groups"): Promise<{ logs: Record<string, unknown>; groups: Record<string, unknown> }> {
  const text = await page.evaluate(async (id) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(id);
    return (await (await dir.getFileHandle("trip.json")).getFile()).text();
  }, tripId);
  const trip = JSON.parse(text) as { logs: Record<string, unknown>[]; groups?: Record<string, unknown>[] };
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
