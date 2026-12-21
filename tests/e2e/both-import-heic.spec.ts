import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mainPhoto, shownImage } from "./card-helpers";
import { copyName, createTrip, fixture, fixturePaths, importFiles, savedTrip, sha256, spots } from "./import-helpers";
import { shot } from "./pick-helpers";
import { failPhotoWorkerLoad } from "./worker-helpers";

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

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const cards = (page: Page) => page.locator("[data-log-id]");
const onPhone = () => test.info().project.name === "phone";
const unnamedA = `${spots.A.lat.toFixed(3)}, ${spots.A.lng.toFixed(3)}`;
const decoderFile = /libheif/;
const decoderWasm = /libheif[^/]*\.wasm/;
const startLine = /^Couldn't start the background photo reader, so this import ran more slowly: /;

/** Every address the page, its workers or anything else in the context asks for that is one of the decoder's files. */
function watchDecoderRequests(context: BrowserContext): string[] {
  const seen: string[] = [];
  context.on("request", (request) => {
    if (decoderFile.test(request.url())) seen.push(request.url());
  });
  return seen;
}

/** The photo viewer, at either size: a dialog drawn as `.viewer`. */
const photoViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));

/** Opens the photo viewer on a card's photo as each size does: a phone opens the log's sheet first. */
async function openViewer(page: Page, card: Locator): Promise<Locator> {
  if (onPhone()) {
    await card.click();
    await page.locator(".sheet").getByRole("img", { name: /^Photo \d+ of \d+/ }).click();
  } else {
    await mainPhoto(card).click();
  }
  const shown = photoViewer(page);
  await expect(shown).toBeVisible();
  await expect(shown.locator(".viewer-stage .large-photo")).toBeVisible();
  return shown;
}

