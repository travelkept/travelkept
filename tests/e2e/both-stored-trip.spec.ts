import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// A trip written straight into the browser's file storage, in the layout of spec/trip-format.md,
// without going through the app: the app must find it, check it and show it.
const hash = "3f9a1c2e04d7".padEnd(64, "0");
const tripJson = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [{ id: "kinkakuji", lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "search" }],
  logs: [{ id: "gold", time: { instant: "2026-10-22T04:21:19Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-10-22T04:21:19Z", placeId: "kinkakuji" }],
  photos: [
    {
      id: "p1",
      logId: "gold",
      contentHash: hash,
      time: { instant: "2026-10-22T04:21:19Z", zone: "+09:00", zoneSource: "metadata" },
      timeSource: "metadata",
      coords: { kind: "present", lat: 35.0394, lng: 135.7292 },
    },
  ],
};
const jpeg = readFileSync(new URL("../fixtures/photos/gps-and-zone.jpg", import.meta.url)).toString("base64");

/** Writes `json` as kyoto/trip.json, with the photo, straight into the browser's file storage, then reloads. */
async function storeKyoto(page: Page, json: unknown) {
  await page.goto("/");
  await page.evaluate(
    async ({ text, jpeg }) => {
      const top = await navigator.storage.getDirectory();
      const trip = await top.getDirectoryHandle("kyoto", { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await write(await trip.getDirectoryHandle("photos", { create: true }), "2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob([bytes]));
    },
    { text: typeof json === "string" ? json : JSON.stringify(json), jpeg },
  );
  await page.reload();
}

test("shows a trip another program wrote in the documented format", async ({ page }) => {
  await storeKyoto(page, tripJson);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Kinkaku-ji");
  await expect(page.locator('[data-log-id="gold"]')).toHaveCSS("background-image", /^url\("blob:/);
});

test("shows a trip the app wrote to the device's file storage", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(
    async ({ jpeg, hash }) => {
      const { TripStore, deviceFolder } = (await import(["/src/storage", "index.ts"].join("/"))) as typeof import("../../src/storage");
      const store = new TripStore(deviceFolder(await navigator.storage.getDirectory()));
      const time = { instant: Date.UTC(2026, 9, 23, 1, 0), zone: { kind: "iana", name: "Asia/Tokyo" }, zoneSource: "metadata" } as const;
      const contents = {
        trip: { id: "osaka", name: "Osaka day trip", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
        places: [{ id: "dotonbori", tripId: "osaka", lat: 34.6687, lng: 135.5013, name: "Dotonbori", source: "search" }],
        logs: [{ id: "lunch", tripId: "osaka", time, createdAt: 0, placeId: "dotonbori" }],
        photos: [{ id: "p1", tripId: "osaka", logId: "lunch", contentHash: hash, time, timeSource: "metadata", coords: { kind: "absent" } }],
      } as unknown as Parameters<typeof store.save>[0]["contents"];
      await store.save({ contents, unknown: new Map() });
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await store.savePhoto(contents.photos[0] as Parameters<typeof store.savePhoto>[0], new Blob([bytes]));
    },
    { jpeg, hash },
  );
  await page.reload();

  await expect(page.getByRole("heading", { name: "Osaka day trip" })).toBeVisible();
  await expect(page.locator('[data-log-id="lunch"]')).toContainText("Dotonbori");
  await expect(page.locator('[data-log-id="lunch"]')).toHaveCSS("background-image", /^url\("blob:/);
  await page.screenshot({ path: test.info().outputPath("stored-trip.png"), animations: "disabled" });
});

test("shows a place without a name by its coordinates", async ({ page }) => {
  await storeKyoto(page, {
    ...tripJson,
    places: [{ id: "kinkakuji", lat: 35.0394, lng: 135.7292, source: "inferred" }],
    photos: [{ ...tripJson.photos[0], coords: { kind: "stripped" } }],
  });

  await expect(page.locator('[data-log-id="gold"]')).toContainText("35.039, 135.729");
});

// spec/trip-format.md, "Changing the format": a file that fails the check is shown as an error
// naming the field, never as if the trip did not exist.
test("shows a broken trip file as an error naming the field, not as no trips", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, logs: [{ ...tripJson.logs[0], placeId: "nowhere" }] });

  const notice = page.getByRole("alert");
  await expect(notice).toContainText(`Couldn't read trip "kyoto": logs[0].placeId: no place "nowhere"`);
  await expect(page.getByText("No trips yet")).toHaveCount(0);
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice.locator(".error-details")).toContainText("Browser:");
  await page.screenshot({ path: test.info().outputPath("broken-trip.png"), animations: "disabled" });
});

test("shows a file that is not JSON as an error", async ({ page }) => {
  await storeKyoto(page, "{ half a file");

  await expect(page.getByRole("alert")).toContainText(`Couldn't read trip "kyoto": not JSON`);
});

test("refuses a trip saved by a newer app version, saying to update", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, schemaVersion: 2 });

  await expect(page.getByRole("alert")).toContainText("was saved by a newer version of the app; update the app to open it");
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("newer-version.png"), animations: "disabled" });
});
