import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import exifr from "exifr";
import { describe, expect, it } from "vitest";
import { classifyCoords, importPhotos, parseExifDateTime, parseExifOffset, type PhotoReading, type TripId } from "../src/domain";
import manifest from "./fixtures/photos/manifest.json";

interface Exif {
  DateTimeOriginal?: string;
  OffsetTimeOriginal?: string;
  latitude?: number;
  longitude?: number;
}

const bytesOf = (name: string) => readFileSync(new URL(`./fixtures/photos/${name}`, import.meta.url));

// Stands in for the photo-reading provider until it exists: metadata comes from the file, the
// decision about what it means comes from the domain.
async function read(name: string): Promise<PhotoReading> {
  const bytes = bytesOf(name);
  const exif = ((await exifr.parse(bytes, { reviveValues: false })) ?? {}) as Exif;
  return {
    contentHash: createHash("sha256").update(bytes).digest("hex"),
    capturedAt: exif.DateTimeOriginal === undefined ? undefined : parseExifDateTime(exif.DateTimeOriginal),
    offset: exif.OffsetTimeOriginal === undefined ? undefined : parseExifOffset(exif.OffsetTimeOriginal),
    coords: classifyCoords(exif.latitude, exif.longitude),
    modifiedAt: Date.UTC(2026, 10, 1),
  };
}

describe("photo fixtures", () => {
  it.each(manifest)("$file reads as $coords coordinates", async ({ file, coords, captureTime, zoneOffset }) => {
    const reading = await read(file);

    expect(reading.coords.kind).toBe(coords);
    expect(reading.capturedAt !== undefined).toBe(captureTime);
    expect(reading.offset !== undefined).toBe(zoneOffset);
  });

  it("holds a duplicate that is byte-identical to its original", () => {
    const duplicate = manifest.find((photo) => photo.duplicateOf !== undefined);
    if (duplicate?.duplicateOf === undefined) throw new Error("fixture set has no duplicate");

    expect(bytesOf(duplicate.file).equals(bytesOf(duplicate.duplicateOf))).toBe(true);
  });

  it("imports the whole set into the logs and review the spec describes", async () => {
    const trip = { id: "trip-1" as TripId, name: "Fixtures", homeZone: { kind: "iana", name: "Asia/Taipei" } } as const;
    const readings = await Promise.all(manifest.map(({ file }) => read(file)));

    const result = importPhotos({ trip, places: [], logs: [], photos: [] }, readings, 0);

    // Both photos with coordinates are at the same spot; the duplicate adds nothing.
    expect(result.summary).toEqual({ selected: 6, duplicates: 1, placed: 2, timeOnly: 2, noMetadata: 1 });
    expect(result.places).toHaveLength(1);
    expect(result.review.map((r) => r.reasons).sort()).toEqual(
      [["inferred-place"], ["inferred-place"], ["location-stripped"], ["no-coordinates"], ["no-coordinates", "time-from-file"]].sort(),
    );
  });
});
