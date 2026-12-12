import { expect, test, type Page } from "@playwright/test";
import { createTrip, fixturePaths, imported, importFiles, savedTrip, type Saved, type TripJson } from "./import-helpers";
import { shot } from "./pick-helpers";
import { decodeCounts, failPhotoWorkerLoad, photoWork, watchPhotoWork } from "./worker-helpers";

// spec/features/photo-import.md, "Choosing photos": photos are read, and their stored copies
// written, a few at once in the background, away from the screen, so the map, panel and progress
// keep responding during a large import. spec/platform.md, "Work in the background": where the
// worker exists but fails to start, the import still completes on the page, with the same result,
// and its summary says the background photo reader could not start, with the error a click away
// ("When something fails"; implementation-guidelines.md, "Errors"). A browser with no background
// workers at all cannot draw the map either, so that silent case is tested in
// tests/photo-workers.test.ts only.
//
// Where the work ran is seen through stand-ins for the browser's decoder, on the page and in the
// photo worker (worker-helpers.ts): a photo decoded in the worker was read there.

// The fixtures' zone, so their times read as the spec says.
test.use({ timezoneId: "Asia/Taipei" });
test.setTimeout(120_000);

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const importedNames = imported.map((f) => f.file);
const once = Object.fromEntries(importedNames.map((n) => [n, 1]));
const never = Object.fromEntries(importedNames.map((n) => [n, 0]));
const startLine = /^Couldn't start the background photo reader, so this import ran more slowly: /;

/**
 * trip.json with what differs between two imports of the same photos taken out: the ids made at
 * random, which stand instead for what they name (a place by its point, a log by its photos), and
 * when each log was made. Lists are put in the order of what they hold.
 */
function comparable(t: TripJson) {
  const placeKey = new Map(t.places.map((p) => [p.id, `place ${String(p.lat)},${String(p.lng)}`]));
  const logKey = new Map(
    t.logs.map((l) => {
      const hashes = t.photos.filter((p) => p.logId === l.id).map((p) => p.contentHash).sort();
      return [l.id, `log ${hashes.join("+") || l.time.instant}`];
    }),
  );
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => k !== "createdAt")
        .map(([k, v]) => {
          if (k === "placeId") return [k, placeKey.get(v as string)];
          if (k === "logId") return [k, logKey.get(v as string)];
          return [k, strip(v)];
        }),
    );
  };
  const byKey = <T,>(items: T[], key: (item: T) => string) => [...items].sort((a, b) => key(a).localeCompare(key(b)));
  const without = (o: object, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
  return {
    trip: without(t.trip, "id"),
    places: byKey(t.places, (p) => placeKey.get(p.id) ?? "").map((p) => ({ ...(strip(p) as object), id: placeKey.get(p.id) })),
    logs: byKey(t.logs, (l) => logKey.get(l.id) ?? "").map((l) => ({ ...(strip(l) as object), id: logKey.get(l.id) })),
    photos: byKey(t.photos, (p) => p.contentHash).map((p) => without(strip(p) as object, "id")),
  };
}

/**
 * What the import's summary says, the line about the background photo reader left out: its
 * heading, lines and the photos it names, and the error the damaged photo could not be read with.
 */
async function summaryOf(page: Page) {
  const dialog = summary(page);
  await expect(dialog).toBeVisible();
  const lines = (await dialog.locator("h1, h2, h3, p, li").allInnerTexts()).filter((t) => !startLine.test(t));
  const damaged = dialog.getByRole("listitem").filter({ hasText: "damaged.jpg" });
  await damaged.getByRole("button", { name: "View details" }).click();
  const details = await dialog.locator("pre").innerText();
  await damaged.getByRole("button", { name: "Hide details" }).click();
  // Leaving out when it happened, which differs between any two imports.
  const damagedError = details.split("\n").filter((l) => !l.startsWith("Time:"));
  return { lines, damagedError };
}

interface Run {
  saved: Saved;
  shown: Awaited<ReturnType<typeof summaryOf>>;
  work: Awaited<ReturnType<typeof photoWork>>;
}

