// Shared steps for the import specs: create a trip, import the fixture set through the file
// picker as a user would, and read back what the app saved in the browser's file storage.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, utimesSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { standInForPhotoWorker, type WorkerGate } from "./worker-helpers";
import { unstamped } from "../unstamped";

/** One fixture and what importing it should give (scripts/make-photo-fixtures.mjs). */
export interface Fixture {
  file: string;
  outcome: "placed" | "estimated" | "to-place" | "duplicate" | "unsupported" | "unreadable" | "not-a-photo";
  coords?: "present" | "absent" | "stripped";
  captureTime?: boolean;
  zoneOffset?: boolean;
  modifiedAt?: string;
  todo?: string[];
  localTime?: string;
  zone?: string;
  zoneSource?: string;
  spot?: "A" | "B" | "C" | "D" | "K";
  /** The log it ends up in: fixtures with the same `log` share one. */
  log?: string;
  duplicateOf?: string;
  format?: string;
  width?: number;
  height?: number;
  /** False for a photo left out of the whole set, selected only by a test naming it. */
  wholeSet?: boolean;
  /** The camera its metadata names, as one text ("SONY ILCE-6000"), when it names one. */
  camera?: string;
}

const fixtureDir = new URL("../fixtures/photos/", import.meta.url);
const allFixtures = JSON.parse(readFileSync(new URL("manifest.json", fixtureDir), "utf8")) as Fixture[];
/** The whole set, as most import tests select it. */
const fixtures = allFixtures.filter((f) => f.wholeSet !== false);
export const fixtureBytes = (file: string) => readFileSync(new URL(file, fixtureDir));

/** The fixtures that become a photo of the trip. */
export const imported = fixtures.filter((f) => ["placed", "estimated", "to-place"].includes(f.outcome));
export const count = (outcome: Fixture["outcome"]) => fixtures.filter((f) => f.outcome === outcome).length;

/** A log the whole fixture set should give (spec/features/photo-import.md, "One log per visit"). */
export interface ExpectedLog {
  name: string;
  /** Its photos, in time order. */
  files: Fixture[];
  /** "10:00", the time of its first photo, and "10:40", of its last. */
  first: string;
  last: string;
  estimated: number;
  todo: string[];
}

/** The logs `of` (the whole fixture set by default) should give, in time order. */
export function expectedLogs(of: Fixture[] = imported): ExpectedLog[] {
  const names = [...new Set(of.map((f) => f.log ?? f.file))];
  return names
    .map((name) => {
      const files = of.filter((f) => (f.log ?? f.file) === name).sort((a, b) => (a.localTime ?? "").localeCompare(b.localTime ?? ""));
      const [head] = files;
      if (!head) throw new Error(`no fixture in log ${name}`);
      return {
        name,
        files,
        first: clock(head),
        last: clock(files.at(-1) ?? head),
        estimated: files.filter((f) => f.outcome === "estimated").length,
        todo: [...new Set(files.flatMap((f) => f.todo ?? []))].sort(),
      };
    })
    .sort((a, b) => a.first.localeCompare(b.first));
}

/**
 * Checks what a log's card says of its time and photos (spec/features/timeline.md, "Layout"):
 * "10:00 – 10:40" and "5 photos" for a log of several photos, "20:00" and "1 photo" for one.
 */
export async function expectCardMeta(card: Locator, log: ExpectedLog) {
  const several = log.files.length > 1;
  await expect(card, `log ${log.name}: time`).toContainText(several ? `${log.first} – ${log.last}` : log.first);
  if (!several) await expect(card, `log ${log.name}: one time`).not.toContainText(`${log.first} – `);
  await expect(card.locator(".photo-count"), `log ${log.name}: photos`).toHaveText(several ? `${String(log.files.length)} photos` : "1 photo");
}

/** Where spots A to D of the fixtures are, in Taipei, and spot K, in Kaohsiung. */
export const spots = {
  A: { lat: 25 + 2 / 60, lng: 121.5 },
  B: { lat: 25 + 4 / 60, lng: 121.5 },
  C: { lat: 25 + 1 / 60, lng: 121.5 },
  D: { lat: 25 + 1 / 60, lng: 121 + 31 / 60 },
  K: { lat: 22 + 37 / 60, lng: 120.3 },
};

