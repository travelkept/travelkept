import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";

// Sharing a trip as an image (spec/features/sharing.md, written in this change from the PR 6 plan):
// steps shared by both-share.spec.ts, one-share.spec.ts and phone-android-share.spec.ts.
//
// What the tests need of the app, in the development server's e2e mode:
//
//   window.cityLookup   the fake city lookup (src/providers, `fakeCityLookup`), put there by
//                       src/main.tsx as the other fakes are:
//     calls: { point: { lat: number; lng: number }; options: { names: string } }[]
//     answer(found: string | undefined | ((point) => string | undefined), afterMs?: number): void
//     fail(error: Error | undefined): void
//   window.shareModel   the layout model (src/domain, `shareImageModel`) of the image the preview
//                       shows, replaced each time the preview is rebuilt:
//     { width: number; height: number; theme: string; texts: { role: string; text: string }[];
//       photos: { id: string }[]; map?: { dots: { number: number }[] } }
//
// The screen's words: the trip header's button "Share"; a dialog whose heading is "Choose what to
// share" (step 1) then "Layout" (step 2); in step 1 the timeline's day headings, a checkbox per log
// named by its title and one per photo named "Photo N of <log title>" (disabled, with "Not on this
// device", for a photo with no copy here), "Select all", "Clear", the count "1 log · 2 photos" and
// "Next" (disabled, with "No layout fits…" when nothing fits); in step 2 "Back", radios "Postcard",
// "Trip route", "Collage" (a layout that doesn't fit disabled, its reason beside it), the preview
// (an image named "Preview"), the options (radios "1:1", "4:5", "9:16"; "City only", "Exact name",
// "Hidden"; "Light", "Dark"; checkboxes "Time", "Trip title", "Map", "TravelKept mark"), "City not
// known for N places", and the buttons "Share", "Download", "Copy image".

const at = (iso: string) => ({ instant: iso, zone: "+08:00", zoneSource: "metadata" });
const hash = (n: number) => n.toString(16).repeat(64);
const photo = (id: string, n: number, logId: string, iso: string) => ({ id, logId, contentHash: hash(n), time: at(iso), timeSource: "metadata", coords: { kind: "absent" } });

export const points = {
  taipei101: { lat: 25.034, lng: 121.5645 },
  raohe: { lat: 25.0509, lng: 121.5775 },
  beitou: { lat: 25.1365, lng: 121.507 }, // about 13 km from Taipei 101, in the same city
  spot: { lat: 25.0418, lng: 121.508 }, // a point nothing named
  pier: { lat: 22.6203, lng: 120.2817 }, // Kaohsiung, about 300 km south
};

/**
 * Two days in Taiwan, Thu 22 and Fri 23 Oct 2026 at +08:00. Day 1 in Taipei: Taipei 101 (two photos,
 * and a description that must never reach an image), Beitou Hot Spring (one photo), the night
 * market as the log titled "Night snacks" (two photos here and one with no copy on this device) and
 * an unnamed point (one photo). Day 2: Pier-2 Art Center in Kaohsiung (two photos), then a note with
 * no place and no photos. Eight photos are here.
 */
export function taiwanTrip(edit: (places: Record<string, unknown>[]) => void = () => undefined): StoredTripJson {
  const places: Record<string, unknown>[] = [
    { id: "t101", ...points.taipei101, name: "Taipei 101", source: "search" },
    { id: "raohe", ...points.raohe, name: "Raohe Night Market", source: "search" },
    { id: "beitou", ...points.beitou, name: "Beitou Hot Spring", source: "search" },
    { id: "spot", ...points.spot, source: "inferred" },
    { id: "pier", ...points.pier, name: "Pier-2 Art Center", source: "search" },
  ];
  edit(places);
  return {
    schemaVersion: 1,
    trip: { id: "taiwan", name: "Taiwan", homeZone: "Asia/Taipei" },
    places,
    logs: [
      { id: "l101", time: at("2026-10-22T01:00:00Z"), createdAt: "2026-10-22T01:00:00Z", placeId: "t101", description: "Room 1234, door code 9876" },
      { id: "lbeitou", time: at("2026-10-22T05:00:00Z"), createdAt: "2026-10-22T05:00:00Z", placeId: "beitou" },
      { id: "lraohe", time: at("2026-10-22T10:00:00Z"), createdAt: "2026-10-22T10:00:00Z", placeId: "raohe", title: "Night snacks" },
      { id: "lspot", time: at("2026-10-22T12:00:00Z"), createdAt: "2026-10-22T12:00:00Z", placeId: "spot" },
      { id: "lpier", time: at("2026-10-23T03:00:00Z"), createdAt: "2026-10-23T03:00:00Z", placeId: "pier" },
      { id: "lnote", time: at("2026-10-23T05:00:00Z"), createdAt: "2026-10-23T05:00:00Z" },
    ],
    photos: [
      photo("a1", 1, "l101", "2026-10-22T01:00:00Z"),
      photo("a2", 2, "l101", "2026-10-22T01:05:00Z"),
      photo("b1", 3, "lbeitou", "2026-10-22T05:00:00Z"),
      photo("r1", 4, "lraohe", "2026-10-22T10:00:00Z"),
      photo("r2", 5, "lraohe", "2026-10-22T10:05:00Z"),
      photo("rx", 6, "lraohe", "2026-10-22T10:10:00Z"),
      photo("s1", 7, "lspot", "2026-10-22T12:00:00Z"),
      photo("p1", 8, "lpier", "2026-10-23T03:00:00Z"),
      photo("p2", 9, "lpier", "2026-10-23T03:05:00Z"),
    ],
  };
}

