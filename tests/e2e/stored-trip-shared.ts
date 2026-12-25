import { readFileSync } from "node:fs";
import { type Page } from "@playwright/test";

// Steps shared by both-stored-trip.spec.ts and one-stored-trip.spec.ts.

// A trip written straight into the browser's file storage, in the layout of spec/trip-format.md,
// without going through the app: the app must find it, check it and show it.
export const hash = "3f9a1c2e04d7".padEnd(64, "0");

export const tripJson = {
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

export const jpeg = readFileSync(new URL("../fixtures/photos/gps-and-zone.jpg", import.meta.url)).toString("base64");

/**
 * Writes `json` as kyoto/trip.json, with the photo, straight into the browser's file storage, then
 * opens `open`: the trip itself by default, by its address (spec/features/trips.md, "Several trips").
 */
export async function storeKyoto(page: Page, json: unknown, open = "/?trip=kyoto") {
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
  await page.goto(open);
}

// spec/trip-format.md, "Changing the format": a file that fails the check is shown as an error
// naming the field, never as if the trip did not exist. spec/features/trips.md, "Several trips":
// it is a row of the list that says so, "with the error one tap away".
export const unreadRow = (page: Page) => page.getByRole("listitem").filter({ hasText: "Couldn't read this trip" });