export const sha256 = (file: string) => createHash("sha256").update(fixtureBytes(file)).digest("hex");

/** The name the reduced copy of a fixture is saved under (spec/trip-format.md, "Layout"). */
export function copyName(f: Fixture): string {
  const hash = sha256(f.file).slice(0, 12);
  if (!f.captureTime || f.localTime === undefined) return `undated_${hash}.jpg`;
  return `${f.localTime.replace(" ", "_").replaceAll(":", "-")}_${hash}.jpg`;
}

/**
 * Fixture paths to select, the whole set or the fixtures named in `files`, with the no-metadata
 * file's modification time set so its time is known.
 *
 * The copies go in a folder named by the test's id, not in its output folder, which is named by
 * the test's title: a title holding a character beyond ASCII ("Placing photos…") puts it in the
 * path, and Chromium drops a chosen file whose path it cannot read in the machine's locale (a
 * plain "C" or "POSIX" one), so the import would be one file short.
 */
export function fixturePaths(files?: string[]): string[] {
  const info = test.info();
  const dir = `${info.project.outputDir}/uploads/${info.testId}-${String(info.repeatEachIndex)}-${String(info.retry)}`;
  mkdirSync(dir, { recursive: true });
  const chosen = files === undefined ? fixtures : allFixtures.filter((f) => files.includes(f.file));
  return chosen.map((f) => {
    const source = fileURLToPath(new URL(f.file, fixtureDir));
    if (f.modifiedAt === undefined) return source;
    const copy = `${dir}/${f.file}`;
    copyFileSync(source, copy);
    const seconds = Date.parse(f.modifiedAt) / 1000;
    utimesSync(copy, seconds, seconds);
    return copy;
  });
}

export const tripName = "Taipei day";

/** Opens the app with no trip and creates one, keeping the prefilled home zone. */
export async function createTrip(page: Page, name = tripName) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

// ---- Adding to a trip (spec/features/timeline.md, "Layout", "Adding to a trip").
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - an empty trip shows, where the timeline would be, "No photos yet", a button "Import photos" and
//   "Add a place by hand" (a link, or a button drawn as one), and nothing else; the map shows
//   "Your places will appear here";
// - a trip with a log has the add control, a button named "Add to this trip" at both sizes: on a
//   phone it shows "+" (and "×" while its menu is open), on a desktop "Add". It opens the add menu,
//   "Import photos" and "Add a place".

/** The button that opens the trip's add menu: the phone's "+", the desktop's "Add". */
export const addControl = (page: Page) => page.getByRole("button", { name: "Add to this trip" });
/** The empty trip's panel: the block around "No photos yet" that holds its "Import photos". */
export const emptyPanel = (page: Page) =>
  page.getByText("No photos yet", { exact: true }).locator("xpath=ancestor::*[.//button[normalize-space()='Import photos' or @aria-label='Import photos']][1]");
export const emptyImport = (page: Page) => emptyPanel(page).getByRole("button", { name: "Import photos", exact: true });
/** "Add a place by hand": a link, or a button drawn as one. */
export const emptyAddPlace = (page: Page) =>
  emptyPanel(page).getByRole("link", { name: "Add a place by hand", exact: true }).or(emptyPanel(page).getByRole("button", { name: "Add a place by hand", exact: true }));

/**
 * Starts the device's photo picker the way the trip offers it: the empty trip's "Import photos",
 * else "Import photos" in the add menu. Selects `paths` and returns once they are chosen.
 */
export async function chooseImport(page: Page, paths: string[]): Promise<void> {
  await expect(addControl(page).or(emptyImport(page)).filter({ visible: true }).first(), "the trip offers importing").toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  if (await emptyImport(page).isVisible()) await emptyImport(page).click();
  else {
    await addControl(page).click();
    await page.getByText("Import photos", { exact: true }).click();
  }
  const picker = await chooser;
  expect(picker.isMultiple()).toBe(true);
  await picker.setFiles(paths);
}

// ---- An import's progress (spec/features/timeline.md, "Adding to a trip"; photo-import.md,
// "Choosing photos"). While photos import, a panel takes the place of the empty panel, or of the
// cards: a heading "Importing photos", how many files are done ("58 of 100") and a bar, a
// progressbar named "Importing photos"; then the heading "Placing photos…" until the summary opens.

