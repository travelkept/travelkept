import { expect, test, type Locator, type Page } from "@playwright/test";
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
//                       shows, replaced each time the preview is rebuilt (the `ShareModel` below:
//                       texts with their roles, photos with their boxes, and on a trip route
//                       `route`, its parts, dots, tiles, leader lines and decoration flag; see
//                       src/domain/share-route.test.ts), each part with its map's view when the
//                       route lies on the map. No `map` option any more.
//
// The screen's words: the trip header's button "Share"; a dialog whose heading is "Choose what to
// share" (step 1) then "Layout" (step 2); in step 1 the timeline's day headings, a checkbox per log
// named by its title and one per photo named "Photo N of <log title>" (disabled, with "Not on this
// device", for a photo with no copy here), "Select all", "Clear", the count "1 log · 2 photos" and
// "Next" (disabled, with "No layout fits…" when nothing fits); in step 2 "Back", radios "Postcard",
// "Trip route", "Collage" (a layout that doesn't fit disabled, its reason beside it), the preview
// (an image named "Preview"), the options (radios "1:1", "4:5", "9:16"; "City only", "Exact name",
// "Hidden"; checkboxes "Time", "Trip title", "TravelKept mark"), "City not
// known for N places", and the buttons "Share", "Download", "Copy image".
//
// PR 7 (the plan's "What the user sees" and revisions 1 to 3): in step 1 a group is one block, an
// element carrying `data-share-group` (the group's id), in its first stop's day: its mosaic (img
// elements, up to four), its name and stops, "故宫博物院 · 11", a checkbox named by the group's name
// (checked when every stop is ticked, indeterminate, aria-checked "mixed", when some are), and a
// chevron button "Show 11 stops", "Hide stops" while open. Closed at first; open, its stops follow
// as the usual log rows. In step 2 for a postcard with more than one photo ticked, a group named
// "Photo" holds a button per ticked photo, named "Photo N of <log title>", the one used
// aria-pressed. The trip route's reason is "Needs 2 logs with a place", the collage's "3 photos".
// There is no "Map" checkbox and no collage count to choose. The place option starts at "Exact
// name" for the trip route and "City only" for the others, until the user picks one.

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
  /** The city north and south of a latitude; 臺北市 and 高雄市 either side of 24 if not given. */
  split?: { lat: number; north: string; south: string };
}

/** Beijing north of latitude 35, Shanghai south of it, for chinaTrip(). */
export const chinaCities: NonNullable<CitySetup["split"]> = { lat: 35, north: "北京市", south: "上海市" };

/**
 * Sets the fake city lookup up before the app's own code runs, on every load: 臺北市 north of
 * latitude 24, 高雄市 south of it (or as `split` says), after `afterMs`; or every lookup fails with
 * `fail`, as offline.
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
        else {
          const split = setup.split ?? { lat: 24, north: "臺北市", south: "高雄市" };
          value.answer((p) => (p.lat > split.lat ? split.north : split.south), setup.afterMs ?? 0);
        }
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

export interface ShareBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShareModel {
  width: number;
  height: number;
  texts: { role: string; text: string; box: ShareBox }[];
  photos: { id: string; box: ShareBox }[];
  route?: {
    decoration: boolean;
    /** `map`: the view of the part's map, on a map background (src/domain, share-route.ts). */
    parts: { box: ShareBox; map?: { center: { lat: number; lng: number }; zoom: number } }[];
    dots: { number: number; x: number; y: number; radius: number; part: number }[];
    tiles: { number: number; box: ShareBox; photo?: string; label?: string; part: number }[];
    leaders: { number: number; from: { x: number; y: number }; to: { x: number; y: number } }[];
  };
}

/** The texts of the image the preview shows now, of one role. */
export const textsOfRole = async (page: Page, role: string): Promise<string[]> => ((await shareModel(page))?.texts ?? []).filter((t) => t.role === role).map((t) => t.text);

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
/**
 * The image the preview draws, as the canvas holds it. A screenshot of the preview also takes in
 * its rounded corners, whose edge blends with what the page shows behind them, so two screenshots
 * of the same image can differ there; the canvas's own pixels do not.
 */
export const drawnImage = (dialog: Locator) => preview(dialog).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL("image/png"));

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

// ---- Groups and the trip route (PR 7)

