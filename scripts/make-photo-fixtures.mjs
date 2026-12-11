// Generates the photo fixture set (spec/implementation-guidelines.md, "Verification by
// running"): one synthetic photo per case the import spec distinguishes, plus a manifest of what
// each should produce. Run with `npm run fixtures`; the output is committed.
//
// The capture times make one day in Taipei, all at +08:00, so the visit and neighbour rules of
// spec/features/photo-import.md, "Placing photos", each have a case. `log` names the log each
// photo should end up in; photos with the same `log` share one card:
//
//   10:00  gps-and-zone.jpg       spot A                  placed          log A: one visit, 10:00 - 10:40,
//   10:10  visit-a-second.jpg     spot A                  placed                 five photos, one of
//   10:20  no-gps.jpg             no coordinates          estimated at A          them estimated
//   10:30  visit-a-fourth.jpg     spot A                  placed                 (neighbours 20 min apart)
//   10:40  gps-no-zone.jpg        spot A, no offset       placed, zone from the coordinates
//   15:00  no-gps-moved.jpg       no coordinates          to do           log burst: neighbours at A and B,
//   15:04  no-gps-burst.jpg       no coordinates          to do                  chained within 5 minutes
//   16:00  large.jpg              spot B, 3000x2000       placed          log B: one visit, two photos
//   16:10  rotated.jpg            spot B, orientation 6   placed
//   20:00  gps-zeroed.jpg         coordinates stripped    to do           log zeroed: no neighbour after it vouches
//   20:03  no-metadata.jpg        nothing; the test sets the file's modification time to this
//                                                         to do           log no-metadata: a time from the file
//                                                                         keeps a photo to its own log
//
// plus a duplicate, a TIFF and a HEIC the browser cannot open, and a damaged JPEG. The HEIC is
// only its signature: a real one cannot be encoded here, and what matters is that the browser
// cannot decode it and the signature names the format.
//
// One more photo is left out of the whole set the import tests select, so adding it changed
// none of their counts. Only a test naming it selects it, together with gps-and-zone.jpg:
//
//   10:01  visit-a-burst.jpg      56 m north of spot A    placed          joins log A: a second burst a
//                                                                         little more than one step of a
//                                                                         visit away, at the same place
//
// One more is left out for reading a large photo (spec/features/photo-import.md, "Reading
// metadata"): its long edge is over 2048 and it is turned by its orientation, so the copy is
// reduced and turned upright together, 1365 or 1366 wide and 2048 high, red at its top right.
//
//   17:00  large-rotated.jpg      spot B, 3000x2000, orientation 6        placed: its own log when selected alone
//
// Three more files are left out of the whole set, for choosing photos (spec/features/photo-import.md,
// "Choosing photos"): a file is a photo when the browser calls it an image or its first bytes name
// an image format, and anything else is skipped and counted, never read.
//
//   18:00  photo-without-extension  spot B, no file extension, so no type   placed: told by its JPEG signature
//          clip.mp4               a video's first box (ISO-BMFF, brand isom)   not a photo: skipped
//          notes.txt              a few lines of text                         not a photo: skipped
//
// One more, left out of the whole set, for what the map frames after an import
// (spec/features/photo-import.md, "After import"): a second day about 300 km south of spot A, so an
// import with it spans more than 100 km and the map frames only its first day.
//
//   2 Oct 09:00  kaohsiung-day-2.jpg  Kaohsiung, about 300 km from spot A   placed   log kaohsiung
//
// The video starts as a HEIC does, with an ftyp box; only its brand tells it apart, so a reader that
// takes every ftyp box for a photo is caught.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { mkdirSync, writeFileSync } from "node:fs";
import exifr from "exifr";
import jpeg from "jpeg-js";
import piexif from "piexifjs";

const outDir = new URL("../tests/fixtures/photos/", import.meta.url);

// A 1x1 JPEG with no metadata.
const blankJpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  "base64",
);