/** A copy on the device for every photo but "rx", each a scene, so screenshots show pictures. */
const copies: Record<string, string> = {
  a1: "scene-skyline.jpg",
  a2: "scene-mountain.jpg",
  b1: "scene-hill.jpg",
  r1: "scene-sunset.jpg",
  r2: "scene-gate.jpg",
  s1: "scene-sea.jpg",
  p1: "scene-sea.jpg",
  p2: "scene-sunset.jpg",
};

/** The name the image is saved or shared under: the trip's name and its first day. */
export const imageName = "Taiwan 2026-10-22.jpg";

export const openTaiwan = (page: Page, trip: StoredTripJson = taiwanTrip()) => storeTrip(page, trip, copies);

export interface CitySetup {
  /** Every lookup fails with a TypeError of this message, as fetch does offline. */
  fail?: string;
  /** How long each answer takes. */
  afterMs?: number;
}

/**
 * Sets the fake city lookup up before the app's own code runs, on every load: 臺北市 north of
 * latitude 24, 高雄市 south of it, after `afterMs`; or every lookup fails with `fail`, as offline.
 */
export async function cityFromStart(page: Page, setup: CitySetup = {}): Promise<void> {
  await page.addInitScript((setup: CitySetup) => {
    interface FakeCity {
      answer(found: (point: { lat: number; lng: number }) => string | undefined, afterMs?: number): void;
      fail(error: Error | undefined): void;
    }
    let fake: FakeCity | undefined;
    Object.defineProperty(window, "cityLookup", {
      configurable: true,
      get: () => fake,
      set: (value: FakeCity) => {
        fake = value;
        if (setup.fail) value.fail(new TypeError(setup.fail));
        else value.answer((p) => (p.lat > 24 ? "臺北市" : "高雄市"), setup.afterMs ?? 0);
      },
    });
  }, setup);
}

/** Every point the city lookup was asked about since the page loaded. */
export const cityAsks = (page: Page): Promise<{ lat: number; lng: number }[]> =>
  page.evaluate(() => {
    const fake = (window as unknown as { cityLookup?: { calls: { point: { lat: number; lng: number } }[] } }).cityLookup;
    if (!fake) throw new Error("No fake city lookup on window.cityLookup: src/main.tsx puts fakeCityLookup() there in e2e mode");
    return fake.calls.map((c) => c.point);
  });

export const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

export interface ShareModel {
  width: number;
  height: number;
  theme: string;
  texts: { role: string; text: string }[];
  photos: { id: string }[];
  map?: { dots: { number: number }[] };
}

/** The layout model of the image the preview shows now. */
export const shareModel = (page: Page): Promise<ShareModel | undefined> =>
  page.evaluate(() => (window as unknown as { shareModel?: ShareModel }).shareModel);

/** All the image's texts, one to a line. */
export async function modelText(page: Page): Promise<string> {
  const model = await shareModel(page);
  return (model?.texts ?? []).map((t) => t.text).join("\n");
}

export const shareButton = (page: Page) => page.locator("header").getByRole("button", { name: "Share", exact: true });
export const stepOne = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Choose what to share" }) });
export const stepTwo = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Layout", exact: true }) });
export const logBox = (dialog: Locator, title: string) => dialog.getByRole("checkbox", { name: title, exact: true });
export const photoBox = (dialog: Locator, n: number, title: string) => dialog.getByRole("checkbox", { name: `Photo ${String(n)} of ${title}`, exact: true });
export const preview = (dialog: Locator) => dialog.getByRole("img", { name: "Preview" });