/** Creates a trip, imports the whole fixture set, and gives what was saved, shown and where it ran. */
async function importWholeSet(page: Page): Promise<Run> {
  await createTrip(page);
  await importFiles(page, fixturePaths());
  const saved = await savedTrip(page);
  const shown = await summaryOf(page);
  return { saved, shown, work: await photoWork(page) };
}

/** Empties the browser's file storage, so the next trip made is the only one. */
async function forgetTrips(page: Page) {
  await page.evaluate(async () => {
    const top = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names: string[] = [];
    for await (const name of top.keys()) names.push(name);
    for (const name of names) await top.removeEntry(name, { recursive: true });
  });
}

/** Imports the whole set with the background worker, as the reference the page's import must match. */
async function referenceImport(page: Page): Promise<Run> {
  await watchPhotoWork(page);
  const run = await importWholeSet(page);
  expect(decodeCounts(run.work.worker, importedNames), "the reference import ran in the background worker").toEqual(once);
  await forgetTrips(page);
  return run;
}

/** Checks two imports of the whole set gave the same trip, the same copies and the same summary. */
function expectSameImport(actual: Run, reference: Run) {
  expect(comparable(actual.saved.tripJson)).toEqual(comparable(reference.saved.tripJson));
  expect(Object.keys(actual.saved.photos).sort()).toEqual(Object.keys(reference.saved.photos).sort());
  for (const [name, bytes] of Object.entries(reference.saved.photos)) expect(actual.saved.photos[name], `the copy ${name}`).toBe(bytes);
  expect(actual.shown).toEqual(reference.shown);
}

test("imports the whole fixture set with each photo read in the background, not on the page", async ({ page }) => {
  await watchPhotoWork(page);
  const run = await importWholeSet(page);

  // Each photo the trip keeps was decoded once, in the worker; none on the page.
  expect(decodeCounts(run.work.worker, importedNames)).toEqual(once);
  expect(decodeCounts(run.work.page, importedNames)).toEqual(never);
  expect(run.work.page.filter((d) => d.name !== undefined), "no chosen file decoded on the page").toEqual([]);
  // The stored copies were not encoded on the page either.
  expect(run.work.pageEncodes).toEqual([]);

  // The trip as saved is the fixture set's.
  expect(run.saved.tripIds).toHaveLength(1);
  expect(run.saved.tripJson.photos).toHaveLength(imported.length);
  expect(new Set(run.saved.tripJson.photos.map((p) => p.contentHash)).size).toBe(imported.length);
  expect(Object.keys(run.saved.photos)).toHaveLength(imported.length);
  await expect(summary(page)).not.toContainText("background photo reader");
});

test("imports the same trip and copies on the page when the background worker fails to load, and says so in the summary", async ({ page }) => {
  const reference = await referenceImport(page);

  await failPhotoWorkerLoad(page);
  const run = await importWholeSet(page);

  // The page did the work: every photo the trip keeps was decoded there.
  expect(decodeCounts(run.work.page, importedNames)).toEqual(once);
  expectSameImport(run, reference);

  // Beside the usual summary, a line says the background reader could not start and why, the
  // whole error a click away.
  const dialog = summary(page);
  const line = dialog.getByText(startLine);
  await expect(line).toHaveCount(1);
  await expect(line).toHaveText(new RegExp(`${startLine.source}\\S`));
  const block = line.locator("xpath=..");
  await block.getByRole("button", { name: "View details" }).click();
  await expect(block.locator("pre")).toContainText("Couldn't start the background photo reader");
  await expect(block.getByRole("button", { name: "Copy error" })).toBeVisible();
  await shot(page, "worker-load-failed-summary.png");

  // It stays true for the page: a later import says it too.
  await dialog.getByRole("button", { name: "Close" }).click();
  await importFiles(page, fixturePaths(["visit-a-burst.jpg"]));
  await expect(summary(page).getByText(startLine)).toHaveCount(1);
});
