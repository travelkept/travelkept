import { expect, test, type Page } from "@playwright/test";
import exifr from "exifr";
import { copyName, createTrip, createTripAndImport, expectedLogs, fixture, fixturePaths, imported, importFiles, savedTrip, sha256, spots, tripName, type Saved } from "./import-helpers";

// What an import leaves in the trip's folder, read straight from the browser's file storage:
// spec/trip-format.md, "Layout" and "trip.json"; spec/features/photo-import.md, "Reading metadata".
test.use({ timezoneId: "Asia/Taipei" });

async function importAndRead(page: Page): Promise<Saved> {
  await createTripAndImport(page);
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
  return savedTrip(page);
}

interface Exif {
  DateTimeOriginal?: string;
  OffsetTimeOriginal?: string;
  Orientation?: number;
  GPSLatitude?: unknown;
  latitude?: number;
  longitude?: number;
}
const exifOf = async (base64: string): Promise<Exif> =>
  ((await exifr.parse(Buffer.from(base64, "base64"), { translateValues: false, reviveValues: false })) as Exif | undefined) ?? {};

// photo-import.md, "One log per visit": photos of one visit, and photos estimated into it, share
// one log at its first photo's time; the estimate is marked on the photo, a to-do reason on the log.
test("records each photo's time, zone, log, place and marks, and what is left for the user, in trip.json", async ({ page }) => {
  const { tripIds, tripJson } = await importAndRead(page);

  expect(tripIds).toEqual([tripJson.trip.id]);
  expect(tripJson.trip).toMatchObject({ name: tripName, homeZone: "Asia/Taipei" });
  expect(tripJson.photos).toHaveLength(imported.length);
  expect(tripJson.logs).toHaveLength(expectedLogs().length);

  // Two new places, one per spot, unnamed and marked as inferred.
  expect(tripJson.places).toHaveLength(2);
  const placeAt = (spot: keyof typeof spots) => {
    const p = tripJson.places.find((x) => Math.abs(x.lat - spots[spot].lat) < 0.001 && Math.abs(x.lng - spots[spot].lng) < 0.001);
    if (!p) throw new Error(`no place at spot ${spot}`);
    return p;
  };
  for (const spot of ["A", "B"] as const) expect(placeAt(spot)).toMatchObject({ source: "inferred" });
  expect(tripJson.places.every((p) => p.name === undefined)).toBe(true);

  const photoOf = (file: string) => {
    const photo = tripJson.photos.find((p) => p.contentHash === sha256(file));
    if (!photo) throw new Error(`${file} has no photo record`);
    return photo;
  };
  for (const f of imported) {
    const photo = photoOf(f.file);
    const log = tripJson.logs.find((l) => l.id === photo.logId);
    if (!log) throw new Error(`${f.file} has no log`);
    expect.soft(photo.coords.kind, `${f.file}: coordinates`).toBe(f.coords);
    expect.soft(photo.timeSource, `${f.file}: time source`).toBe(f.captureTime ? "metadata" : "file");
    expect.soft([photo.time.zone, photo.time.zoneSource], `${f.file}: zone`).toEqual([f.zone, f.zoneSource]);
    expect.soft(log.placeId, `${f.file}: place`).toBe(f.spot === undefined ? undefined : placeAt(f.spot).id);
    expect.soft(photo.estimated, `${f.file}: estimated`).toBe(f.outcome === "estimated" ? "neighbours" : undefined);
    expect.soft(log.todo === undefined ? [] : [...log.todo].sort(), `${f.file}: to do`).toEqual([...(f.todo ?? [])].sort());
  }

  for (const expected of expectedLogs()) {
    const [first, ...rest] = expected.files.map((f) => photoOf(f.file));
    if (!first) throw new Error(`log ${expected.name} has no photos`);
    // Its photos share one log, which holds no others.
    expect.soft(rest.map((p) => p.logId), `log ${expected.name}: photos together`).toEqual(rest.map(() => first.logId));
    expect.soft(tripJson.photos.filter((p) => p.logId === first.logId), `log ${expected.name}: no other photos`).toHaveLength(expected.files.length);
    const log = tripJson.logs.find((l) => l.id === first.logId);
    // The log is at its first photo's time, and an estimate is no longer a log's.
    expect.soft(log?.time, `log ${expected.name}: time`).toEqual(first.time);
    expect.soft(log?.estimated, `log ${expected.name}: no estimate on the log`).toBeUndefined();
  }
});

