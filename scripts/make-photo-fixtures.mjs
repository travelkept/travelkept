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
// plus a duplicate, a TIFF the browser cannot open, and a damaged JPEG and a damaged HEIC. The
// damaged HEIC is only a HEIC's signature, so neither a browser nor the app's own HEIC decoder can
// read it (spec/features/photo-import.md, "When something fails").
//
// One more is left out of the whole set, for importing a HEIC (spec/features/photo-import.md,
// "Reading metadata"): a real HEIC as an iPhone writes it, 640x480 pixels stored with an `irot`
// box that turns them a quarter clockwise and the same turn as EXIF orientation 6, so read upright,
// turned once, it is 480x640 with red at its top right.
//
//   12:00  iphone.heic            spot A, Apple iPhone 15, orientation 6  placed   log iphone: alone at spot A
//
// It is encoded by libheif's heif-enc (with its x265 plugin), which is not an npm package: the
// HEIC is made again when heif-enc is on the PATH, and otherwise the committed one is kept. Either
// way it is checked below by decoding it with the app's own decoder, libheif-js.
//
// One more photo is left out of the whole set the import tests select, so adding it changed
// none of their counts. Only a test naming it selects it, together with gps-and-zone.jpg:
//
//   10:01  visit-a-burst.jpg      56 m north of spot A    placed          joins log A: a second burst a
//                                                                         little more than one step of a
//                                                                         visit away, at the same place
//
// One more is left out for reading a large photo (spec/features/photo-import.md, "Reading
// metadata"): its long edge is over 1600 and it is turned by its orientation, so the copy is
// reduced and turned upright together, 1066 or 1067 wide and 1600 high, red at its top right.
//
//   17:00  large-rotated.jpg      spot B, 3000x2000, orientation 6        placed: joins log B, the same day
//                                                                         at the same place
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
// Thirteen more, left out of the whole set, for correcting a camera's clock
// (spec/features/photo-import.md, "Correcting a camera's clock"): a phone (Make "Google", Model
// "Pixel 8") with coordinates and offsets at spot C, then at spot D about 1.7 km east, and a camera
// (Make "SONY", Model "ILCE-6000") with neither, whose clock is one hour behind. Its photos were
// taken at spot D at 11:11 - 11:23 but say 10:11 - 10:23, between the phone's photos at spot C, so
// imported uncorrected they are estimated at C; corrected by +1 h 00 min they are estimated at D.
// Only a shift of 58 to 62 minutes lines up all five with the phone's photos (within 5 minutes);
// any other lines up at most four and no shift none, so the suggestion is +1 h 00 min.
//
//   3 Oct 09:45  clock-phone-c-0945.jpg  spot C, Google Pixel 8   placed   log clock-C: 09:45 - 10:45
//   3 Oct 10:05  clock-phone-c-1005.jpg  spot C                   placed
//   3 Oct 10:29  clock-phone-c-1029.jpg  spot C                   placed
//   3 Oct 10:45  clock-phone-c-1045.jpg  spot C                   placed
//   3 Oct 11:00  clock-phone-d-1100.jpg  spot D, Google Pixel 8   placed   log clock-D: 11:00 - 11:35
//   3 Oct 11:14  clock-phone-d-1114.jpg  spot D                   placed
//   3 Oct 11:20  clock-phone-d-1120.jpg  spot D                   placed
//   3 Oct 11:35  clock-phone-d-1135.jpg  spot D                   placed
//   3 Oct 10:11  clock-sony-1011.jpg     SONY ILCE-6000, no coordinates, no offset
//   3 Oct 10:14  clock-sony-1014.jpg       (really 11:11 - 11:23)  estimated at C uncorrected, at D corrected
//   3 Oct 10:17  clock-sony-1017.jpg
//   3 Oct 10:20  clock-sony-1020.jpg
//   3 Oct 10:23  clock-sony-1023.jpg
//
// Two more of the same camera, for which photos count and times to the minute:
//
//   3 Oct 10:11:45  clock-sony-seconds.jpg    SONY ILCE-6000, no coordinates, no offset, with seconds
//                                             alone: no place; its real time typed differs by whole minutes
//   3 Oct 18:00     clock-sony-file-time.jpg  SONY ILCE-6000, no capture time; the test sets the file's
//                                             modification time to this: a time from the file, never corrected
//
// Apart from the cases, and not in the manifest, six scenes drawn in flat shapes (scene-*.jpg), with
// no metadata, for tests whose screenshots should show pictures.
//
// The video starts as a HEIC does, with an ftyp box; only its brand tells it apart, so a reader that
// takes every ftyp box for a photo is caught.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

