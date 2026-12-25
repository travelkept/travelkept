import { expect, test, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { storedTripIds } from "./import-helpers";
import { tripJson, storeKyoto, unreadRow } from "./stored-trip-shared";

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

// spec/trip-format.md, "Where the folders live": a folder without trip.json, or with an empty one,
// is what the app leaves when it stops during an import or a trip's first save. "It is not a
// trip: it is not listed." The browser lists folders in an order of its own (Chromium: names
// descending), so the leftover is named to come first, and the test checks it does.
const leftovers: [string, Record<string, string>][] = [
  ["only photos", { "zzz-left-over/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": "half written" }],
  ["an empty trip.json", { "zzz-left-over/trip.json": "" }],
];

for (const [what, files] of leftovers) {
  test(`lists only the trip the device holds, not a folder left with ${what}`, async ({ page }) => {
    await page.goto("/");
    await storeFiles(page, files);
    await storeKyoto(page, tripJson, "/");
    expect((await storedTripIds(page))[0]).toBe("zzz-left-over");

    await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("listitem")).toContainText("Kyoto weekend");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Couldn't read this trip")).toHaveCount(0);
  });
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

test("shows a file that is not JSON as a row whose error says so", async ({ page }) => {
  await storeKyoto(page, "{ half a file", "/");

  await unreadRow(page).getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/not JSON/).first()).toBeVisible();
});