export const groupBlock = (dialog: Locator, id: string) => dialog.locator(`[data-share-group="${id}"]`);
export const groupBox = (dialog: Locator, name: string) => dialog.getByRole("checkbox", { name, exact: true });
export const openStops = (block: Locator) => block.getByRole("button", { name: /^Show \d+ stops$/ });
export const closeStops = (block: Locator) => block.getByRole("button", { name: "Hide stops", exact: true });
/** Step 2's "Photo" row for a postcard. */
export const photoRow = (dialog: Locator) => dialog.getByRole("group", { name: "Photo", exact: true });
export const photoChoice = (dialog: Locator, n: number, title: string) => photoRow(dialog).getByRole("button", { name: `Photo ${String(n)} of ${title}`, exact: true });

/** Whether the photo boxes of the model cover the whole image, with no overlap. */
export function tilesCover(model: ShareModel): boolean {
  const boxes = model.photos.map((p) => p.box);
  const area = boxes.reduce((sum, b) => sum + b.width * b.height, 0);
  const inside = boxes.every((b) => b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= model.width + 0.5 && b.y + b.height <= model.height + 0.5);
  const apart = boxes.every((a, i) => boxes.every((b, j) => j <= i || a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5));
  return inside && apart && Math.abs(area - model.width * model.height) / (model.width * model.height) < 0.002;
}

const atChina = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
let chinaHashes = 0;
const chinaPhoto = (id: string, logId: string, date: string, hhmm: string, at?: { lat: number; lng: number }) => {
  chinaHashes += 1;
  return {
    id,
    logId,
    contentHash: String(chinaHashes).padStart(12, "c").padEnd(64, "e"),
    time: atChina(date, hhmm),
    timeSource: "metadata",
    coords: at ? { kind: "present", lat: at.lat, lng: at.lng } : { kind: "absent" },
  };
};

interface ChinaStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  date: string;
  hhmm: string;
  title?: string;
}