/** The import's progress: the block around its heading that holds its bar. */
export const importProgress = (page: Page) =>
  page
    .getByRole("heading", { name: /^(Importing photos|Placing photos…)$/ })
    .locator("xpath=ancestor::*[.//progress or .//*[@role='progressbar']][1]");
/** The bar while files are read, named "Importing photos". */
export const progressBar = (page: Page) => page.getByRole("progressbar", { name: "Importing photos" });
/** "58 of 100" in the progress panel. */
export const progressCount = (page: Page) => importProgress(page).getByText(/^\d+ of \d+$/);

/**
 * Checks that adding waits while the trip has work running or "Add a place" is open: the empty
 * trip's button and link wait; with a log, the phone's "+" is hidden and the desktop's Add waits.
 * While photos import into an empty trip, the import's progress has the empty panel's place and
 * nothing else offers adding.
 */
export async function expectAddingWaits(page: Page): Promise<void> {
  const phone = test.info().project.name === "phone";
  const add = addControl(page);
  await expect
    .poll(
      async () => {
        if (await emptyPanel(page).isVisible()) return (await emptyImport(page).isDisabled()) && (await emptyAddPlace(page).isDisabled());
        const addShown = (await add.count()) > 0 && (await add.isVisible());
        if (phone) return !addShown;
        if (!addShown) return await importProgress(page).isVisible();
        return await add.isDisabled();
      },
      { message: "adding waits" },
    )
    .toBe(true);
}

/**
 * Starts recording, in order, every state of the import's progress shown: "N of M" while files
 * are read and "Placing photos…" after, since a step can be gone before a test could look for it.
 * Also records any "Importing N of M" text anywhere, which no longer exists.
 */
export async function watchProgress(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    const chip: string[] = [];
    Object.assign(window, { progressSeen: seen, progressChip: chip });
    const look = () => {
      const old = /Importing \d+ of \d+/.exec(document.body.innerText);
      if (old && chip.at(-1) !== old[0]) chip.push(old[0]);
      for (const bar of document.querySelectorAll("progress, [role=progressbar]")) {
        let panel: Element | null = bar;
        while (panel && !/Importing photos|Placing photos…/.test((panel as HTMLElement).innerText)) panel = panel.parentElement;
        if (!panel) continue;
        const text = (panel as HTMLElement).innerText;
        const count = /(?:^|\s)(\d+ of \d+)(?:\s|$)/.exec(text);
        const state = text.includes("Placing photos…") ? "Placing photos…" : count?.[1];
        if (state !== undefined && seen.at(-1) !== state) seen.push(state);
      }
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  });
}

/** Every state of the progress seen since `watchProgress`: "N of M" and "Placing photos…", in order. */
export const progressStates = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { progressSeen: string[] }).progressSeen);
/** Every "N of M" seen since `watchProgress`. */
export const progressSeen = async (page: Page): Promise<string[]> => (await progressStates(page)).filter((s) => s !== "Placing photos…");
/** Every "Importing N of M" text, the small chip that is no more, seen since `watchProgress`. */
export const oldProgressSeen = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { progressChip: string[] }).progressChip);

/**
 * Imports `paths` through the file picker, from the empty trip's "Import photos" or the add menu,
 * and returns every "N of M" the progress showed on the way.
 */
export async function importFiles(page: Page, paths: string[]): Promise<string[]> {
  await watchProgress(page);
  await chooseImport(page, paths);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toBeVisible({ timeout: 30_000 });
  return progressSeen(page);
}

/** Creates a trip and imports the whole fixture set into it. */
export async function createTripAndImport(page: Page) {
  await createTrip(page);
  return importFiles(page, fixturePaths());
}

export interface Saved {
  /** The folders at the top of the app's storage: one per trip. */
  tripIds: string[];
  /** Without the change times its saves add, for tests about other things than sync. */
  tripJson: TripJson;
  /** trip.json with everything in it. */
  asWritten: unknown;
  /** Each file in `photos/`, by name, as base64. */
  photos: Record<string, string>;
}

interface Time {
  instant: string;
  zone: string;
  zoneSource: string;
}

export interface TripJson {
  trip: { id: string; name: string; homeZone: string };
  places: { id: string; lat: number; lng: number; name?: string; source: string }[];
  logs: { id: string; placeId?: string; estimated?: string; todo?: string[]; time: Time }[];
  photos: { id: string; logId: string; contentHash: string; time: Time; timeSource: string; estimated?: string; coords: { kind: string; lat?: number; lng?: number } }[];
}

