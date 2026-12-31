import { expect, test, type Locator, type Page } from "@playwright/test";
import { mainPhoto, shownImage } from "./card-helpers";
import { createTrip, fixturePaths, importFiles, savedTrip, sha256, spots } from "./import-helpers";
import { shot } from "./pick-helpers";
import { summary, decoderWasm } from "./import-heic-shared";
import { tripDates } from "./trip-header-helpers";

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
const cards = (page: Page) => page.locator("[data-log-id]");
const onPhone = () => test.info().project.name === "phone";
const unnamedA = `${spots.A.lat.toFixed(3)}, ${spots.A.lng.toFixed(3)}`;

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
  // Without the weekday on a phone, where the header has little room (timeline.md).
  const phone = test.info().project.name === "phone";
  await expect(tripDates(page)).toHaveText(phone ? /^1 Oct · 1 log$/ : /^Thu 1 Oct · 1 log$/, { useInnerText: true });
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
  await expect.poll(() => shownImage(stagePhoto), { message: "the viewer shows a picture" }).toMatch(/^blob:/);
  const url = await shownImage(stagePhoto);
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
