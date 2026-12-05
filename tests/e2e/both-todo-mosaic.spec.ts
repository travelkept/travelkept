import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// A to-do row shows its log's photos as up to four tiles in one fixed square: one fills it, three
// put the first on the left, more than four turn the fourth tile into "+N"
// (spec/features/photo-import.md, "After import").
const jpeg = readFileSync(new URL("../fixtures/photos/gps-and-zone.jpg", import.meta.url)).toString("base64");
const hash = (n: number) => String(n).padStart(12, "0").padEnd(64, "0");
const at = (minute: number) => ({ instant: `2026-10-22T04:${String(minute).padStart(2, "0")}:00Z`, zone: "+09:00", zoneSource: "metadata" });

/** One to-do log per entry of `sizes`, holding that many photos without a location. */
function trip(sizes: number[]) {
  const logs = sizes.map((_, i) => ({ id: `row${String(i)}`, time: at(i * 10), createdAt: "2026-10-22T04:00:00Z", todo: ["no-place"] }));
  let n = 0;
  const photos = sizes.flatMap((size, i) =>
    Array.from({ length: size }, () => {
      n += 1;
      return { id: `p${String(n)}`, logId: `row${String(i)}`, contentHash: hash(n), time: at(i * 10), timeSource: "metadata", coords: { kind: "absent" } };
    }),
  );
  return { schemaVersion: 1, trip: { id: "mosaic", name: "Mosaic", homeZone: "Asia/Tokyo" }, places: [], logs, photos };
}

test("shows a to-do row's photos as one square of up to four tiles, the last one +N", async ({ page }) => {
  const json = trip([1, 3, 6]);
  await page.goto("/");
  await page.evaluate(
    async ({ text, jpeg, names }) => {
      const top = await navigator.storage.getDirectory();
      const dir = await top.getDirectoryHandle("mosaic", { create: true });
      const write = async (d: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await d.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(dir, "trip.json", new Blob([text]));
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      const photos = await dir.getDirectoryHandle("photos", { create: true });
      for (const name of names) await write(photos, name, new Blob([bytes]));
    },
    { text: JSON.stringify(json), jpeg, names: json.photos.map((p) => `2026-10-22_13-00-00_${p.contentHash.slice(0, 12)}.jpg`) },
  );
  await page.goto("/?trip=mosaic");
  await page.getByRole("button", { name: /^To do · / }).click();

  const rows = page.locator(".todo-row");
  await expect(rows).toHaveCount(3);
  const mosaic = (i: number) => rows.nth(i).locator(".todo-photos");
  const tiles = (i: number) => mosaic(i).locator(".todo-tile");

  // Every row's square is the same size, whatever its number of photos.
  const sizes = await Promise.all([0, 1, 2].map(async (i) => (await mosaic(i).boundingBox())?.height));
  expect(new Set(sizes).size).toBe(1);

  await expect(tiles(0)).toHaveCount(1);
  await expect(tiles(1)).toHaveCount(3);
  // With three, the first tile takes the whole height.
  expect((await tiles(1).nth(0).boundingBox())?.height).toBe(sizes[0]);
  await expect(tiles(2)).toHaveCount(4);
  await expect(tiles(2).nth(3)).toHaveText("+3");
  await page.screenshot({ path: test.info().outputPath("todo-mosaic.png"), animations: "disabled" });
});