/** Reads the only trip's folder straight from the browser's file storage, not through the app. */
/**
 * The saved trip, read straight from the browser. With more than one trip stored, `name` says which
 * (its trip.json's name); without it, the trip open in the page (`?trip=`), and with none open it is
 * an error, as the browser lists folders in no set order.
 */
export async function savedTrip(page: Page, name?: string): Promise<Saved> {
  const raw = await page.evaluate(async (name) => {
    type Dir = FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names = async (dir: FileSystemDirectoryHandle) => {
      const all: string[] = [];
      for await (const name of (dir as Dir).keys()) all.push(name);
      return all;
    };
    const top = await navigator.storage.getDirectory();
    // A name starting with a dot, as the kept location history's ".history", is never a trip.
    const tripIds = (await names(top)).filter((name) => !name.startsWith("."));
    const open = new URLSearchParams(location.search).get("trip");
    const several = name === undefined && tripIds.length > 1;
    if (several && (open === null || !tripIds.includes(open))) return { tripIds, text: "", photos: {}, several: true };
    let id: string | undefined;
    for (const candidate of tripIds) {
      if (several) { id = open ?? undefined; break; }
      if (name === undefined) { id = candidate; break; }
      const json = await (await (await (await top.getDirectoryHandle(candidate)).getFileHandle("trip.json")).getFile()).text().catch(() => "");
      if (json !== "" && (JSON.parse(json) as { trip?: { name?: string } }).trip?.name === name) { id = candidate; break; }
    }
    if (id === undefined) return { tripIds, text: "", photos: {} };
    const folder = await top.getDirectoryHandle(id);
    // A read that lands during the app's write of trip.json fails; the next one sees the written file.
    const readTrip = async (): Promise<string> => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await (await (await folder.getFileHandle("trip.json")).getFile()).text();
        } catch (e) {
          const busy = e instanceof DOMException && (e.name === "NotFoundError" || e.name === "NotReadableError");
          if (!busy || attempt >= 20) throw e;
          await new Promise((r) => setTimeout(r, 25));
        }
      }
    };
    const text = await readTrip();
    const photos: Record<string, string> = {};
    const photoDir = await folder.getDirectoryHandle("photos").catch(() => undefined);
    for (const name of photoDir ? await names(photoDir) : []) {
      // A copy renamed by the app between the listing and this read is gone under its old name.
      const read = await photoDir?.getFileHandle(name).then(async (h) => (await h.getFile()).arrayBuffer()).catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "NotFoundError") return undefined;
        throw e;
      });
      if (read === undefined) continue;
      const bytes = new Uint8Array(read);
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      photos[name] = btoa(binary);
    }
    return { tripIds, text, photos };
  }, name);
  if ("several" in raw) throw new Error(`${String(raw.tripIds.length)} trips are stored and none is open: name the one to read`);
  if (raw.text === "") throw new Error(name === undefined ? "no trip saved in the browser's file storage" : `no trip named ${name} in the browser's file storage`);
  return { tripIds: raw.tripIds, tripJson: unstamped(JSON.parse(raw.text) as TripJson), asWritten: JSON.parse(raw.text) as unknown, photos: raw.photos };
}

/** The trips' folders at the top of the app's storage, read straight from the browser. */
export async function storedTripIds(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const top = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const all: string[] = [];
    for await (const name of top.keys()) all.push(name);
    // A name starting with a dot, as the kept location history's ".history", is never a trip.
    return all.filter((name) => !name.startsWith("."));
  });
}

/** A log card in the timeline, found by the time it shows. */
const card = (page: Page, time: string) => page.locator("[data-log-id]").filter({ hasText: time });

/** The card of an expected log, found by its first photo's time. */
export const logCard = (page: Page, log: ExpectedLog) => card(page, log.first);

/** The expected log a fixture ends up in. */
export function logOf(file: string, of: Fixture[] = imported): ExpectedLog {
  const log = expectedLogs(of).find((l) => l.files.some((f) => f.file === file));
  if (!log) throw new Error(`${file} is in no expected log`);
  return log;
}

/** "10:20" for a fixture's local time. */
const clock = (f: Fixture) => (f.localTime ?? "").slice(11, 16);

