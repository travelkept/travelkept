/**
 * Reading a photo the user selected, on the device (spec/features/photo-import.md, "Reading
 * metadata"): what its metadata says, and its pixels upright and reduced for the stored copy.
 * Nothing leaves the device.
 */
import exifr from "exifr";
import { classifyCoords, parseExifDateTime, parseExifOffset, type PhotoCoords, type PhotoReading } from "../domain";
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
  DateTimeOriginal?: unknown;
  OffsetTimeOriginal?: unknown;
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

  // Whether a photo can be opened is found by trying, never by asking which browser this is.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (e) {
    const format = unsupportedFormat(bytes);
    if (format) return { kind: "unsupported", format };
    throw e;
  }
  let pixels: Blob;
  try {
    pixels = await reduced(bitmap);
  } finally {
    bitmap.close();
  }

  const exif = ((await exifr.parse(bytes, { translateValues: false, reviveValues: false })) as Exif | undefined) ?? {};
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
    },
    pixels,
  };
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

/** The name of an image format the file's first bytes announce, among those browsers may not open. */
function unsupportedFormat(bytes: Uint8Array): string | undefined {
  const start = ascii(bytes, 0, 4);
  if (start === "II*\0" || start === "MM\0*") return "TIFF";
  const brand = brandOf(bytes);
  if (brand !== undefined && HEIC_BRANDS.includes(brand)) return "HEIC";
  return undefined;
}

/** Whether the first bytes name an image format: the ones browsers open, or those not supported yet. */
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
    unsupportedFormat(head) !== undefined
  );
}

/** The SHA-256 of the file as 64 lowercase hexadecimal characters (spec/trip-format.md, "trip.json"). */
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
