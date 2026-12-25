import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { backToTrip, openTodo, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-name-unnamed.spec.ts and one-name-unnamed.spec.ts.

// ---- The fake points of interest

export interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}

interface PoiCall {
  points: { lat: number; lng: number }[];
  options: { names: string };
}

interface FakePointsOfInterest {
  calls: PoiCall[];
  answer(candidates: Candidate[], afterMs?: number): void;
  fail(error: Error | undefined): void;
}

export type FakeWindow = Window & { pointsOfInterest?: FakePointsOfInterest };

export const missing = "No fake points of interest on window.pointsOfInterest: src/main.tsx puts fakePointsOfInterest() there in e2e mode";

/** Tells the fake what every later ask finds, answered `afterMs` later. */
export const answerPoi = (page: Page, candidates: Candidate[], afterMs = 0) =>
  page.evaluate(({ candidates, afterMs, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.answer(candidates, afterMs);
  }, { candidates, afterMs, missing });

/** Every ask the fake was given, in order. */
export const poiCalls = (page: Page): Promise<PoiCall[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as PoiCall[];
  }, missing);

const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };

const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };

// ---- The trip: two days in Shanghai, December 2026

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

const dec3 = "2026-12-03";

const dec4 = "2026-12-04";

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}

export const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };

const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

export const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };

const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred" };

let hashes = 0;

const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "5").padEnd(64, "c"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: lane, unnamed, no candidates, 14:20 with two photos; corner, unnamed, with
 *   two candidates, 16:05, one photo; The Bund, 18:30, one photo;
 * - Day 2, Fri 4 Dec: alley, a point picked by hand and never named, 11:10, one photo; back at the
 *   lane at 15:00, one photo; "Tea" at a quiet unnamed place at 17:00, written by hand, no photos.
 * Three places to name (lane, corner, alley); the to-do count is their five photos.
 */
export const shanghai = {
  schemaVersion: 1,
  trip: { id: "shanghai-walk", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
  places: [lane, corner, bund, alley, quiet],
  logs: [
    { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
    { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
    { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
    { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
    { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
    { id: "tea", time: at(dec4, "17:00"), createdAt: stamp, placeId: "quiet", description: "Tea" },
  ],
  photos: [
    photo("l1", "lane-1", dec3, "14:20", lane),
    photo("l2", "lane-1", dec3, "14:25", lane),
    photo("c1", "corner-1", dec3, "16:05", corner),
    photo("b1", "bund-1", dec3, "18:30", bund),
    photo("a1", "alley-1", dec4, "11:10", alley),
    photo("l3", "lane-2", dec4, "15:00", lane),
  ],
} satisfies StoredTripJson;

export async function openShanghai(page: Page): Promise<void> {
  await storeTrip(page, shanghai, Object.fromEntries(shanghai.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];

export const savedPlace = async (page: Page, id: string) => (await savedPlaces(page)).find((p) => p.id === id);

// ---- What the screens offer

export const card = logById;

export const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");

export const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");

/** A row of "Name places", by its first visit's time. */
export const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });

export const laneRow = (page: Page) => rowAt(page, "14:20");

export const lookUpAgain = (where: Locator) => where.getByRole("button", { name: "Look up again", exact: true });

export const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const leftLine = (page: Page) => page.locator(".todo-title p");

/** A place's pin, by the start of its name ("31.208, 121.464, 2 visits"). */
export const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });

export const noneFound = "No nearby place found";

export const assistantButton = (page: Page) => page.getByRole("button", { name: "Name places with an assistant", exact: true });

export const sheet = (page: Page) => page.getByRole("dialog", { name: "Name places with an assistant", exact: true });

export const sheetButton = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });

export const leavesTitle = "Everything that leaves the app";

export const copied = "Copied. Paste it into your assistant, then come back with its answer.";

export const noList = "No list of names found in this answer.";

export const leavingBox = (page: Page): Locator => {
  const s = sheet(page);
  return s.getByRole("textbox", { name: leavesTitle }).or(s.getByRole("region", { name: leavesTitle })).or(s.getByRole("group", { name: leavesTitle }));
};

export const boxText = (page: Page) => leavingBox(page).evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : (el as HTMLElement).innerText));

export const answerBox = (page: Page) => sheet(page).getByRole("textbox", { name: /answer|reply/i });

export const checkButton = (page: Page, n: number) => sheetButton(page, `Check ${String(n)} names`);

export async function openSheet(page: Page): Promise<void> {
  await openTodo(page);
  await assistantButton(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Back on the trip page, wherever closing the sheet led. */
export async function toTrip(page: Page): Promise<void> {
  await expect(sheet(page)).toHaveCount(0);
  if (await todoHeading(page).isVisible()) await backToTrip(page);
}

/**
 * Holds writing trip.json while `holdSaving` is set, until `releaseSaving()`, and then fails it while
 * `failSaving` is set, as a slow and then full disk would.
 */
export async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      return create.call(this, options);
    };
  });
}

// ---- Naming places with an assistant

export const reply = `I searched the web and OpenStreetMap for each point.

\`\`\`json
[
  {"id": "lane", "name": "Tianzifang", "kind": "Shopping lanes", "found": true, "source": "https://example.com/tianzifang", "sure": true},
  {"id": "corner", "name": null, "kind": null, "found": false, "source": null, "sure": false},
  {"id": "alley", "name": "Wukang Road Café", "found": true, "sure": false},
  {"id": "elsewhere", "name": "Yu Garden", "kind": "Garden", "found": true, "source": "https://example.com/yu", "sure": true}
]
\`\`\`

I could not find anything at the second point.`;

export async function startCheck(page: Page, answer: string, names: number): Promise<void> {
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(answer);
  await checkButton(page, names).click();
  await expect(sheet(page)).toContainText(`1 of ${String(names)}`);
}