export const fixture = (file: string): Fixture => {
  const f = allFixtures.find((x) => x.file === file);
  if (!f) throw new Error(`no fixture ${file}`);
  return f;
};

/**
 * Holds every read of a file's bytes until `releaseReads` is called, as a slow disk would, so an
 * import or export is still running while the test looks at the notice. It stands in for the
 * browser's file reading, not for any of the app's code, on the page and in the photo worker
 * (worker-helpers.ts).
 */
export async function installReadGate(page: Page) {
  await standInForPhotoWorker(page);
  await page.addInitScript(() => {
    let held = false;
    let waiters: (() => void)[] = [];
    const wait = () => (held ? new Promise<void>((resolve) => waiters.push(resolve)) : Promise.resolve());
    const w = window as unknown as { e2eWorkerGate?: WorkerGate };
    (w.e2eWorkerGate ??= { decode: [], read: [], decodes: [] }).read.push(wait);
    Object.assign(window, {
      holdReads: () => {
        held = true;
      },
      releaseReads: () => {
        held = false;
        for (const resolve of waiters) resolve();
        waiters = [];
      },
    });
    const blob = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ["arrayBuffer", "text", "bytes"]) {
      const original = blob[name];
      if (typeof original !== "function") continue;
      blob[name] = function (this: Blob, ...args: unknown[]) {
        return wait().then(() => original.apply(this, args));
      };
    }
    const originalStream = blob.stream as (this: Blob) => ReadableStream<Uint8Array>;
    Blob.prototype.stream = function (this: Blob) {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const read = () => originalStream.call(this).getReader();
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          await wait();
          reader ??= read();
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        },
      }) as ReturnType<Blob["stream"]>;
    };
    const reader = FileReader.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const name of ["readAsArrayBuffer", "readAsDataURL", "readAsText", "readAsBinaryString"]) {
      const original = reader[name];
      if (typeof original !== "function") continue;
      reader[name] = function (this: FileReader, ...args: unknown[]) {
        void wait().then(() => {
          original.apply(this, args);
        });
      };
    }
    const originalBitmap = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    Object.assign(window, { createImageBitmap: (...args: unknown[]) => wait().then(() => originalBitmap(...args)) });
  });
}

export const holdReads = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { holdReads: () => void }).holdReads();
  });
export const releaseReads = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { releaseReads: () => void }).releaseReads();
  });

/**
 * Holds the browser's decoding of pictures (createImageBitmap) once `holdDecodes` is called, as a
 * slow device would, letting through as many as `allowDecodes` says, so an import stays at a
 * count the test can look at. Reading files' bytes is not held. It stands in for the browser's
 * decoder, not for any of the app's code, on the page and in the photo worker (worker-helpers.ts):
 * `allowDecodes` counts decodes wherever they run.
 */
export async function installDecodeGate(page: Page) {
  await standInForPhotoWorker(page);
  await page.addInitScript(() => {
    let held = false;
    let allowed = 0;
    const waiters: (() => void)[] = [];
    const wake = () => {
      while (waiters.length > 0 && (!held || allowed > 0)) {
        if (held) allowed -= 1;
        waiters.shift()?.();
      }
    };
    Object.assign(window, {
      holdDecodes: () => {
        held = true;
        allowed = 0;
      },
      allowDecodes: (n: number) => {
        allowed += n;
        wake();
      },
      releaseDecodes: () => {
        held = false;
        wake();
      },
    });
    const wait = () => {
      if (!held) return Promise.resolve();
      if (allowed > 0) {
        allowed -= 1;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => waiters.push(resolve));
    };
    const w = window as unknown as { e2eWorkerGate?: WorkerGate };
    (w.e2eWorkerGate ??= { decode: [], read: [], decodes: [] }).decode.push(wait);
    const original = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    Object.assign(window, { createImageBitmap: (...args: unknown[]) => wait().then(() => original(...args)) });
  });
}

export const holdDecodes = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { holdDecodes: () => void }).holdDecodes();
  });
export const allowDecodes = (page: Page, n: number) =>
  page.evaluate((count) => {
    (window as unknown as { allowDecodes: (n: number) => void }).allowDecodes(count);
  }, n);
export const releaseDecodes = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { releaseDecodes: () => void }).releaseDecodes();
  });
