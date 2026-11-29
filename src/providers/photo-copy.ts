/**
 * The reduced copy as stored (spec/trip-format.md, "Layout"): the photo's pixels with the
 * metadata the photo itself had written back in, so a copy taken out of the folder still says when
 * and where it was taken.
 */
import piexif from "piexifjs";
import { wallClockAt, type Photo } from "../domain";

// piexifjs predates the EXIF 2.31 zone-offset tags, so it is taught the one the copy needs.
const OFFSET_TIME_ORIGINAL = 0x9011;
piexif.TAGS.Exif[OFFSET_TIME_ORIGINAL] = { name: "OffsetTimeOriginal", type: "Ascii" };

/**
 * `pixels` is a JPEG without metadata, as `readPhoto` gives. Only what the photo said goes in: its
 * capture time when the time came from the photo, its offset when the photo recorded one, and its
 * coordinates when present. No orientation, since the pixels are already upright. Taking the
 * record rather than the reading lets an edited time be written again later.
 */
export async function writeCopy(pixels: Blob, photo: Photo): Promise<Blob> {
  const exif: Record<number, unknown> = {};
  const gps: Record<number, unknown> = {};
  const { time, coords } = photo;
  if (photo.timeSource === "metadata") exif[piexif.ExifIFD.DateTimeOriginal] = exifDateTime(time);
  if (time.zoneSource === "metadata" && time.zone.kind === "offset") exif[OFFSET_TIME_ORIGINAL] = offsetText(time.zone.minutes);
  if (coords.kind === "present") {
    gps[piexif.GPSIFD.GPSLatitudeRef] = coords.lat < 0 ? "S" : "N";
    gps[piexif.GPSIFD.GPSLatitude] = piexif.GPSHelper.degToDmsRational(Math.abs(coords.lat));
    gps[piexif.GPSIFD.GPSLongitudeRef] = coords.lng < 0 ? "W" : "E";
    gps[piexif.GPSIFD.GPSLongitude] = piexif.GPSHelper.degToDmsRational(Math.abs(coords.lng));
  }
  if (Object.keys(exif).length === 0 && Object.keys(gps).length === 0) return pixels;

  const jpeg = binary(new Uint8Array(await pixels.arrayBuffer()));
  const withExif = piexif.insert(piexif.dump({ Exif: exif, GPS: gps }), jpeg);
  return new Blob([Uint8Array.from(withExif, (c) => c.charCodeAt(0))], { type: "image/jpeg" });
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** "2026:10:01 10:00:00", on the clock where the photo was taken. */
function exifDateTime(time: Photo["time"]): string {
  const w = wallClockAt(time.instant, time.zone);
  return `${pad(w.year, 4)}:${pad(w.month)}:${pad(w.day)} ${pad(w.hour)}:${pad(w.minute)}:${pad(w.second)}`;
}

/** "+08:00" */
function offsetText(minutes: number): string {
  const m = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** piexifjs works on binary strings, one character per byte. */
function binary(bytes: Uint8Array): string {
  let out = "";
  // In slices, since passing a whole photo as arguments overflows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}
