import { expect, test, type Page } from "@playwright/test";
import { fixturePaths, importFiles, type TripJson } from "./import-helpers";
import { shot } from "./pick-helpers";
import { decodeCounts, failPhotoWorkerLoad, watchPhotoWork } from "./worker-helpers";
import { summary, importedNames, once, startLine, type Run, importWholeSet } from "./import-worker-shared";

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
  await expect(block.locator("pre")).toContainText("The background photo reader did not load");
  await expect(block.getByRole("button", { name: "Copy error" })).toBeVisible();
  await shot(page, "worker-load-failed-summary.png");

  // It stays true for the page: a later import says it too.
  await dialog.getByRole("button", { name: "Close" }).click();
  await importFiles(page, fixturePaths(["visit-a-burst.jpg"]));
  await expect(summary(page).getByText(startLine)).toHaveCount(1);
});
