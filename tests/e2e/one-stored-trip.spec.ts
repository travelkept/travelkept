import { expect, test, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { tripJson, storeKyoto } from "./stored-trip-shared";

test("shows a trip another program wrote in the documented format", async ({ page }) => {
  await storeKyoto(page, tripJson);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Kinkaku-ji");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

/** Writes `files` (path to text) straight into the browser's file storage. */
async function storeFiles(page: Page, files: Record<string, string>) {
  await page.evaluate(async (files) => {
    for (const [path, text] of Object.entries(files)) {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      let dir = await navigator.storage.getDirectory();
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
      const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await stream.write(text);
      await stream.close();
    }
  }, files);
}

test("shows the new-trip form when the device holds only a folder with an empty trip.json", async ({ page }) => {
  await page.goto("/");
  await storeFiles(page, { "kyoto/trip.json": "" });
  await page.reload();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shows a place without a name by its coordinates", async ({ page }) => {
  await storeKyoto(page, {
    ...tripJson,
    places: [{ id: "kinkakuji", lat: 35.0394, lng: 135.7292, source: "inferred" }],
    photos: [{ ...tripJson.photos[0], coords: { kind: "stripped" } }],
  });

  await expect(page.locator('[data-log-id="gold"]')).toContainText("35.039, 135.729");
});