/** The size of the picture at `url`, and whether its top-right and top-left quarters are red. */
function measure(page: Page, url: string) {
  return page.evaluate(async (u) => {
    const bitmap = await createImageBitmap(await (await fetch(u)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2d context");
    context.drawImage(bitmap, 0, 0);
    const red = (x: number, y: number) => {
      const [r = 0, g = 0, b = 0] = context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      return r > 150 && g < 100 && b < 100;
    };
    const { width, height } = bitmap;
    bitmap.close();
    return { width, height, topRightRed: red((3 * width) / 4, height / 4), topLeftRed: red(width / 4, height / 4), bottomRightRed: red((3 * width) / 4, (3 * height) / 4) };
  }, url);
}

// "Reading metadata": a HEIC is imported like any other photo, placed from its own metadata, and
// turned upright by the rotation it records, once.
test("imports an iPhone HEIC: placed at its spot and time, on the timeline, and upright in the photo viewer", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["iphone.heic"]));

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("1 photo imported");
  await expect(dialog).toContainText("1 on the map");
  await expect(dialog).not.toContainText("Not imported");
  await expect(dialog).not.toContainText("not placed");
  await expect(dialog).not.toContainText("estimated");
  await dialog.getByRole("button", { name: "Close" }).click();

  // One log, at 12:00 on Thursday 1 October, at spot A's place (unnamed: the fake points of
  // interest find nothing).
  await expect(cards(page)).toHaveCount(1);
  const card = cards(page).first();
  await expect(card).toContainText("12:00");
  await expect(card).toContainText(unnamedA);
  await expect(card.locator(".photo-count")).toHaveText("1 photo");
  await expect(page.locator(".trip-bar span")).toHaveText(/^Thu 1 Oct · 1 log$/);
  await expect.poll(async () => (await shownImage(card)) !== "", { message: "the card shows the photo" }).toBe(true);
  await shot(page, "heic-timeline.png");

  // As saved: the time and zone from its metadata, its own coordinates, and nothing the import
  // left to do for it (photo-import.md, "After import").
  const { tripJson } = await savedTrip(page);
  expect(tripJson.photos).toHaveLength(1);
  const [photo] = tripJson.photos;
  expect(photo).toMatchObject({ contentHash: sha256("iphone.heic"), timeSource: "metadata", time: { instant: "2026-10-01T04:00:00Z", zone: "+08:00", zoneSource: "metadata" }, coords: { kind: "present" } });
  expect(photo?.coords.lat ?? 0).toBeCloseTo(spots.A.lat, 4);
  expect(photo?.coords.lng ?? 0).toBeCloseTo(spots.A.lng, 4);
  const [log] = tripJson.logs;
  expect(log?.todo ?? []).toEqual([]);
  const place = tripJson.places.find((p) => p.id === log?.placeId);
  expect(place?.lat ?? 0).toBeCloseTo(spots.A.lat, 3);
  expect(place?.lng ?? 0).toBeCloseTo(spots.A.lng, 3);

  // Upright in the viewer: portrait, red at its top right, turned once and not twice.
  const shown = await openViewer(page, card);
  await expect(shown).toContainText("12:00");
  const stagePhoto = shown.locator(".viewer-stage .large-photo");
  const url = await shownImage(stagePhoto);
  expect(url, "the viewer shows a picture").not.toBe("");
  const picture = await measure(page, url);
  expect([picture.width, picture.height]).toEqual([480, 640]);
  expect(picture.topRightRed, "red at the top right").toBe(true);
  expect(picture.topLeftRed, "blue at the top left").toBe(false);
  expect(picture.bottomRightRed, "blue at the bottom right").toBe(false);
  // Drawn as a portrait on screen too.
  const box = await stagePhoto.evaluate((el) => {
    if (el instanceof HTMLImageElement) return { width: el.naturalWidth, height: el.naturalHeight };
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  expect(box.height, "shown taller than wide").toBeGreaterThan(box.width);
  await shot(page, "heic-viewer.png");
});

// "When something fails": a HEIC neither the browser nor the app's decoder can read "could not be
// read", with the error a click away (implementation-guidelines.md, "Errors"); the rest import.
test("names a damaged HEIC as could not be read, with its error a click away, and imports the rest", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["iphone.heic", "damaged.heic", "gps-and-zone.jpg"]));

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("2 photos imported");
  const item = dialog.getByRole("listitem").filter({ hasText: "damaged.heic" });
  await expect(item).toContainText("could not be read");
  await expect(item).not.toContainText("not supported");
  await expect(dialog.getByRole("listitem").filter({ hasText: "iphone.heic" })).toHaveCount(0);
  await item.getByRole("button", { name: "View details" }).click();
  const details = dialog.locator("pre");
  await expect(details).toContainText("Couldn't read damaged.heic");
  // The error itself ("SomethingError: what went wrong"), as the decoder raised it: libheif's own
  // words for a file cut short, not a decoder that failed to load.
  await expect(details).toContainText(/\b\w*(Error|Exception)\b:? \S/);
  await expect(details).toContainText("Insufficient input data");
  await expect(dialog.getByRole("button", { name: "Copy error" })).toBeVisible();
  await shot(page, "heic-damaged-summary.png");

  const { tripJson } = await savedTrip(page);
  expect(tripJson.photos.map((p) => p.contentHash).sort()).toEqual([sha256("iphone.heic"), sha256("gps-and-zone.jpg")].sort());
});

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

// "When something fails": a HEIC whose decoder did not load "could not be read", with the error; the
// rest still import.
test("names a HEIC as could not be read when the decoder fails to load, and imports the JPEG beside it", async ({ page, context }) => {
  await context.route(decoderWasm, (route) => route.abort("failed"));
  await createTrip(page);

  await importFiles(page, fixturePaths(["iphone.heic", "gps-and-zone.jpg"]));

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("1 photo imported");
  await expect(dialog).toContainText("1 on the map");
  const item = dialog.getByRole("listitem").filter({ hasText: "iphone.heic" });
  await expect(item).toContainText("could not be read");
  await expect(item).not.toContainText("not supported");
  await item.getByRole("button", { name: "View details" }).click();
  const details = dialog.locator("pre");
  await expect(details).toContainText("Couldn't read iphone.heic");
  await expect(details).toContainText(/\b\w*(Error|Exception)\b:? \S/);
  await shot(page, "heic-decoder-failed-summary.png");

  const { tripJson } = await savedTrip(page);
  expect(tripJson.photos.map((p) => p.contentHash)).toEqual([sha256("gps-and-zone.jpg")]);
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