/** A JPEG whose pixel at (u, v), each from 0 to 1 across and down, is what `color` gives. */
function sceneJpeg(width, height, color) {
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(color(x / width, y / height, x, y), (y * width + x) * 4);
  }
  return jpeg.encode({ data, width, height }, 82).data;
}

const buildings = [0.45, 0.62, 0.38, 0.7, 0.52, 0.66, 0.42, 0.58];
const scenes = {
  // Sky over sea.
  sea: [1200, 900, (u, v, x, y) => (v < 0.58 ? mix([96, 165, 230], [205, 232, 250], v / 0.58) : mix([20, 120, 160], [8, 60, 100], (v - 0.58) / 0.42 + ((y % 46) < 5 && (x % 170) < 90 ? -0.35 : 0)))],
  sunset: [1200, 900, (u, v, x, y) => (v > 0.68 ? [45, 25, 55] : inCircle(x, y, 600, 560, 150) ? [255, 214, 110] : mix([70, 40, 110], [250, 130, 70], v / 0.68))],
  hill: [1200, 900, (u, v, x, y) => (inCircle(x, y, 380, 1350, 800) ? [70, 140, 70] : inCircle(x, y, 1050, 1250, 640) ? [110, 170, 80] : inCircle(x, y, 960, 170, 80) ? [255, 225, 120] : mix([150, 200, 240], [230, 244, 250], v))],
  skyline: [1200, 900, (u, v, x, y) => {
    const i = Math.floor(u * buildings.length), left = u * buildings.length - i;
    if (left > 0.08 && v > 1 - buildings[i]) return (x % 40) > 24 && (y % 56) > 36 ? [250, 215, 130] : [40, 52, 78];
    return mix([120, 140, 190], [245, 205, 180], v);
  }],
  // Portrait: a mountain, and a red gate.
  mountain: [900, 1200, (u, v) => (v > 0.8 ? [60, 110, 80] : v > 0.3 + Math.abs(u - 0.5) * 0.9 ? (v < 0.44 ? [245, 248, 250] : [85, 100, 130]) : mix([100, 160, 225], [215, 235, 248], v))],
  gate: [900, 1200, (u, v) => ((v > 0.28 && v < 0.35 && u > 0.1 && u < 0.9) || (v > 0.42 && v < 0.46 && u > 0.18 && u < 0.82) || (v > 0.3 && v < 0.86 && ((u > 0.22 && u < 0.3) || (u > 0.7 && u < 0.78))) ? [200, 50, 40] : v > 0.86 ? [150, 140, 125] : mix([175, 210, 235], [240, 235, 220], v))],
};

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

/** Whether a program can be run, by asking it for its help. */
function canRun(program) {
  try {
    execFileSync(program, ["--help"], { stdio: "ignore" });
    return true;
  } catch (e) {
    return e.code !== "ENOENT";
  }
}

/**
 * `jpegBytes` encoded as HEIC by heif-enc, which keeps the JPEG's EXIF and turns its orientation
 * into an `irot` box, as an iPhone writes both. Without heif-enc, the committed `file` is kept.
 */
