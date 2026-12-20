/**
 * Reading a photo the user selected, on the device (spec/features/photo-import.md, "Reading
 * metadata"): what its metadata says, and its pixels upright and reduced for the stored copy.
 * Nothing leaves the device.
 */
import exifr from "exifr";
import { cameraName, classifyCoords, parseExifDateTime, parseExifOffset, type PhotoCoords, type PhotoReading } from "../domain";
import { decodeHeic, heicExif } from "./heic";
import { zoneAt } from "./zone-lookup";

/**
 * A photo as read, or the format it is in when the browser could not open it and its signature
 * names one, or a file that is not a photo at all. Any other failure is thrown: the photo "could
 * not be read".
 */
export type ReadPhoto =
  | { kind: "read"; reading: PhotoReading; pixels: Blob }
  | { kind: "unsupported"; format: string }
  | { kind: "not-a-photo" };

/** The long edge of a stored copy (spec/trip-format.md, "Layout"). */
const LONG_EDGE = 2048;
const QUALITY = 0.85;

interface Exif {
  Orientation?: unknown;
  DateTimeOriginal?: unknown;
  OffsetTimeOriginal?: unknown;
  Make?: unknown;
  Model?: unknown;
  GPSLatitude?: unknown;
  latitude?: number;
  longitude?: number;
}

/** `pixels` is a JPEG with no metadata; the stored copy's metadata is written from the photo record. */
export async function readPhoto(file: File): Promise<ReadPhoto> {
  // Decided from the type and the first bytes alone, so a video is skipped without being read
  // (spec/features/photo-import.md, "Choosing photos").
  if (!file.type.startsWith("image/") && !hasImageSignature(new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer()))) {
    return { kind: "not-a-photo" };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());

  // Formats a browser may not open are named from the signature before anything else is read.
  const format = unsupportedFormat(bytes);
  const heic = isHeic(bytes);

  // Read before decoding, for the photo's orientation. A failure here only means the size is
  // unknown, so the photo is decoded whole as before; it surfaces below as it always did. A HEIC's
  // metadata is in its Exif item, which exifr then reads as it reads a JPEG's.
  const parse = async () => {
    const source = heic ? heicExif(bytes) : bytes;
    if (source === undefined) return {};
    return ((await exifr.parse(source, { translateValues: false, reviveValues: false })) as Exif | undefined) ?? {};
  };
  let early: { exif: Exif } | { failure: unknown } | undefined;
  if (format === undefined) {
    try {
      early = { exif: await parse() };
    } catch (failure) {
      early = { failure };
    }
  }

  // Whether a photo can be opened is found by trying, never by asking which browser this is.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, decodeOptions(early && "exif" in early ? sizeToDecode(bytes, early.exif.Orientation) : undefined));
  } catch (e) {
    if (format) return { kind: "unsupported", format };
    if (!heic) throw e;
    // Safari opens a HEIC itself; elsewhere the app's decoder does. Its pixels are already upright,
    // so no orientation is applied again. Its own error is the one to show.
    bitmap = await createImageBitmap(await decodeHeic(bytes));
  }
  let pixels: Blob;
  try {
    pixels = await reduced(bitmap);
  } finally {
    bitmap.close();
  }

  if (early && "failure" in early) throw early.failure;
  const exif = early && "exif" in early ? early.exif : await parse();
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  const dateTime = text(exif.DateTimeOriginal);
  const offset = text(exif.OffsetTimeOriginal);
  // GPS fields present but unusable are "stripped", not "absent": the latitude comes out as NaN.
  const coords: PhotoCoords = "GPSLatitude" in exif ? classifyCoords(exif.latitude ?? Number.NaN, exif.longitude ?? Number.NaN) : { kind: "absent" };

  return {
    kind: "read",
    reading: {
      contentHash: await sha256(bytes),
      capturedAt: dateTime === undefined ? undefined : parseExifDateTime(dateTime),
      offset: offset === undefined ? undefined : parseExifOffset(offset),
      coords,
      coordsZone: coords.kind === "present" ? zoneAt(coords.lat, coords.lng) : undefined,
      modifiedAt: file.lastModified,
      camera: cameraName(text(exif.Make), text(exif.Model)),
    },
    pixels,
  };
}

/**
 * What to ask the browser for when a photo is bigger than a stored copy: decoded at the reduced
 * size at once, so the full-size bitmap is never made. Only the long edge is given, so the browser
 * keeps the aspect ratio whatever the size read here. Chromium reads these sizes as upright ones.
 * Undefined when the photo is not larger or its size is unknown: it is decoded whole.
 */
function sizeToDecode(bytes: Uint8Array, orientation: unknown): Pick<ImageBitmapOptions, "resizeWidth" | "resizeHeight"> | undefined {
  const size = imageSize(bytes);
  if (!size) return undefined;
  const turned = typeof orientation === "number" && orientation >= 5 && orientation <= 8;
  const [width, height] = turned ? [size.height, size.width] : [size.width, size.height];
  if (Math.max(width, height) <= LONG_EDGE) return undefined;
  return width >= height ? { resizeWidth: LONG_EDGE } : { resizeHeight: LONG_EDGE };
}