/** A JPEG of the given size, red in its top-left quarter and blue elsewhere, so a test can tell which way up it is. */
function quarteredJpeg(width, height) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const red = x < width / 2 && y < height / 2;
      data[i] = red ? 220 : 30;
      data[i + 1] = 30;
      data[i + 2] = red ? 30 : 220;
      data[i + 3] = 255;
    }
  }
  return jpeg.encode({ data, width, height }, 90).data;
}

/** An 8x8 uncompressed RGB baseline TIFF: valid, and a format browsers do not open. */
function smallTiff() {
  const entries = [
    [256, 3, 1, 8], // ImageWidth
    [257, 3, 1, 8], // ImageLength
    [258, 3, 3, 134], // BitsPerSample, three values stored at 134
    [259, 3, 1, 1], // Compression: none
    [262, 3, 1, 2], // PhotometricInterpretation: RGB
    [273, 4, 1, 140], // StripOffsets
    [277, 3, 1, 3], // SamplesPerPixel
    [278, 3, 1, 8], // RowsPerStrip
    [279, 4, 1, 192], // StripByteCounts
    [284, 3, 1, 1], // PlanarConfiguration: chunky
  ];
  const b = Buffer.alloc(140 + 192);
  b.write("II", 0, "latin1");
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(8, 4);
  b.writeUInt16LE(entries.length, 8);
  entries.forEach(([tag, type, count, value], i) => {
    const at = 10 + i * 12;
    b.writeUInt16LE(tag, at);
    b.writeUInt16LE(type, at + 2);
    b.writeUInt32LE(count, at + 4);
    if (type === 3 && count === 1) b.writeUInt16LE(value, at + 8);
    else b.writeUInt32LE(value, at + 8);
  });
  b.writeUInt32LE(0, 10 + entries.length * 12); // no next IFD; ends at 134
  for (let i = 0; i < 3; i++) b.writeUInt16LE(8, 134 + i * 2);
  for (let i = 0; i < 64; i++) b.set([40, 160, 90], 140 + i * 3);
  return b;
}

/** An ISO-BMFF `ftyp` box of brand `heic`, as a HEIC photo starts, followed by bytes no decoder can use. */
function heicSignature() {
  const brands = ["heic", "mif1", "heic"]; // major brand, then the compatible brands
  const box = Buffer.alloc(8 + 4 + 4 + (brands.length - 1) * 4);
  box.writeUInt32BE(box.length, 0);
  box.write("ftyp", 4, "latin1");
  box.write(brands[0], 8, "latin1");
  box.writeUInt32BE(0, 12); // minor version
  brands.slice(1).forEach((b, i) => box.write(b, 16 + i * 4, "latin1"));
  return Buffer.concat([box, Buffer.from("not the rest of a HEIC file. ".repeat(8))]);
}

/** The start of an MP4 video: an ftyp box of brand isom, then bytes that are not a picture. */
function mp4Signature() {
  const brands = ["isom", "isom", "iso2", "avc1", "mp41"];
  const box = Buffer.alloc(8 + 4 + 4 + (brands.length - 1) * 4);
  box.writeUInt32BE(box.length, 0);
  box.write("ftyp", 4, "latin1");
  box.write(brands[0], 8, "latin1");
  box.writeUInt32BE(512, 12); // minor version
  brands.slice(1).forEach((b, i) => box.write(b, 16 + i * 4, "latin1"));
  return Buffer.concat([box, Buffer.from("free", "latin1"), Buffer.from("not the rest of a video. ".repeat(8))]);
}

