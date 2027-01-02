/**
 * A trip's folder as one zip, to take a trip out of the app and bring it back (spec/trip-format.md, "Where the
 * folders live"; spec/features/trips.md, "Exporting a trip").
 */
import { unzipSync, zipSync } from "fflate";
import type { TripContents, TripId } from "../domain";
import { findPhotoFile, findPhotoFiles } from "./photo-names";
import { readTripIn } from "./trip-file";
import type { Folder } from "./folder";

/**
 * What is wrong with a zip itself, for the screen to word in the interface's language. `detail`
 * says the same in English, as the error's details.
 */
export type ArchiveFault =
  | { kind: "not-zip"; why: string }
  | { kind: "leaves"; name: string }
  | { kind: "json-at-top" }
  | { kind: "outside"; name: string }
  | { kind: "no-folder" }
  | { kind: "many-folders"; names: string[] }
  | { kind: "no-json"; folder: string };

/** Why an archive cannot be imported, decided before anything is written. */
export interface Refusal {
  ok: false;
  reason: "invalid" | "newer-version" | "layout";
  detail: string;
  /** Absent where what is wrong is in trip.json, which `detail` names field by field. */
  fault?: ArchiveFault;
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

// NOTE: the whole zip is built and read in memory. Fine for the trips seen so far; how large a
// trip a phone can handle this way is in spec/open-questions.md, "Large exports".
export async function exportArchive(folder: Folder, id: TripId): Promise<Blob> {
  const json = await folder.read(`${id}/trip.json`);
  if (!json) throw new Error(`no trip "${id}" to export`);
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: await bytesOf(json) };
  const read = readTripIn(id, await json.text());
  const listed = await folder.list(`${id}/photos`);
  // Only the files a record names: one left by a delete or a replace that stopped halfway is not
  // the trip's (spec/trip-format.md, "Deleting photos"). A trip that cannot be read has no records
  // to go by, so it goes whole.
  const named = read.ok ? new Set(read.file.contents.photos.flatMap((p) => findPhotoFiles(listed, p))) : undefined;
  for (const name of listed) {
    if (named && !named.has(name)) continue;
    const photo = await folder.read(`${id}/photos/${name}`);
    if (photo) entries[`${id}/photos/${name}`] = await bytesOf(photo);
  }
  // Stored, not compressed: JPEG does not shrink, and stored entries open fastest anywhere.
  return new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
}

/**
 * An archive that passed every check, held in memory until the user says where it goes. Nothing is
 * written while reading, so a refused or cancelled import leaves the device as it was.
 */
export interface CheckedArchive {
  contents: TripContents;
  /** trip.json byte for byte, so fields this app does not know are kept. */
  json: Uint8Array<ArrayBuffer>;
  /** The copies of the trip's own photos, by file name. */
  photos: Map<string, Uint8Array<ArrayBuffer>>;
}

export async function readArchive(zip: Blob): Promise<{ ok: true; archive: CheckedArchive } | Refusal> {
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(await bytesOf(zip));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: "invalid", detail: `not a zip file (${why})`, fault: { kind: "not-zip", why } };
  }
  // Some Windows tools write \ between folders. Read as / before any check, so "..\x" still leaves.
  const all = Object.fromEntries(Object.entries(raw).map(([name, data]) => [name.replaceAll("\\", "/"), data]));

  const names = Object.keys(all);
  // Checked before anything is ignored, since ".." would otherwise pass as a dot-name.
  const leaving = names.find((n) => n.startsWith("/") || n.split("/").includes(".."));
  if (leaving !== undefined) return { ok: false, reason: "layout", detail: `"${leaving}" leaves the trip's folder`, fault: { kind: "leaves", name: leaving } };

  // Folder entries, and what zip tools add (__MACOSX/, .DS_Store and other dot-names), are not the trip's.
  const files = names.filter((n) => !n.endsWith("/") && !n.startsWith("__MACOSX/") && !n.split("/").some((part) => part.startsWith(".")));
  const layout = checkLayout(files);
  if (typeof layout !== "string") return layout;
  const top = layout;

  const json = entry(all, `${top}/trip.json`);
  const read = readTripIn(top, new TextDecoder().decode(json));
  if (!read.ok) return read;
  const { contents } = read.file;

  // Only the copies of the trip's own photos, found by hash, as photo-names.ts finds them on the device.
  const photoDir = `${top}/photos/`;
  const jpegs = files.filter((n) => n.startsWith(photoDir) && !n.slice(photoDir.length).includes("/") && n.endsWith(".jpg")).map((n) => n.slice(photoDir.length));
  const photos = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const p of contents.photos) {
    const name = findPhotoFile(jpegs, p);
    if (name !== undefined) photos.set(name, entry(all, `${photoDir}${name}`));
  }
  return { ok: true, archive: { contents, json, photos } };
}