const decodeOptions = (resize: ReturnType<typeof sizeToDecode>): ImageBitmapOptions =>
  resize ? { imageOrientation: "from-image", resizeQuality: "high", ...resize } : { imageOrientation: "from-image" };

interface Size {
  width: number;
  height: number;
}

/** The pixel size the file's header gives, as stored (before any orientation), or undefined. Never throws. */
function imageSize(bytes: Uint8Array): Size | undefined {
  try {
    return jpegSize(bytes) ?? pngSize(bytes) ?? gifSize(bytes) ?? webpSize(bytes) ?? bmpSize(bytes);
  } catch {
    return undefined;
  }
}

const u16be = (b: Uint8Array, at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const u32be = (b: Uint8Array, at: number) => u16be(b, at) * 65536 + u16be(b, at + 2);
const u16le = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, at: number) => u16le(b, at) | ((b[at + 2] ?? 0) << 16);
const u32le = (b: Uint8Array, at: number) => u16le(b, at) + u16le(b, at + 2) * 65536;
const positive = (width: number, height: number): Size | undefined => (width > 0 && height > 0 ? { width, height } : undefined);

/** Walks the segments by their lengths, so the thumbnail inside the EXIF segment is never taken for the photo. */
function jpegSize(b: Uint8Array): Size | undefined {
  if (b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return undefined;
    const marker = b[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Markers without a length, then the start of the scan, after which there are no more headers.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return undefined;
    // SOF0 to SOF15, except DHT, JPG and DAC, which share the range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return positive(u16be(b, at + 7), u16be(b, at + 5));
    }
    at += 2 + u16be(b, at + 2);
  }
  return undefined;
}

function pngSize(b: Uint8Array): Size | undefined {
  return ascii(b, 1, 4) === "PNG" && ascii(b, 12, 16) === "IHDR" ? positive(u32be(b, 16), u32be(b, 20)) : undefined;
}

function gifSize(b: Uint8Array): Size | undefined {
  return ascii(b, 0, 4) === "GIF8" ? positive(u16le(b, 6), u16le(b, 8)) : undefined;
}

function webpSize(b: Uint8Array): Size | undefined {
  if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 12) !== "WEBP") return undefined;
  switch (ascii(b, 12, 16)) {
    case "VP8 ":
      // After the frame tag and the start code 9d 01 2a, 14 bits each.
      return positive(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
    case "VP8L": {
      const bits = u32le(b, 21);
      return positive((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    case "VP8X":
      return positive(u24le(b, 24) + 1, u24le(b, 27) + 1);
    default:
      return undefined;
  }
}

function bmpSize(b: Uint8Array): Size | undefined {
  if (ascii(b, 0, 2) !== "BM") return undefined;
  // The height is negative in a top-down bitmap.
  const height = u32le(b, 22) | 0;
  return positive(u32le(b, 18) | 0, Math.abs(height));
}

/** The bitmap scaled to fit the long edge, as JPEG. A canvas writes no metadata, so no orientation either. */
async function reduced(bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser gave no 2D canvas to draw the photo on");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas.convertToBlob({ type: "image/jpeg", quality: QUALITY });
}

/** How many first bytes tell the formats apart: an "ftyp" box's brand ends at the twelfth. */
const SIGNATURE_BYTES = 12;

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** The brand of an ISO base media file ("ftyp" box), which videos have too, so only image brands count. */
const brandOf = (bytes: Uint8Array) => (ascii(bytes, 4, 8) === "ftyp" ? ascii(bytes, 8, 12) : undefined);

const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];
const AVIF_BRANDS = ["avif", "avis"];

/** The name of an image format the file's first bytes announce that the app cannot open at all. */
function unsupportedFormat(bytes: Uint8Array): string | undefined {
  const start = ascii(bytes, 0, 4);
  return start === "II*\0" || start === "MM\0*" ? "TIFF" : undefined;
}

/** Whether the first bytes name HEIC (HEIF), which the browser may not open and the app's decoder does. */
function isHeic(bytes: Uint8Array): boolean {
  const brand = brandOf(bytes);
  return brand !== undefined && HEIC_BRANDS.includes(brand);
}

/** Whether the first bytes name an image format: the ones browsers open, HEIC, or those not supported yet. */
function hasImageSignature(head: Uint8Array): boolean {
  const start = ascii(head, 0, 4);
  const brand = brandOf(head);
  return (
    (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    start === "\x89PNG" ||
    start === "GIF8" ||
    ascii(head, 0, 2) === "BM" ||
    (start === "RIFF" && ascii(head, 8, 12) === "WEBP") ||
    (brand !== undefined && AVIF_BRANDS.includes(brand)) ||
    isHeic(head) ||
    unsupportedFormat(head) !== undefined
  );
}

/** The SHA-256 of the file as 64 lowercase hexadecimal characters (spec/trip-format.md, "trip.json"). */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