/** Opens the share dialog from the trip header, at step 1. */
export async function openShare(page: Page): Promise<Locator> {
  await shareButton(page).click();
  const dialog = stepOne(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the dialog, ticks the logs named, and goes on to step 2. */
export async function shareLogs(page: Page, ...titles: string[]): Promise<Locator> {
  const one = await openShare(page);
  for (const title of titles) await logBox(one, title).click();
  await one.getByRole("button", { name: "Next", exact: true }).click();
  const two = stepTwo(page);
  await expect(two).toBeVisible();
  return two;
}

/** Waits until the preview has an image model, and gives it. */
export async function settledModel(page: Page): Promise<ShareModel> {
  await expect.poll(async () => (await shareModel(page)) !== undefined, { message: "the page exposes the preview's layout model on window.shareModel" }).toBe(true);
  const model = await shareModel(page);
  if (!model) throw new Error("no layout model");
  return model;
}

export interface SharedFile {
  name: string;
  type: string;
  /** The first bytes, as numbers. */
  head: number[];
  /** Whether the bytes hold the marker of photo metadata. */
  exif: boolean;
}

/**
 * Stands in for the system's share sheet before the page loads: navigator.canShare says yes to
 * files, navigator.share records what it was given and then resolves, or rejects with an error of
 * the name given ("AbortError" is the user closing the sheet).
 */
export async function stubShare(page: Page, rejectWith?: string): Promise<void> {
  await page.addInitScript((rejectWith?: string) => {
    const shared: unknown[] = [];
    Object.assign(window, { sharedFiles: shared });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (data?: { files?: File[] }) => Array.isArray(data?.files) });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: { files?: File[] }) => {
        for (const file of data.files ?? []) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          let text = "";
          for (const b of bytes.subarray(0, 4096)) text += String.fromCharCode(b);
          shared.push({ name: file.name, type: file.type, head: [...bytes.subarray(0, 8)], exif: text.includes("Exif") });
        }
        if (rejectWith) throw new DOMException("The share was refused (test)", rejectWith);
      },
    });
  }, rejectWith);
}

export const sharedFiles = (page: Page): Promise<SharedFile[]> => page.evaluate(() => (window as unknown as { sharedFiles?: SharedFile[] }).sharedFiles ?? []);

/**
 * Stands in for the clipboard's write before the page loads: it records each item's types and the
 * first bytes of each, then resolves, or rejects as refused when `refuse` is set.
 */
export async function stubClipboard(page: Page, refuse = false): Promise<void> {
  await page.addInitScript((refuse: boolean) => {
    const written: unknown[] = [];
    Object.assign(window, { clipboardWritten: written });
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (!clipboard) return;
    Object.defineProperty(clipboard, "write", {
      configurable: true,
      value: async (items: ClipboardItem[]) => {
        for (const item of items) {
          for (const type of item.types) {
            const blob = await item.getType(type);
            written.push({ type, head: [...new Uint8Array(await blob.arrayBuffer()).subarray(0, 8)] });
          }
        }
        if (refuse) throw new DOMException("Write permission denied (test)", "NotAllowedError");
      },
    });
  }, refuse);
}

export const clipboardWritten = (page: Page): Promise<{ type: string; head: number[] }[]> =>
  page.evaluate(() => (window as unknown as { clipboardWritten?: { type: string; head: number[] }[] }).clipboardWritten ?? []);

export const jpegStart = [0xff, 0xd8, 0xff];
export const pngStart = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The trip's trip.json as the device keeps it now. */
export const storedTripJson = (page: Page, id = "taiwan"): Promise<{ places: Record<string, unknown>[] }> =>
  page.evaluate(async (id) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(id);
    // A save swaps a new file in when it closes, and a read that began before the swap then fails
    // with NotFoundError or NotReadableError, so it reads again, as import-helpers.ts does.
    for (let attempt = 0; ; attempt++) {
      try {
        return JSON.parse(await (await (await dir.getFileHandle("trip.json")).getFile()).text()) as { places: Record<string, unknown>[] };
      } catch (e) {
        const busy = e instanceof DOMException && (e.name === "NotFoundError" || e.name === "NotReadableError");
        if (!busy || attempt >= 20) throw e;
        await new Promise((go) => setTimeout(go, 25));
      }
    }
  }, id);

/** The names at the top of the browser's file storage. */
export const storedNames = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const names: string[] = [];
    const top = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    for await (const name of top.keys()) names.push(name);
    return names;
  });
