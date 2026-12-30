import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { backToTrips, choice, filesUnder, importFromList, lisbon, seed, storedJson, tripHeading } from "./trip-list-shared";
import { areaOnly, exact, leaveOutPrivate, openExportSheet, saveFromSheet, shareCopyName, sharePhotos, shareTripJson, yourName, zipEntries, zipTripJson, type SharedJson } from "./share-helpers";

// Merging a file shared from this trip back into it: spec/features/trips.md, "A trip the device
// already holds", Merge ("It never puts a rough point over an exact one ... and the device's
// private marks, and the stops a file left out of a group, stay"); spec/features/sync.md,
// "Conflicts". The same at either size, so it runs once. The screens are as in
// both-share-export.spec.ts and both-share-import.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

/**
 * The shared trip of share-helpers.ts, its one group "Walk", a run of logs in time order whose last
 * stop is the private log silver. It takes the place of "Temples", since a log is in one group at
 * most (spec/features/timeline.md, "Groups").
 */
const device = { ...shareTripJson, groups: [{ id: "walk", name: "Walk", logs: ["gold", "tea", "stone", "silver"] }] };
const later = "2027-01-15T00:00:00Z";

interface Merged {
  places: ({ id: string; lat: number; lng: number } & Record<string, unknown>)[];
  logs: ({ id: string; private?: boolean; description?: string } & Record<string, unknown>)[];
  photos: ({ id: string; private?: boolean; coords: Record<string, unknown> } & Record<string, unknown>)[];
  groups: { id: string; name: string; logs: string[] }[];
}

/** Exports the trip through its sheet, Kinkaku-ji shown as area only, by Mina; gives the saved file. */
async function shareIt(page: Page, { keepPrivate = false }: { keepPrivate?: boolean } = {}): Promise<string> {
  await seed(page, { kyoto: { json: device, photos: sharePhotos }, lisbon });
  await page.goto("/?trip=kyoto");
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await openExportSheet(page);
  if (keepPrivate) await leaveOutPrivate(page).click();
  await areaOnly(page, "Kinkaku-ji").check();
  await yourName(page).fill("Mina");
  const download = await saveFromSheet(page);
  const path = test.info().outputPath("shared.zip");
  await download.saveAs(path);
  return path;
}

/** The file with its trip.json changed as `change` says, as a later edit of it would be. */
function rewritten(path: string, change: (json: SharedJson) => void): string {
  const entries = zipEntries(path);
  const { json } = zipTripJson(path);
  change(json);
  const name = Object.keys(entries).find((n) => n.endsWith("/trip.json")) ?? "kyoto/trip.json";
  const out = test.info().outputPath("shared-later.zip");
  writeFileSync(out, zipSync({ ...entries, [name]: strToU8(JSON.stringify(json, null, 2)) }, { level: 0 }));
  return out;
}

/** Imports the file from the list and merges it into the device's trip. */
async function mergeIn(page: Page, path: string): Promise<Merged> {
  await backToTrips(page).click();
  await importFromList(page, path);
  await choice(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  return (await storedJson(page, "kyoto")) as unknown as Merged;
}

const photoFiles = async (page: Page) => Object.fromEntries(Object.entries(await filesUnder(page, "kyoto")).filter(([p]) => p.includes("/photos/")));

/** Every private item, exact point and group stop of the device's trip is as it was. */
function expectOwnersData(merged: Merged) {
  expect(merged.logs.map((l) => l.id).sort()).toEqual(["gold", "rest", "silver", "stone", "tea"]);
  expect(merged.logs.find((l) => l.id === "silver")?.private).toBe(true);
  expect(merged.photos.map((p) => p.id).sort()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  expect(merged.photos.find((p) => p.id === "p3")?.private).toBe(true);
  const kinkakuji = merged.places.find((p) => p.id === "kinkakuji");
  expect(kinkakuji).toMatchObject({ ...exact.kinkakuji, providerId: "osm:W1001" });
  expect(kinkakuji).not.toHaveProperty("approximate");
  expect(merged.photos.find((p) => p.id === "p1")?.coords).toEqual({ kind: "present", ...exact.gold });
  expect(merged.places.map((p) => p.id)).toContain("ginkakuji");
  expect(merged.groups.find((g) => g.id === "walk")?.logs).toEqual(["gold", "tea", "stone", "silver"]);
}

test("merging a partial, area-only file of the trip back keeps every private item, exact point and group stop", async ({ page }) => {
  const path = await shareIt(page);
  expect(zipTripJson(path).json.partial).toBe(true);
  const before = await photoFiles(page);

  const merged = await mergeIn(page, path);

  expectOwnersData(merged);
  expect(await photoFiles(page)).toEqual(before);
});

// "Where the file's version is newer, mergeShared still puts back what the export transformed".
test("a later change in the file still never puts its rough point over the exact one, nor drops a group's private stop", async ({ page }) => {
  const shared = await shareIt(page);
  const path = rewritten(shared, (json) => {
    const kinkakuji = json.places.find((p) => p.id === "kinkakuji");
    if (kinkakuji) Object.assign(kinkakuji, { name: "Kinkaku-ji temple", changedAt: later });
    const p1 = json.photos.find((p) => p.id === "p1");
    if (p1) Object.assign(p1, { changedAt: later });
    const gold = json.logs.find((l) => l.id === "gold");
    if (gold) Object.assign(gold, { description: "Golden, by Mina", changedAt: later });
    const walk = json.groups?.find((g) => g.id === "walk");
    if (walk) Object.assign(walk, { name: "Morning walk", changedAt: later });
  });
  expect(zipTripJson(path).json.groups?.find((g) => g.id === "walk")?.logs).toEqual(["gold", "tea", "stone"]);
  const before = await photoFiles(page);

  const merged = await mergeIn(page, path);

  // The file's later changes win ...
  expect(merged.places.find((p) => p.id === "kinkakuji")?.name).toBe("Kinkaku-ji temple");
  expect(merged.logs.find((l) => l.id === "gold")?.description).toBe("Golden, by Mina");
  expect(merged.groups.find((g) => g.id === "walk")?.name).toBe("Morning walk");
  // ... and what the export rounded or left out is the device's still.
  expectOwnersData(merged);
  // The device's exact copy is not replaced by the file's rounded one.
  expect((await photoFiles(page))[`kyoto/photos/${shareCopyName("p1")}`]).toBe(before[`kyoto/photos/${shareCopyName("p1")}`]);
});

test("private items the file kept, unmarked and changed later, stay private", async ({ page }) => {
  const shared = await shareIt(page, { keepPrivate: true });
  const path = rewritten(shared, (json) => {
    const silver = json.logs.find((l) => l.id === "silver");
    if (silver) Object.assign(silver, { description: "Silver, by Mina", changedAt: later });
    const p3 = json.photos.find((p) => p.id === "p3");
    if (p3) Object.assign(p3, { changedAt: later });
  });
  expect(zipTripJson(path).text).not.toContain('"private"');

  const merged = await mergeIn(page, path);

  expect(merged.logs.find((l) => l.id === "silver")?.description).toBe("Silver, by Mina");
  expectOwnersData(merged);
});
