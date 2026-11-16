// Generates the photo fixture set (spec/implementation-guidelines.md, "Verification by
// running"): one synthetic photo per case the import spec distinguishes, plus a manifest of what
// each should produce. Run with `npm run fixtures`; the output is committed.
//
// Not covered yet: a format the browser cannot display (HEIC), which cannot be synthesized here.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { mkdirSync, writeFileSync } from "node:fs";
import exifr from "exifr";
import piexif from "piexifjs";

const outDir = new URL("../tests/fixtures/photos/", import.meta.url);

// A 1x1 JPEG with no metadata.
const blankJpeg =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

const taipei = {
  [piexif.GPSIFD.GPSLatitudeRef]: "N",
  [piexif.GPSIFD.GPSLatitude]: [[25, 1], [2, 1], [0, 1]],
  [piexif.GPSIFD.GPSLongitudeRef]: "E",
  [piexif.GPSIFD.GPSLongitude]: [[121, 1], [30, 1], [0, 1]],
};
// What Android leaves when it redacts location: the fields remain, every rational is 0/0.
const zeroed = {
  [piexif.GPSIFD.GPSLatitudeRef]: "",
  [piexif.GPSIFD.GPSLatitude]: [[0, 0], [0, 0], [0, 0]],
  [piexif.GPSIFD.GPSLongitudeRef]: "",
  [piexif.GPSIFD.GPSLongitude]: [[0, 0], [0, 0], [0, 0]],
};
// piexifjs predates the EXIF 2.31 zone-offset tags, so teach it the one we need.
const OFFSET_TIME_ORIGINAL = 0x9011;
piexif.TAGS.Exif[OFFSET_TIME_ORIGINAL] = { name: "OffsetTimeOriginal", type: "Ascii" };

const taken = { [piexif.ExifIFD.DateTimeOriginal]: "2026:10:01 12:00:00" };
const takenWithZone = { ...taken, [OFFSET_TIME_ORIGINAL]: "+09:00" };

const cases = [
  { file: "gps-and-zone.jpg", exif: { GPS: taipei, Exif: takenWithZone }, coords: "present", captureTime: true, zoneOffset: true },
  { file: "gps-no-zone.jpg", exif: { GPS: taipei, Exif: taken }, coords: "present", captureTime: true, zoneOffset: false },
  { file: "no-gps.jpg", exif: { Exif: takenWithZone }, coords: "absent", captureTime: true, zoneOffset: true },
  { file: "gps-zeroed.jpg", exif: { GPS: zeroed, Exif: takenWithZone }, coords: "stripped", captureTime: true, zoneOffset: true },
  { file: "no-metadata.jpg", exif: null, coords: "absent", captureTime: false, zoneOffset: false },
  { file: "duplicate-of-gps-and-zone.jpg", exif: { GPS: taipei, Exif: takenWithZone }, coords: "present", captureTime: true, zoneOffset: true, duplicateOf: "gps-and-zone.jpg" },
];

mkdirSync(outDir, { recursive: true });
const manifest = [];
for (const { file, exif, ...expected } of cases) {
  const dataUrl = exif ? piexif.insert(piexif.dump(exif), blankJpeg) : blankJpeg;
  const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
  writeFileSync(new URL(file, outDir), bytes);

  // Check the file really carries what the manifest claims, so the manifest cannot drift.
  const read = (await exifr.parse(bytes)) ?? {};
  assert.equal(read.DateTimeOriginal !== undefined, expected.captureTime, `${file}: capture time`);
  assert.equal(read.OffsetTimeOriginal !== undefined, expected.zoneOffset, `${file}: zone offset`);
  assert.equal("GPSLatitude" in read, expected.coords !== "absent", `${file}: GPS fields`);
  if (expected.coords === "stripped") assert.ok(Number.isNaN(read.latitude), `${file}: zeroed`);

  manifest.push({ file, ...expected });
}
writeFileSync(new URL("manifest.json", outDir), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${cases.length} photos and manifest.json`);
