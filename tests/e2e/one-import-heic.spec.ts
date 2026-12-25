import { expect, test, type BrowserContext } from "@playwright/test";
import { copyName, createTrip, fixture, fixturePaths, importFiles, savedTrip, sha256 } from "./import-helpers";
import { failPhotoWorkerLoad } from "./worker-helpers";
import { summary, decoderWasm } from "./import-heic-shared";

// Importing a HEIC, the format iPhones save photos in: spec/features/photo-import.md, "Choosing
// photos", "Reading metadata" (HEIC bullet), "When something fails", "Duplicates"; spec/platform.md,
// "Work in the background", "Working offline" (the decoder is one of the app's own files, loaded
// only when an import meets a HEIC the browser could not open); spec/trip-format.md, "Layout".
//
// Chromium cannot open a HEIC itself (both-import.spec.ts checks it), so every HEIC imported here is
// decoded by the app's own decoder. The fixture is iphone.heic (scripts/make-photo-fixtures.mjs):
// stored 640x480 with a box turning it a quarter clockwise and the same turn as EXIF orientation 6,
// so upright, turned once, it is 480x640 with red in its top-right quarter and blue elsewhere; an
// Apple iPhone 15 at spot A, 2026-10-01 12:00:00 at +08:00. damaged.heic is a HEIC's signature only.
//
// The decoder's files (its code and its WebAssembly) have "libheif" in their address.
test.use({ timezoneId: "Asia/Taipei" });
test.setTimeout(90_000);
const decoderFile = /libheif/;
const startLine = /^Couldn't start the background photo reader, so this import ran more slowly: /;

/** Every address the page, its workers or anything else in the context asks for that is one of the decoder's files. */
function watchDecoderRequests(context: BrowserContext): string[] {
  const seen: string[] = [];
  context.on("request", (request) => {
    if (decoderFile.test(request.url())) seen.push(request.url());
  });
  return seen;
}

// "Reading metadata": the decoder is "loaded only when an import ... meets a HEIC the browser
// could not open, so an import of JPEGs never loads it".
test("loads the HEIC decoder only for an import that meets a HEIC", async ({ page, context }) => {
  const requested = watchDecoderRequests(context);
  await createTrip(page);

  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  await expect(summary(page)).toHaveAccessibleName("2 photos imported");
  expect(requested, "no decoder file asked for while importing JPEGs").toEqual([]);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths(["iphone.heic"]));
  await expect(summary(page)).toHaveAccessibleName("1 photo imported");
  expect(requested.some((u) => decoderWasm.test(u)), `the decoder's WebAssembly was loaded: ${requested.join(", ")}`).toBe(true);
  // From the app's own address, never from anywhere else.
  const app = new URL(page.url()).origin;
  for (const u of requested) expect(new URL(u).origin, u).toBe(app);
});

// platform.md, "Work in the background": where the background reader fails to start, the import
// completes on the page with the same result, a HEIC included.
test("imports a HEIC on the page when the background photo reader fails to start", async ({ page }) => {
  await failPhotoWorkerLoad(page);
  await createTrip(page);

  await importFiles(page, fixturePaths(["iphone.heic"]));

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("1 photo imported");
  await expect(dialog).toContainText("1 on the map");
  await expect(dialog).not.toContainText("Not imported");
  await expect(dialog.getByText(startLine)).toHaveCount(1);
  const { tripJson, photos } = await savedTrip(page);
  expect(tripJson.photos.map((p) => p.contentHash)).toEqual([sha256("iphone.heic")]);
  expect(Object.keys(photos)).toEqual([copyName(fixture("iphone.heic"))]);
});

// "Duplicates", and "Reading metadata": a HEIC's hash is that of the HEIC file, so importing it
// again is a duplicate; trip-format.md, "Layout": its stored copy is a JPEG named by its local time
// and that hash.
test("stores a HEIC's copy as a JPEG named by its time and the HEIC's hash, and says it is already in the trip when imported again", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["iphone.heic"]));
  await expect(summary(page)).toHaveAccessibleName("1 photo imported");

  const first = await savedTrip(page);
  const name = `2026-10-01_12-00-00_${sha256("iphone.heic").slice(0, 12)}.jpg`;
  expect(copyName(fixture("iphone.heic"))).toBe(name);
  expect(Object.keys(first.photos)).toEqual([name]);
  expect([...Buffer.from(first.photos[name] ?? "", "base64").subarray(0, 3)], "the copy is a JPEG").toEqual([0xff, 0xd8, 0xff]);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths(["iphone.heic"]));
  await expect(summary(page)).toContainText("1 was already in this trip");
  await expect(summary(page)).not.toContainText("Not imported");
  const again = await savedTrip(page);
  expect(again.tripJson.photos).toHaveLength(1);
  expect(again.tripJson.logs).toHaveLength(1);
  expect(Object.keys(again.photos)).toEqual([name]);
});