function heicFrom(file, jpegBytes) {
  if (!canRun("heif-enc")) {
    const kept = new URL(file, outDir);
    if (!existsSync(kept)) throw new Error(`${file} needs heif-enc (libheif's examples with the x265 plugin) to be made`);
    console.log(`heif-enc not found: keeping the committed ${file}`);
    return readFileSync(kept);
  }
  const dir = mkdtempSync(join(tmpdir(), "heic-fixture-"));
  try {
    writeFileSync(join(dir, "in.jpg"), jpegBytes);
    execFileSync("heif-enc", ["-q", "50", "-o", join(dir, "out.heic"), join(dir, "in.jpg")], { stdio: "ignore" });
    return readFileSync(join(dir, "out.heic"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The primary image of a HEIC as libheif-js decodes it, turned as the file says: width, height and RGBA. */
async function decodeHeic(bytes) {
  const require = createRequire(import.meta.url);
  const libheif = await require("libheif-js/libheif-wasm/libheif.js")({ wasmBinary: readFileSync(require.resolve("libheif-js/libheif-wasm/libheif.wasm")) });
  const context = libheif.heif_context_alloc();
  try {
    const error = libheif.heif_context_read_from_memory(context, bytes);
    if (error.code !== libheif.heif_error_code.heif_error_Ok) throw new Error(error.message);
    const handle = libheif.heif_context_get_primary_image_handle(context);
    const image = await libheif.heif_js_decode_image2(handle, libheif.heif_colorspace.heif_colorspace_RGB, libheif.heif_chroma.heif_chroma_interleaved_RGBA);
    const { width, height, stride, data } = image.channels[0];
    const rgba = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) rgba.set(data.subarray(y * stride, y * stride + width * 4), y * width * 4);
    libheif.heif_image_release(image.image);
    libheif.heif_image_handle_release(handle);
    return { width, height, data: rgba };
  } finally {
    libheif.heif_context_free(context);
  }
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
// Spot C, about 1.9 km south of spot A, and spot D, about 1.7 km east of spot C.
const spotC = gps([25, 1], [121, 30]);
const spotD = gps([25, 1], [121, 31]);
// Kaohsiung, about 300 km south-west of spots A and B.
const kaohsiung = gps([22, 37], [120, 18]);
/** A point given to the hundredth of a second of arc, north and east. */
const gpsSeconds = ([latDeg, latMin, latSec], [lngDeg, lngMin, lngSec]) => ({
  [piexif.GPSIFD.GPSLatitudeRef]: "N",
  [piexif.GPSIFD.GPSLatitude]: [[latDeg, 1], [latMin, 1], [Math.round(latSec * 100), 100]],
  [piexif.GPSIFD.GPSLongitudeRef]: "E",
  [piexif.GPSIFD.GPSLongitude]: [[lngDeg, 1], [lngMin, 1], [Math.round(lngSec * 100), 100]],
});
// Arashiyama: a café, and the station 2.17 seconds of latitude, about 67 m, north of it.
const arashiyamaCafe = gpsSeconds([35, 0, 51], [135, 40, 39]);
const arashiyamaStation = gpsSeconds([35, 0, 53.17], [135, 40, 39]);
// Kibune: the shrine, and 1.81 seconds of latitude, about 56 m, north of it in its grounds.
const kibuneShrine = gpsSeconds([35, 7, 18], [135, 45, 47]);
const kibuneUpper = gpsSeconds([35, 7, 19.81], [135, 45, 47]);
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

const takenOnDay3 = (time) => ({ [piexif.ExifIFD.DateTimeOriginal]: `2026:10:03 ${time}`, [OFFSET_TIME_ORIGINAL]: "+08:00" });
// The camera's clock records no offset, as many cameras do: its zone is the trip's.
const takenOnDay3NoZone = (time) => ({ [piexif.ExifIFD.DateTimeOriginal]: `2026:10:03 ${time}` });
const takenInKyoto = (day, time) => ({ [piexif.ExifIFD.DateTimeOriginal]: `2026:10:0${String(day)} ${time}`, [OFFSET_TIME_ORIGINAL]: "+09:00" });
const madeBy = (make, model) => ({ [piexif.ImageIFD.Make]: make, [piexif.ImageIFD.Model]: model });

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
    outcome: "placed", todo: [], localTime: "2026-10-01 17:00:00", zone: "+08:00", zoneSource: "metadata", spot: "B", log: "B",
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
  { file: "damaged.heic", bytes: heicSignature(), outcome: "unreadable" },
  { file: "damaged.jpg", bytes: damagedJpeg, outcome: "unreadable" },
  {
    file: "iphone.heic",
    jpeg: withExif(quarteredJpeg(640, 480), {
      "0th": { ...madeBy("Apple", "iPhone 15"), [piexif.ImageIFD.Orientation]: 6 },
      GPS: spotA,
      Exif: takenWithZone("12:00:00"),
    }),
    coords: "present", captureTime: true, zoneOffset: true, make: "Apple", model: "iPhone 15", camera: "Apple iPhone 15",
    orientation: 6, width: 640, height: 480, format: "HEIC", wholeSet: false,
    outcome: "placed", todo: [], localTime: "2026-10-01 12:00:00", zone: "+08:00", zoneSource: "metadata", spot: "A", log: "iphone",
  },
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
  ...[["c", "09:45"], ["c", "10:05"], ["c", "10:29"], ["c", "10:45"], ["d", "11:00"], ["d", "11:14"], ["d", "11:20"], ["d", "11:35"]].map(([spot, time]) => ({
    file: `clock-phone-${spot}-${time.replace(":", "")}.jpg`,
    bytes: withExif(blankJpeg, { "0th": madeBy("Google", "Pixel 8"), GPS: spot === "c" ? spotC : spotD, Exif: takenOnDay3(`${time}:00`) }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false, make: "Google", model: "Pixel 8", camera: "Google Pixel 8",
    outcome: "placed", todo: [], localTime: `2026-10-03 ${time}:00`, zone: "+08:00", zoneSource: "metadata", spot: spot.toUpperCase(), log: `clock-${spot.toUpperCase()}`,
  })),
  ...["10:11", "10:14", "10:17", "10:20", "10:23"].map((time) => ({
    // What importing it with the phone's photos gives, before its clock is corrected.
    file: `clock-sony-${time.replace(":", "")}.jpg`,
    bytes: withExif(blankJpeg, { "0th": madeBy("SONY", "ILCE-6000"), Exif: takenOnDay3NoZone(`${time}:00`) }),
    coords: "absent", captureTime: true, zoneOffset: false, wholeSet: false, make: "SONY", model: "ILCE-6000", camera: "SONY ILCE-6000",
    outcome: "estimated", todo: [], localTime: `2026-10-03 ${time}:00`, zone: "Asia/Taipei", zoneSource: "trip", spot: "C", log: "clock-C",
  })),
  {
    // Imported alone into a trip whose home zone is Asia/Taipei.
    file: "clock-sony-seconds.jpg",
    bytes: withExif(blankJpeg, { "0th": madeBy("SONY", "ILCE-6000"), Exif: takenOnDay3NoZone("10:11:45") }),
    coords: "absent", captureTime: true, zoneOffset: false, wholeSet: false, make: "SONY", model: "ILCE-6000", camera: "SONY ILCE-6000",
    outcome: "to-place", todo: ["no-place"], localTime: "2026-10-03 10:11:45", zone: "Asia/Taipei", zoneSource: "trip", log: "clock-seconds",
  },
  {
    // The camera names itself but not when: the test sets the file's modification time to 18:00 in Taipei.
    file: "clock-sony-file-time.jpg",
    bytes: withExif(blankJpeg, { "0th": madeBy("SONY", "ILCE-6000") }),
    coords: "absent", captureTime: false, zoneOffset: false, wholeSet: false, make: "SONY", model: "ILCE-6000", camera: "SONY ILCE-6000", modifiedAt: "2026-10-03T10:00:00Z",
    outcome: "to-place", todo: ["no-place", "time-from-file"], localTime: "2026-10-03 18:00:00", zone: "Asia/Taipei", zoneSource: "trip", log: "clock-file-time",
  },
  // Places a short walk apart (spec/features/photo-import.md, "Placing photos"): at Arashiyama a
  // café in the morning and the station 67 m away in the afternoon, and at Kibune two bursts 56 m
  // apart in the shrine's grounds. Day 5 and day 6, at +09:00.
  ...[["cafe", "10:20"], ["cafe", "10:31"], ["station", "16:57"]].map(([spot, time]) => ({
    file: `arashiyama-${spot}-${time.replace(":", "")}.jpg`,
    bytes: withExif(blankJpeg, { GPS: spot === "cafe" ? arashiyamaCafe : arashiyamaStation, Exif: takenInKyoto(5, `${time}:00`) }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false,
    outcome: "placed", todo: [], localTime: `2026-10-05 ${time}:00`, zone: "+09:00", zoneSource: "metadata", log: `arashiyama-${spot}`,
  })),
  ...[["shrine", "11:00"], ["shrine", "11:03"], ["upper", "11:20"]].map(([spot, time]) => ({
    file: `kibune-${spot}-${time.replace(":", "")}.jpg`,
    bytes: withExif(blankJpeg, { GPS: spot === "shrine" ? kibuneShrine : kibuneUpper, Exif: takenInKyoto(6, `${time}:00`) }),
    coords: "present", captureTime: true, zoneOffset: true, wholeSet: false,
    outcome: "placed", todo: [], localTime: `2026-10-06 ${time}:00`, zone: "+09:00", zoneSource: "metadata", log: "kibune",
  })),
  { file: "clip.mp4", bytes: mp4Signature(), wholeSet: false, outcome: "not-a-photo" },
  { file: "notes.txt", bytes: Buffer.from("Day 1: the temple, then noodles.\nDay 2: the market.\n"), wholeSet: false, outcome: "not-a-photo" },
];

mkdirSync(outDir, { recursive: true });
const written = new Map();
const manifest = [];
for (const { file, bytes: given, jpeg: heicSource, ...expected } of cases) {
  const bytes = heicSource === undefined ? given : heicFrom(file, heicSource);
  writeFileSync(new URL(file, outDir), bytes);
  written.set(file, bytes);

  // Check the file really is what the manifest claims, so the manifest cannot drift.
  assert.equal(hasImageSignature(bytes), expected.outcome !== "not-a-photo", `${file}: an image signature exactly when it is a photo`);
  if (expected.outcome === "unsupported") {
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "II*\0", `${file}: TIFF signature`);
  } else if (expected.outcome === "not-a-photo") {
    assert.ok(!hasImageSignature(bytes), `${file}: no image signature`);
  } else if (expected.outcome === "unreadable" && file.endsWith(".heic")) {
    assert.equal(bytes.subarray(4, 12).toString("latin1"), "ftypheic", `${file}: HEIC signature`);
    await assert.rejects(decodeHeic(bytes), `${file}: must not decode`);
  } else if (expected.outcome === "unreadable") {
    assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], `${file}: JPEG start marker`);
    assert.throws(() => jpeg.decode(bytes), `${file}: must not decode`);
  } else if (expected.format === "HEIC") {
    // The metadata is the JPEG's that heif-enc kept, so it is checked there; the HEIC must hold an
    // Exif item and decode upright: red at its top right once turned.
    assert.ok(hasImageSignature(bytes) && bytes.includes(Buffer.from("Exif", "latin1")), `${file}: a HEIC with an Exif item`);
    // Turned twice over, as an iPhone writes it: the box the decoder applies, and the orientation it must not.
    assert.ok(bytes.includes(Buffer.from("irot", "latin1")), `${file}: an irot box`);
    if (heicSource !== undefined) {
      // heif-enc keeps the JPEG's EXIF as it is, orientation 6 among it (checked below).
      const app1 = heicSource.indexOf(Buffer.from("Exif\0\0", "latin1"));
      const tiff = heicSource.subarray(app1 + 6, app1 - 2 + heicSource.readUInt16BE(app1 - 2));
      assert.ok(bytes.includes(tiff), `${file}: the JPEG's EXIF, orientation included, kept in the HEIC`);
    }
    if (heicSource !== undefined) {
      const read = (await exifr.parse(heicSource, { translateValues: false, reviveValues: false })) ?? {};
      assert.equal(read.DateTimeOriginal, "2026:10:01 12:00:00", `${file}: capture time`);
      assert.equal(read.OffsetTimeOriginal, "+08:00", `${file}: zone offset`);
      assert.equal([read.latitude, read.longitude].join(), [25 + 2 / 60, 121.5].join(), `${file}: spot A`);
      assert.equal(read.Orientation, expected.orientation, `${file}: orientation`);
      assert.equal(`${read.Make} ${read.Model}`, expected.camera, `${file}: camera`);
    }
    const image = await decodeHeic(bytes);
    // Its size as stored, as for the JPEGs, so turned a quarter it decodes the other way round.
    assert.deepEqual([image.width, image.height], [expected.height, expected.width], `${file}: size, turned`);
    const at = (x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
    const red = ([r, g, b]) => r > 150 && g < 100 && b < 100;
    assert.ok(red(at(image.width - 10, 10)) && !red(at(10, 10)) && !red(at(image.width - 10, image.height - 10)), `${file}: red at the top right`);
  } else {
    const read = (await exifr.parse(bytes, { translateValues: false })) ?? {};
    assert.equal(read.DateTimeOriginal !== undefined, expected.captureTime, `${file}: capture time`);
    assert.equal(read.OffsetTimeOriginal !== undefined, expected.zoneOffset, `${file}: zone offset`);
    assert.equal("GPSLatitude" in read, expected.coords !== "absent", `${file}: GPS fields`);
    if (expected.coords === "stripped") assert.ok(Number.isNaN(read.latitude), `${file}: zeroed`);
    assert.equal(read.Orientation, expected.orientation, `${file}: orientation`);
    assert.equal(read.Make, expected.make, `${file}: make`);
    assert.equal(read.Model, expected.model, `${file}: model`);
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
// The places a short walk apart are as far apart as their comments say, on the app's own sphere.
for (const [a, b, meters] of [["arashiyama-cafe-1020.jpg", "arashiyama-station-1657.jpg", 67], ["kibune-shrine-1100.jpg", "kibune-upper-1120.jpg", 56]]) {
  const [p, q] = await Promise.all([a, b].map((f) => exifr.parse(written.get(f), { translateValues: false })));
  const rad = Math.PI / 180;
  const h = Math.sin(((q.latitude - p.latitude) * rad) / 2) ** 2 + Math.cos(p.latitude * rad) * Math.cos(q.latitude * rad) * Math.sin(((q.longitude - p.longitude) * rad) / 2) ** 2;
  assert.equal(Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h))), meters, `${a} and ${b}: ${String(meters)} m apart`);
}
for (const [name, [width, height, color]] of Object.entries(scenes)) writeFileSync(new URL(`scene-${name}.jpg`, outDir), sceneJpeg(width, height, color));
writeFileSync(new URL("manifest.json", outDir), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${String(cases.length)} files, ${String(Object.keys(scenes).length)} scenes and manifest.json`);