/** The palace's halls, 15 minutes apart from 09:00 on Sat 5 Dec: the group 故宫博物院's 11 stops. */
const palaceStops: ChinaStop[] = [
  ["fc1", "Meridian Gate", 39.913],
  ["fc2", "Gate of Supreme Harmony", 39.9145],
  ["fc3", "Hall of Supreme Harmony", 39.916],
  ["fc4", "Hall of Central Harmony", 39.9168],
  ["fc5", "Hall of Preserving Harmony", 39.9176],
  ["fc6", "Gate of Heavenly Purity", 39.919],
  ["fc7", "Palace of Heavenly Purity", 39.92],
  ["fc8", "Hall of Union", 39.9207],
  ["fc9", "Palace of Earthly Tranquility", 39.9213],
  ["fc10", "Imperial Garden", 39.9225],
  ["fc11", "Gate of Divine Prowess", 39.924],
].map(([id, name, lat], i) => {
  const minutes = 9 * 60 + i * 15;
  return { id: String(id), name: String(name), lat: Number(lat), lng: 116.397, date: "2026-12-05", hhmm: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}` };
});

const chinaStops: ChinaStop[] = [
  { id: "tam", name: "Tiananmen Square", lat: 39.9055, lng: 116.3976, date: "2026-12-05", hhmm: "08:30" },
  ...palaceStops,
  { id: "jingshan", name: "Jingshan Park", lat: 39.9255, lng: 116.3966, date: "2026-12-05", hhmm: "13:00" },
  { id: "heaven", name: "Temple of Heaven", lat: 39.8822, lng: 116.4066, date: "2026-12-06", hhmm: "09:00" },
  { id: "lama", name: "Lama Temple", lat: 39.947, lng: 116.417, date: "2026-12-06", hhmm: "11:00" },
  { id: "hutong", name: "Nanluoguxiang", lat: 39.937, lng: 116.403, date: "2026-12-06", hhmm: "14:00" },
  { id: "duck", name: "Quanjude", title: "Peking duck", lat: 39.899, lng: 116.397, date: "2026-12-06", hhmm: "19:00" },
  { id: "wall", name: "Mutianyu Great Wall", lat: 40.4319, lng: 116.5704, date: "2026-12-07", hhmm: "10:00" },
  { id: "summer", name: "Summer Palace", lat: 39.9999, lng: 116.2755, date: "2026-12-07", hhmm: "15:30" },
  { id: "bund", name: "The Bund", lat: 31.24, lng: 121.49, date: "2026-12-08", hhmm: "10:00" },
  { id: "yuyuan", name: "Yu Garden", lat: 31.2272, lng: 121.4921, date: "2026-12-08", hhmm: "12:00" },
  { id: "nanjing", name: "Nanjing Road", lat: 31.235, lng: 121.475, date: "2026-12-08", hhmm: "15:00" },
  { id: "tower", name: "Shanghai Tower", lat: 31.2335, lng: 121.5055, date: "2026-12-08", hhmm: "18:00" },
  { id: "tianzifang", name: "Tianzifang", lat: 31.21, lng: 121.469, date: "2026-12-09", hhmm: "10:00" },
  { id: "jingan", name: "Jing'an Temple", lat: 31.2235, lng: 121.445, date: "2026-12-09", hhmm: "12:00" },
  { id: "zhujiajiao", name: "Zhujiajiao", lat: 31.109, lng: 121.05, date: "2026-12-09", hhmm: "15:00" },
];

/**
 * Five days in China, Sat 5 to Wed 9 Dec 2026 at +08:00, 26 logs, each at its own named place with
 * one photo, except:
 * - "Hall of Supreme Harmony" (fc3), with two photos;
 * - "Peking duck" (at Quanjude, Sun 6 Dec 19:00), with three: duck-1 with no coordinates, then
 *   duck-2 and duck-3 placed from their own, so its cover is duck-2 (the timeline's cover rule).
 * Day 1, Beijing: Tiananmen Square 08:30; the group 故宫博物院 over its 11 halls, 09:00 to 11:30
 * (Meridian Gate first, Gate of Divine Prowess last), recorded as its first and last stop; Jingshan
 * Park 13:00. Day 2, Beijing: Temple of Heaven, Lama Temple, Nanluoguxiang (all within a few km),
 * Peking duck. Day 3: Mutianyu Great Wall (about 65 km out), Summer Palace. Day 4, Shanghai, about
 * 1,070 km away: The Bund, Yu Garden, Nanjing Road, Shanghai Tower. Day 5: Tianzifang, Jing'an
 * Temple, Zhujiajiao. 29 photos, every one with a copy on the device.
 */
export function chinaTrip(): StoredTripJson & { groups: { id: string; name: string; logs: string[]; cover?: string }[] } {
  chinaHashes = 0;
  const photos = chinaStops.flatMap((s) => {
    if (s.id === "duck") return [chinaPhoto("duck-1", "duck", s.date, "19:00"), chinaPhoto("duck-2", "duck", s.date, "19:10", s), chinaPhoto("duck-3", "duck", s.date, "19:20", s)];
    if (s.id === "fc3") return [chinaPhoto("fc3-1", "fc3", s.date, s.hhmm, s), chinaPhoto("fc3-2", "fc3", s.date, s.hhmm.replace(/:(\d\d)$/, (_, m: string) => `:${String(Number(m) + 5).padStart(2, "0")}`), s)];
    return [chinaPhoto(`${s.id}-1`, s.id, s.date, s.hhmm, s)];
  });
  return {
    schemaVersion: 1,
    trip: { id: "china", name: "China", homeZone: "Asia/Shanghai" },
    places: chinaStops.map((s) => ({ id: `p-${s.id}`, lat: s.lat, lng: s.lng, name: s.name, source: "search" })),
    logs: chinaStops.map((s) => ({ id: s.id, time: atChina(s.date, s.hhmm), createdAt: atChina(s.date, s.hhmm).instant, placeId: `p-${s.id}`, ...(s.title ? { title: s.title } : {}) })),
    photos,
    groups: [{ id: "palace", name: "故宫博物院", logs: ["fc1", "fc11"] }],
  };
}

const scenes = ["scene-skyline.jpg", "scene-mountain.jpg", "scene-hill.jpg", "scene-sunset.jpg", "scene-gate.jpg", "scene-sea.jpg"];

/** Writes chinaTrip() with a scene copy for every photo, and opens it. */
export async function openChina(page: Page, trip: StoredTripJson = chinaTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p, i) => [p.id, scenes[i % scenes.length] ?? "scene-sea.jpg"])));
}

/** Goes from step 1 to step 2. */
export async function next(page: Page): Promise<Locator> {
  await stepOne(page).getByRole("button", { name: "Next", exact: true }).click();
  const two = stepTwo(page);
  await expect(two).toBeVisible();
  return two;
}

/** A screenshot once the image is ready, so it shows the buttons as a user can use them. */
export async function shareShot(page: Page, name: string): Promise<void> {
  // A city that answers late redraws the image, so wait until the image has stayed the same a while.
  const modelNow = () => page.evaluate(() => JSON.stringify((window as unknown as { shareModel?: unknown }).shareModel ?? null));
  let last = await modelNow();
  await expect.poll(async () => {
    const now = await modelNow();
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [400] }).toBe(true);
  const ready = page.getByRole("dialog").getByRole("button", { name: /^(Share|Download)$/ });
  if (await ready.count()) await expect(ready.first()).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
}
