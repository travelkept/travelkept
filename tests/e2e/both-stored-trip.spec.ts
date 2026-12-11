import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { storedTripIds } from "./import-helpers";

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

/**
 * Writes `json` as kyoto/trip.json, with the photo, straight into the browser's file storage, then
 * opens `open`: the trip itself by default, by its address (spec/features/trips.md, "Several trips").
 */
async function storeKyoto(page: Page, json: unknown, open = "/?trip=kyoto") {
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

test("shows a trip another program wrote in the documented format", async ({ page }) => {
  await storeKyoto(page, tripJson);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Kinkaku-ji");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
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
  await page.goto("/?trip=osaka");

  await expect(page.getByRole("heading", { name: "Osaka day trip" })).toBeVisible();
  await expect(page.locator('[data-log-id="lunch"]')).toContainText("Dotonbori");
  await expect.poll(() => shownImage(page.locator('[data-log-id="lunch"]'))).toMatch(/^blob:/);
  await page.screenshot({ path: test.info().outputPath("stored-trip.png"), animations: "disabled" });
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

// spec/trip-format.md, "Changing the format": a file that fails the check is shown as an error
// naming the field, never as if the trip did not exist. spec/features/trips.md, "Several trips":
// it is a row of the list that says so, "with the error one tap away".
const unreadRow = (page: Page) => page.getByRole("listitem").filter({ hasText: "Couldn't read this trip" });

test("shows a broken trip file as a row whose error names the field, not as no trips", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, logs: [{ ...tripJson.logs[0], placeId: "nowhere" }] }, "/");

  const row = unreadRow(page);
  await expect(row).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);
  await row.getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/logs\[0\]\.placeId: no place "nowhere"/).first()).toBeVisible();
  await expect(page.getByText(/Browser:/).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("broken-trip.png"), animations: "disabled" });
});

test("shows a file that is not JSON as a row whose error says so", async ({ page }) => {
  await storeKyoto(page, "{ half a file", "/");

  await unreadRow(page).getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/not JSON/).first()).toBeVisible();
});

test("refuses a trip saved by a newer app version, saying to update", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, schemaVersion: 2 }, "/");

  await unreadRow(page).getByRole("button", { name: "View details" }).click();
  // Text people read has no semicolons: two short sentences.
  await expect(page.getByText(/was saved by a newer version of the app\. To open it, update the app/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("newer-version.png"), animations: "disabled" });
});

// spec/features/photo-import.md, "After import", and spec/trip-format.md, "Changing the format": a
// reason a newer app wrote on a log, or an estimate on a photo, shows as a plain "to do" or
// "estimated"; timeline.md, "Reviewing imported logs": a log written by hand is never marked.
test("shows marks a newer app wrote as plain ones, and never marks a log written by hand", async ({ page }) => {
  const time = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
  await storeKyoto(page, {
    ...tripJson,
    photos: [{ ...tripJson.photos[0], estimated: "from-a-newer-app" }],
    logs: [
      tripJson.logs[0],
      { id: "later", time: time("2026-10-22T06:00:00Z"), createdAt: "2026-10-22T06:00:00Z", todo: ["choose-between-candidates"] },
      { id: "note", time: time("2026-10-22T08:00:00Z"), createdAt: "2026-10-22T08:00:00Z", description: "Tea at the station" },
    ],
  });

  await expect(page.locator('[data-log-id="gold"]')).toContainText("1 of 1 estimated");
  await expect(page.locator('[data-log-id="later"]')).toContainText("To do");
  await expect(page.locator('[data-log-id="note"]')).not.toContainText("To do");
  await expect(page.locator('[data-log-id="note"]')).not.toContainText(/estimated/i);

  // The newer app's to-do log has no photos; it still counts, so the list stays reachable.
  // The log with an unknown reason, and the photo with an unknown estimate, still marked.
  await page.getByRole("button", { name: "To do · 2" }).click();
  const group = page.getByRole("heading", { name: "To do · 1", exact: true }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText("15:00");
  await expect(group).toContainText("Day 1 · Thu 22 Oct");
  await expect(page.getByRole("heading", { name: /^No place/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("todo-unknown-reason.png"), animations: "disabled" });
});
