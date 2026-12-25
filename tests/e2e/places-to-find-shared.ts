import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { backToTrip, openTodo, todoHeading, type EditLog } from "./edit-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-places-to-find.spec.ts and one-places-to-find.spec.ts.

const now = new Date("2026-10-21T04:00:00Z");

// ---- The trip: a day in Arashiyama with three places to find, one visited twice.

export const station = { id: "station", lat: 35.0172, lng: 135.6777, name: "Arashiyama Station", source: "manual" };

const temple = { id: "temple", lat: 35.0158, lng: 135.6737, name: "Tenryu-ji", source: "manual" };

export const kissa = { name: "Kissa Master", area: "Arashiyama" };

export type FindLog = EditLog & { toFind?: { name: string; area?: string } };

const time = (instant: string, zone: string, zoneSource: string) => ({ instant, zone, zoneSource });

const findLog = (id: string, t: ReturnType<typeof time>, fields: Partial<FindLog> = {}): FindLog => ({ id, time: t, createdAt: "2026-10-19T00:00:00Z", ...fields });

/**
 * Kyoto finds, home zone Taipei:
 * - Day 1, Tue 20 Oct: Arashiyama Station 10:00 (+09:00); "Kissa Master" in Arashiyama, typed at
 *   12:00 in Taipei; Tenryu-ji 14:00 (+09:00);
 * - Day 2, Wed 21 Oct: "Tofu stall" with no area, typed at 10:00 in Taipei; " kissa master" in
 *   "ARASHIYAMA " at 15:00 (+09:00), holding one photo: the same row as the first;
 * - Day 3, Thu 22 Oct: "Bamboo shop" in Sagano, typed at 11:00 in Taipei.
 * Three rows to find; the to-do count is 4, one per log, the visit with a photo counting its photo.
 */
export const findTrip = {
  schemaVersion: 1,
  trip: { id: "kyoto-finds", name: "Kyoto finds", homeZone: "Asia/Taipei" },
  places: [station, temple],
  logs: [
    findLog("station", time("2026-10-20T01:00:00Z", "+09:00", "metadata"), { placeId: "station" }),
    findLog("kissa", time("2026-10-20T04:00:00Z", "Asia/Taipei", "trip"), { toFind: kissa }),
    findLog("temple", time("2026-10-20T05:00:00Z", "+09:00", "metadata"), { placeId: "temple" }),
    findLog("stall", time("2026-10-21T02:00:00Z", "Asia/Taipei", "trip"), { toFind: { name: "Tofu stall" } }),
    findLog("kissa-again", time("2026-10-21T06:00:00Z", "+09:00", "metadata"), { toFind: { name: " kissa master", area: "ARASHIYAMA " } }),
    findLog("shop", time("2026-10-22T03:00:00Z", "Asia/Taipei", "trip"), { toFind: { name: "Bamboo shop", area: "Sagano" } }),
  ],
  photos: [
    { id: "p1", logId: "kissa-again", contentHash: "c0ffee".padEnd(64, "0"), time: time("2026-10-21T06:00:00Z", "+09:00", "metadata"), timeSource: "metadata", coords: { kind: "absent" } },
  ],
};

export async function openFindTrip(page: Page): Promise<void> {
  await page.clock.setFixedTime(now);
  await storeTrip(page, findTrip, { p1: "no-gps.jpg" });
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

// ---- What the screens offer

export const noPoint = "No point on the map";

/** A place's pin, by the start of its name ("Kissa Master, 2 visits"). */
export const pinOf = (page: Page, name: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });

export const findGroup = (page: Page) => page.getByRole("heading", { name: /^Places to find · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");

export const findRows = (page: Page) => findGroup(page).getByRole("listitem");

export const findButton = (page: Page) => page.getByRole("button", { name: "Find points with an assistant", exact: true });

export const sheet = (page: Page) => page.getByRole("dialog", { name: "Find points with an assistant", exact: true });

export const sheetButton = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });

export const leavesTitle = "Everything that leaves the app";

export const copied = "Copied. Paste it into your assistant, then come back with its answer.";

/** The box of everything that leaves the app. */
export const leavingBox = (page: Page): Locator => {
  const s = sheet(page);
  return s.getByRole("textbox", { name: leavesTitle }).or(s.getByRole("region", { name: leavesTitle })).or(s.getByRole("group", { name: leavesTitle }));
};

export const answerBox = (page: Page) => sheet(page).getByRole("textbox", { name: /answer|reply/i });

export const checkButton = (page: Page, n: number) => sheetButton(page, `Check ${String(n)} points`);

export async function openSheet(page: Page): Promise<void> {
  await openTodo(page);
  await findButton(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Back on the trip page, wherever closing the sheet led. */
export async function toTrip(page: Page): Promise<void> {
  await expect(sheet(page)).toHaveCount(0);
  if (await todoHeading(page).isVisible()) await backToTrip(page);
}

/**
 * Holds writing trip.json while `holdSaving` is set, until `releaseSaving()`, and then fails it while
 * `failSaving` is set, as a slow and then full disk would. It stands in for the browser's file
 * storage, not for any of the app's code.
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

// ---- The answer, the check, and what it adds

export const reply = `Here is what I found.

\`\`\`json
[
  {"id": "kissa", "name": "喫茶マスター", "lat": 35.015, "lng": 135.678, "found": true, "source": "https://tabelog.example/kissa", "sure": true},
  {"id": "stall", "name": null, "lat": null, "lng": null, "found": false, "source": null, "sure": false},
  {"id": "ramen-9", "name": "Ramen Kagetsu", "lat": 35.01, "lng": 135.68, "found": true, "source": "https://example.com/ramen", "sure": true},
  {"id": "shop", "lat": 35.02, "lng": 135.67, "found": true, "sure": false}
]
\`\`\`

The bamboo shop's point is my best guess.`;

export async function startCheck(page: Page, answer: string, points: number): Promise<void> {
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(answer);
  await checkButton(page, points).click();
  await expect(sheet(page)).toContainText(`1 of ${String(points)}`);
}