/** Whether `bytes` start with the signature of an image format (spec/features/photo-import.md, "Choosing photos"). */
function hasImageSignature(bytes) {
  const head = bytes.subarray(0, 12).toString("latin1");
  return (
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || // JPEG
    head.startsWith("\x89PNG") || head.startsWith("GIF8") || head.startsWith("BM") ||
    (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") ||
    head.startsWith("II*\0") || head.startsWith("MM\0*") ||
    (head.slice(4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1", "avif", "avis"].includes(head.slice(8, 12)))
  );
}

// A JPEG start marker, then bytes no decoder can make a picture of.
const damagedJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("this is not a picture, only text after a JPEG marker. ".repeat(8))]);

const dms = (deg, min) => [[deg, 1], [min, 1], [0, 1]];
const gps = (lat, lng) => ({
  [piexif.GPSIFD.GPSLatitudeRef]: "N",
  [piexif.GPSIFD.GPSLatitude]: dms(...lat),
  [piexif.GPSIFD.GPSLongitudeRef]: "E",
  [piexif.GPSIFD.GPSLongitude]: dms(...lng),
});
// Spot A and spot B, about 3.7 km apart in Taipei.
const spotA = gps([25, 2], [121, 30]);
// 1.81 seconds of latitude, about 56 m, north of spot A: more than one 50 m step of a visit, well
// within the 100 m of spot A's place.
const nearSpotA = { ...spotA, [piexif.GPSIFD.GPSLatitude]: [[25, 1], [2, 1], [181, 100]] };
const spotB = gps([25, 4], [121, 30]);
// Kaohsiung, about 300 km south-west of spots A and B.
const kaohsiung = gps([22, 37], [120, 18]);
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

const taken = (time) => ({ [piexif.ExifIFD.DateTimeOriginal]: `2026:10:01 ${time}` });
const takenWithZone = (time) => ({ ...taken(time), [OFFSET_TIME_ORIGINAL]: "+08:00" });
const takenOnDay2 = (time) => ({ [piexif.ExifIFD.DateTimeOriginal]: `2026:10:02 ${time}`, [OFFSET_TIME_ORIGINAL]: "+08:00" });

/** The JPEG `base` with `exif` inserted. */
function withExif(base, exif) {
  const dataUrl = piexif.insert(piexif.dump(exif), `data:image/jpeg;base64,${base.toString("base64")}`);
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

// Each case: the bytes, what its metadata holds (checked below), and what importing it should give:
// - outcome: the summary row it counts in ("placed", "estimated", "to-place", "duplicate",
//   "unsupported", "unreadable");
// - todo: the reasons it is on the to-do list for;
// - localTime: the time the timeline shows, on the clock where it was taken;
// - zone and zoneSource: the log's zone as trip.json writes it ("trip" is the trip's home zone,
//   which the import test sets to Asia/Taipei);
// - spot: the place it ends up at, if any;
// - log: the log it ends up in. Photos with the same `log` share one log, whose time is its
//   earliest photo's; an "estimated" outcome is the photo's own mark, a `todo` is its log's.
// - wholeSet: false for a photo left out of the whole set, selected only by a test naming it;
// - metersNorthOfA: how far north of spot A its coordinates are, checked below.
const cases = [
  {
    file: "gps-and-zone.jpg",
    bytes: withExif(blankJpeg, { GPS: spotA, Exif: takenWithZone("10:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true,
    outcome: "placed", todo: [], localTime: "2026-10-01 10:00:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "A",
  },
  {
    file: "visit-a-second.jpg",
    bytes: withExif(blankJpeg, { GPS: spotA, Exif: takenWithZone("10:10:00") }),
    coords: "present", captureTime: true, zoneOffset: true,
    outcome: "placed", todo: [], localTime: "2026-10-01 10:10:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "A",
  },
  {
    file: "visit-a-burst.jpg",
    bytes: withExif(blankJpeg, { GPS: nearSpotA, Exif: takenWithZone("10:01:00") }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false, metersNorthOfA: 56,
    outcome: "placed", todo: [], localTime: "2026-10-01 10:01:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "A",
  },
  {
    file: "no-gps.jpg",
    bytes: withExif(blankJpeg, { Exif: takenWithZone("10:20:00") }),
    coords: "absent", captureTime: true, zoneOffset: true,
    outcome: "estimated", todo: [], localTime: "2026-10-01 10:20:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "A",
  },
  {
    file: "visit-a-fourth.jpg",
    bytes: withExif(blankJpeg, { GPS: spotA, Exif: takenWithZone("10:30:00") }),
    coords: "present", captureTime: true, zoneOffset: true,
    outcome: "placed", todo: [], localTime: "2026-10-01 10:30:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "A",
  },
  {
    file: "gps-no-zone.jpg",
    bytes: withExif(blankJpeg, { GPS: spotA, Exif: taken("10:40:00") }),
    coords: "present", captureTime: true, zoneOffset: false,
    outcome: "placed", todo: [], localTime: "2026-10-01 10:40:00", zone: "Asia/Taipei", zoneSource: "coordinates", spot: "A", log: "A",
  },
  {
    file: "no-gps-moved.jpg",
    bytes: withExif(blankJpeg, { Exif: takenWithZone("15:00:00") }),
    coords: "absent", captureTime: true, zoneOffset: true,
    outcome: "to-place", todo: ["no-place"], localTime: "2026-10-01 15:00:00", zone: "+08:00", zoneSource: "metadata", log: "burst",
  },
  {
    file: "no-gps-burst.jpg",
    bytes: withExif(blankJpeg, { Exif: takenWithZone("15:04:00") }),
    coords: "absent", captureTime: true, zoneOffset: true,
    outcome: "to-place", todo: ["no-place"], localTime: "2026-10-01 15:04:00", zone: "+08:00", zoneSource: "metadata", log: "burst",
  },
  {
    file: "large.jpg",
    bytes: withExif(quarteredJpeg(3000, 2000), { GPS: spotB, Exif: takenWithZone("16:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true, width: 3000, height: 2000,
    outcome: "placed", todo: [], localTime: "2026-10-01 16:00:00", zone: "+08:00", zoneSource: "metadata", spot: "B", log: "B",
  },
  {
    file: "rotated.jpg",
    bytes: withExif(quarteredJpeg(300, 200), { "0th": { [piexif.ImageIFD.Orientation]: 6 }, GPS: spotB, Exif: takenWithZone("16:10:00") }),
    coords: "present", captureTime: true, zoneOffset: true, width: 300, height: 200, orientation: 6,
    outcome: "placed", todo: [], localTime: "2026-10-01 16:10:00", zone: "+08:00", zoneSource: "metadata", spot: "B", log: "B",
  },
  {
    file: "large-rotated.jpg",
    bytes: withExif(quarteredJpeg(3000, 2000), { "0th": { [piexif.ImageIFD.Orientation]: 6 }, GPS: spotB, Exif: takenWithZone("17:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true, width: 3000, height: 2000, orientation: 6, wholeSet: false,
    outcome: "placed", todo: [], localTime: "2026-10-01 17:00:00", zone: "+08:00", zoneSource: "metadata", spot: "B", log: "large-rotated",
  },
  {
    file: "gps-zeroed.jpg",
    bytes: withExif(blankJpeg, { GPS: zeroed, Exif: takenWithZone("20:00:00") }),
    coords: "stripped", captureTime: true, zoneOffset: true,
    outcome: "to-place", todo: ["no-place"], localTime: "2026-10-01 20:00:00", zone: "+08:00", zoneSource: "metadata", log: "zeroed",
  },
  {
    // The test sets this file's modification time to 2026-10-01 20:03 in Taipei before importing,
    // within five minutes of gps-zeroed.jpg: a time from the file still keeps it to its own log.
    file: "no-metadata.jpg",
    bytes: blankJpeg,
    coords: "absent", captureTime: false, zoneOffset: false, modifiedAt: "2026-10-01T12:03:00Z",
    outcome: "to-place", todo: ["no-place", "time-from-file"], localTime: "2026-10-01 20:03:00", zone: "Asia/Taipei", zoneSource: "trip", log: "no-metadata",
  },
  {
    file: "duplicate-of-gps-and-zone.jpg",
    bytes: withExif(blankJpeg, { GPS: spotA, Exif: takenWithZone("10:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true, duplicateOf: "gps-and-zone.jpg",
    outcome: "duplicate",
  },
  { file: "unsupported.tiff", bytes: smallTiff(), outcome: "unsupported", format: "TIFF" },
  { file: "unsupported.heic", bytes: heicSignature(), outcome: "unsupported", format: "HEIC" },
  { file: "damaged.jpg", bytes: damagedJpeg, outcome: "unreadable" },
  {
    // No extension, so neither a picker nor a drop gives it an image type: only its signature says it is a JPEG.
    file: "photo-without-extension",
    bytes: withExif(blankJpeg, { GPS: spotB, Exif: takenWithZone("18:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false,
    outcome: "placed", todo: [], localTime: "2026-10-01 18:00:00", zone: "+08:00", zoneSource: "metadata", spot: "B", log: "no-extension",
  },
  {
    file: "kaohsiung-day-2.jpg",
    bytes: withExif(blankJpeg, { GPS: kaohsiung, Exif: takenOnDay2("09:00:00") }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false,
    outcome: "placed", todo: [], localTime: "2026-10-02 09:00:00", zone: "+08:00", zoneSource: "metadata", spot: "K", log: "kaohsiung",
  },
  { file: "clip.mp4", bytes: mp4Signature(), wholeSet: false, outcome: "not-a-photo" },
  { file: "notes.txt", bytes: Buffer.from("Day 1: the temple, then noodles.\nDay 2: the market.\n"), wholeSet: false, outcome: "not-a-photo" },
];

mkdirSync(outDir, { recursive: true });
const written = new Map();
const manifest = [];
for (const { file, bytes, ...expected } of cases) {
  writeFileSync(new URL(file, outDir), bytes);
  written.set(file, bytes);

  // Check the file really is what the manifest claims, so the manifest cannot drift.
  assert.equal(hasImageSignature(bytes), expected.outcome !== "not-a-photo", `${file}: an image signature exactly when it is a photo`);
  if (expected.outcome === "unsupported") {
    if (expected.format === "TIFF") assert.equal(bytes.subarray(0, 4).toString("latin1"), "II*\0", `${file}: TIFF signature`);
    else assert.equal(bytes.subarray(4, 12).toString("latin1"), "ftypheic", `${file}: HEIC signature`);
  } else if (expected.outcome === "not-a-photo") {
    assert.ok(!hasImageSignature(bytes), `${file}: no image signature`);
  } else if (expected.outcome === "unreadable") {
    assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], `${file}: JPEG start marker`);
    assert.throws(() => jpeg.decode(bytes), `${file}: must not decode`);
  } else {
    const read = (await exifr.parse(bytes, { translateValues: false })) ?? {};
    assert.equal(read.DateTimeOriginal !== undefined, expected.captureTime, `${file}: capture time`);
    assert.equal(read.OffsetTimeOriginal !== undefined, expected.zoneOffset, `${file}: zone offset`);
    assert.equal("GPSLatitude" in read, expected.coords !== "absent", `${file}: GPS fields`);
    if (expected.coords === "stripped") assert.ok(Number.isNaN(read.latitude), `${file}: zeroed`);
    assert.equal(read.Orientation, expected.orientation, `${file}: orientation`);
    if (expected.metersNorthOfA !== undefined) {
      assert.equal(read.longitude, 121.5, `${file}: longitude of spot A`);
      assert.equal(Math.round((read.latitude - (25 + 2 / 60)) * 111_195), expected.metersNorthOfA, `${file}: meters north of spot A`);
    }
    const image = jpeg.decode(bytes);
    if (expected.width !== undefined) assert.deepEqual([image.width, image.height], [expected.width, expected.height], `${file}: size`);
  }
  if (expected.duplicateOf !== undefined) assert.ok(bytes.equals(written.get(expected.duplicateOf)), `${file}: byte-identical`);

  manifest.push({ file, ...expected });
}
writeFileSync(new URL("manifest.json", outDir), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${String(cases.length)} files and manifest.json`);