/**
 * Writes an archive's trip as a new folder `id`, photos first and trip.json last, so the folder
 * does not read as a trip until it is whole. A folder already there is one an import or save left
 * partway (spec/trip-format.md, "Where the folders live"), so it is replaced. On a failure what was
 * written is removed: a trip is never partly imported.
 */
export async function writeNewTrip(folder: Folder, id: TripId, archive: CheckedArchive, json: Blob): Promise<void> {
  await folder.remove(id);
  try {
    for (const [name, data] of archive.photos) await folder.write(`${id}/photos/${name}`, new Blob([data]));
    await folder.write(`${id}/trip.json`, json);
  } catch (e) {
    await folder.remove(id);
    throw e;
  }
}

/**
 * Writes an archive's trip over the folder of the same trip (spec/trip-format.md, "Where the
 * folders live", "Replacing"): the photos, then trip.json in its one atomic write, then the photo
 * files the new record does not name. Nothing written is undone on a failure: a same name is the
 * same picture, so until trip.json is written the old trip is whole, and after it the new one is.
 */
export async function writeOverTrip(folder: Folder, archive: CheckedArchive, json: Blob): Promise<void> {
  const id = archive.contents.trip.id;
  for (const [name, data] of archive.photos) await folder.write(`${id}/photos/${name}`, new Blob([data]));
  await folder.write(`${id}/trip.json`, json);
  // NOTE: the new trip is whole once trip.json is written, and photo files no record names are
  // ignored, so a file that cannot be removed is left rather than reported as a failed import.
  for (const name of await folder.list(`${id}/photos`)) {
    if (!archive.photos.has(name)) await folder.remove(`${id}/photos/${name}`).catch(() => undefined);
  }
}

/** The one top-level folder holding trip.json, or why the zip is not laid out as a trip's folder. */
function checkLayout(files: string[]): string | Refusal {
  const refuse = (fault: ArchiveFault, detail: string): Refusal => ({ ok: false, reason: "layout", detail, fault });
  if (files.includes("trip.json")) return refuse({ kind: "json-at-top" }, "trip.json is at the top of the zip, not inside the trip's folder");
  const loose = files.find((n) => !n.includes("/"));
  if (loose !== undefined) return refuse({ kind: "outside", name: loose }, `"${loose}" is outside the trip's folder`);
  const tops = [...new Set(files.map((n) => n.split("/")[0] ?? ""))];
  const [top] = tops;
  if (top === undefined) return refuse({ kind: "no-folder" }, "the zip holds no trip folder");
  if (tops.length > 1) return refuse({ kind: "many-folders", names: tops }, `the zip holds ${String(tops.length)} folders (${tops.map((t) => `"${t}"`).join(", ")}), and an exported trip holds one trip's folder`);
  if (!files.includes(`${top}/trip.json`)) return refuse({ kind: "no-json", folder: top }, `the folder "${top}" holds no trip.json`);
  return top;
}

function entry(all: Record<string, Uint8Array>, name: string): Uint8Array<ArrayBuffer> {
  const data = all[name];
  if (!data) throw new Error(`"${name}" is missing from the zip`);
  return new Uint8Array(data);
}