// trip-format.md, "Layout": named by local time and hash, undated when the time came from the file.
test("saves one reduced copy per photo, named by its local time and hash", async ({ page }) => {
  const { photos } = await importAndRead(page);

  expect(Object.keys(photos).sort()).toEqual(imported.map(copyName).sort());
  expect(Object.keys(photos)).toContain(copyName(fixture("no-metadata.jpg")));
  expect(copyName(fixture("no-metadata.jpg"))).toMatch(/^undated_[0-9a-f]{12}\.jpg$/);
});

// trip-format.md, "Layout": the copy holds only what the photo itself said, and no orientation.
test("writes into each copy only the metadata the photo itself had", async ({ page }) => {
  const { photos } = await importAndRead(page);

  for (const f of imported) {
    const base64 = photos[copyName(f)];
    if (base64 === undefined) throw new Error(`no copy of ${f.file}`);
    const exif = await exifOf(base64);
    expect.soft(exif.DateTimeOriginal, `${f.file}: capture time`).toBe(f.captureTime ? f.localTime?.replaceAll("-", ":") : undefined);
    expect.soft(exif.OffsetTimeOriginal, `${f.file}: offset`).toBe(f.zoneOffset ? "+08:00" : undefined);
    expect.soft(exif.Orientation, `${f.file}: orientation`).toBeUndefined();
    if (f.coords === "present" && f.spot !== undefined) {
      expect.soft(exif.latitude ?? 0, `${f.file}: latitude`).toBeCloseTo(spots[f.spot].lat, 4);
      expect.soft(exif.longitude ?? 0, `${f.file}: longitude`).toBeCloseTo(spots[f.spot].lng, 4);
    } else {
      // Neither the zeros of stripped coordinates nor an estimated place's.
      expect.soft(exif.GPSLatitude, `${f.file}: no coordinates`).toBeUndefined();
    }
  }
});

// photo-import.md, "Reading metadata": at most 2048 px on the long edge, turned upright.
test("stores copies upright and at most 2048 pixels on the long edge", async ({ page }) => {
  const { photos } = await importAndRead(page);

  const measure = (base64: string) =>
    page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(bitmap, 0, 0);
      const red = (x: number, y: number) => {
        const [r = 0, , b = 0] = context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
        return r > 150 && b < 100;
      };
      const { width, height } = bitmap;
      return { width, height, topLeftRed: red(width / 4, height / 4), topRightRed: red((3 * width) / 4, height / 4) };
    }, base64);

  for (const f of imported) {
    const { width, height } = await measure(photos[copyName(f)] ?? "");
    expect.soft(Math.max(width, height), `${f.file}: long edge`).toBeLessThanOrEqual(2048);
  }

  const large = await measure(photos[copyName(fixture("large.jpg"))] ?? "");
  expect(large.width).toBe(2048);
  expect(large.height).toBeGreaterThanOrEqual(1365);
  expect(large.height).toBeLessThanOrEqual(1366);

  // Stored 300x200 with its red quarter top left; orientation 6 turns it a quarter clockwise.
  const rotated = await measure(photos[copyName(fixture("rotated.jpg"))] ?? "");
  expect([rotated.width, rotated.height]).toEqual([200, 300]);
  expect(rotated.topRightRed).toBe(true);
  expect(rotated.topLeftRed).toBe(false);

  // Stored 3000x2000 with its red quarter top left, and orientation 6: reduced as it is decoded
  // and turned upright, 2048 high and as wide as its shape allows, red at its top right.
  await importFiles(page, fixturePaths(["large-rotated.jpg"]));
  const largeRotated = await measure((await savedTrip(page)).photos[copyName(fixture("large-rotated.jpg"))] ?? "");
  expect(largeRotated.height).toBe(2048);
  expect(largeRotated.width).toBeGreaterThanOrEqual(1365);
  expect(largeRotated.width).toBeLessThanOrEqual(1366);
  expect(largeRotated.topRightRed).toBe(true);
  expect(largeRotated.topLeftRed).toBe(false);
});

// photo-import.md, "Choosing photos": a photo larger than a stored copy is reduced as it is
// decoded, along its upright long edge, so the full-size picture is never made; a smaller one is
// decoded as it is.
test("decodes a large photo at the stored copy's size along its upright long edge", async ({ page }) => {
  await page.addInitScript(() => {
    const asked: { name: string; options: unknown }[] = [];
    const original = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    Object.assign(window, {
      decodesAsked: asked,
      createImageBitmap: (...args: unknown[]) => {
        const [source, options] = args;
        if (source instanceof File) asked.push({ name: source.name, options: options ?? {} });
        return original(...args);
      },
    });
  });
  await createTrip(page);
  await importFiles(page, fixturePaths(["large.jpg", "rotated.jpg", "large-rotated.jpg"]));
  const asked = await page.evaluate(() => (window as unknown as { decodesAsked: { name: string; options: Record<string, unknown> }[] }).decodesAsked);
  const optionsOf = (name: string) => asked.find((a) => a.name === name)?.options;

  // Stored 3000x2000: landscape, so its width is the long edge.
  expect(optionsOf("large.jpg")).toMatchObject({ imageOrientation: "from-image", resizeWidth: 2048, resizeQuality: "high" });
  expect(optionsOf("large.jpg")).not.toHaveProperty("resizeHeight");
  // Stored 3000x2000 with orientation 6: upright it is portrait, so its height is the long edge.
  expect(optionsOf("large-rotated.jpg")).toMatchObject({ imageOrientation: "from-image", resizeHeight: 2048, resizeQuality: "high" });
  expect(optionsOf("large-rotated.jpg")).not.toHaveProperty("resizeWidth");
  // 300x200: no larger than a stored copy, so decoded as it is.
  expect(optionsOf("rotated.jpg")).toEqual({ imageOrientation: "from-image" });
});

// trip-format.md, "Changing the format": fields this app does not know, at any depth, are kept
// when an import writes trip.json back, so a newer app's additions are not erased.
test("keeps fields it does not know in trip.json when an import saves the trip", async ({ page }) => {
  const time = { instant: "2026-10-01T00:30:00Z", zone: "+08:00", zoneSource: "metadata", accuracy: 5 };
  const stored = {
    schemaVersion: 1,
    syncedAt: "2026-10-02T00:00:00Z",
    trip: { id: "taipei", name: tripName, homeZone: "Asia/Taipei", cover: "breakfast" },
    places: [],
    logs: [{ id: "breakfast", time, createdAt: "2026-10-01T00:30:00Z", description: "Breakfast", changedAt: "2026-10-02T00:00:00Z" }],
    photos: [],
  };
  await page.goto("/");
  await page.evaluate(async (text) => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("taipei", { create: true });
    const stream = await (await folder.getFileHandle("trip.json", { create: true })).createWritable();
    await stream.write(text);
    await stream.close();
  }, JSON.stringify(stored));
  await page.goto("/?trip=taipei");
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();

  await importFiles(page, fixturePaths().filter((p) => p.endsWith("/gps-and-zone.jpg")));
  const saved = (await savedTrip(page)).tripJson as unknown as Record<string, unknown> & { trip: Record<string, unknown>; logs: Record<string, unknown>[] };

  expect(saved.logs).toHaveLength(2);
  expect(saved.syncedAt).toBe("2026-10-02T00:00:00Z");
  expect(saved.trip.cover).toBe("breakfast");
  const breakfast = saved.logs.find((l) => l.id === "breakfast");
  expect(breakfast?.changedAt).toBe("2026-10-02T00:00:00Z");
  expect((breakfast?.time as Record<string, unknown> | undefined)?.accuracy).toBe(5);
});
