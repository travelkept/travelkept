/**
 * A trip's folder as one zip, to take a trip out of the app and bring it back (spec/trip-format.md, "Where the
 * folders live"; spec/features/trips.md, "Exporting a trip").
 */
import { unzipSync, zipSync } from "fflate";
import { shareContents, sharedPhotos, type Photo, type ShareChoices, type TripContents, type TripId } from "../domain";
import { findPhotoFile, findPhotoFiles } from "./photo-names";
import { SHARED_BY_LIMIT, UNKNOWN_REMOVAL, readTripFile, readTripIn, writeTripFile, type TripFile } from "./trip-file";
import type { Folder } from "./folder";

/** Why an archive cannot be imported, decided before anything is written. */
export interface Refusal {
  ok: false;
  /** Each has its own words (spec/features/trips.md, "Import a trip"). */
  reason: "not-trip-file" | "damaged" | "newer-version";
  detail: string;
  /** For a damaged file, what is wrong as a sentence for the user. `detail` may be a raw message. */
  cause?: string;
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
  return zipOf(entries);
}

// Stored, not compressed, as above.
const zipOf = (entries: Record<string, Uint8Array>) => new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });

/** What the export sheet chose (spec/features/trips.md, "Exporting a trip"). */
export interface ShareExport {
  choices: ShareChoices;
  sharedBy?: string;
  /** Writes a record's metadata into a copy; used for the photos shown as area only. */
  rewrite: (copy: Blob, photo: Photo) => Promise<Blob>;
  /** Told before the first photo and after each one. */
  onProgress?: (done: number, total: number) => void;
  /** Closing the sheet stops the build. */
  signal?: AbortSignal;
}

async function readShareable(folder: Folder, id: TripId): Promise<{ file: TripFile; size: number }> {
  const json = await folder.read(`${id}/trip.json`);
  if (!json) throw new Error(`no trip "${id}" to export`);
  const read = readTripIn(id, await json.text());
  // What cannot be read cannot be filtered, so it is never shared.
  if (!read.ok) throw new Error(`the trip "${id}" cannot be read (${read.detail})`);
  return { file: read.file, size: json.size };
}

/**
 * The share export (spec/trip-format.md, "Where the folders live"): the trip as the sheet chose it,
 * with only the files of the photos it holds. A copy that cannot be rewritten fails the export, so
 * no exact position of an area-only place is ever in the file.
 */
export async function exportShared(folder: Folder, id: TripId, { choices, sharedBy, rewrite, onProgress, signal }: ShareExport): Promise<Blob> {
  const { file } = await readShareable(folder, id);
  const { contents, partial, approximatePhotos } = shareContents(file.contents, choices);
  const rough = new Set(approximatePhotos);
  const name = sharedName(sharedBy);
  const json = writeTripFile({
    contents,
    unknown: sharedUnknown(file.unknown, contents, choices, rough, partial),
    shared: { ...(name !== "" && { sharedBy: name }), partial },
  });
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: new TextEncoder().encode(json) };
  const listed = await folder.list(`${id}/photos`);
  const total = contents.photos.length;
  onProgress?.(0, total);
  for (const [i, photo] of contents.photos.entries()) {
    signal?.throwIfAborted();
    for (const fileName of findPhotoFiles(listed, photo)) {
      const copy = await folder.read(`${id}/photos/${fileName}`);
      if (copy) entries[`${id}/photos/${fileName}`] = await bytesOf(rough.has(photo.id) ? await rewrite(copy, photo) : copy);
    }
    onProgress?.(i + 1, total);
  }
  signal?.throwIfAborted();
  return zipOf(entries);
}

/** The name as the file can hold it, never cut inside a character (spec/trip-format.md, "trip.json"). */
function sharedName(typed = ""): string {
  let name = "";
  for (const character of typed.trim()) {
    if (name.length + character.length > SHARED_BY_LIMIT) break;
    name += character;
  }
  return name;
}

/**
 * The unknown fields a share export keeps: none of what it leaves out, none of an area-only place or
 * of its photos, which could hold the exact point, and none of where the trip was imported from.
 */
function sharedUnknown(unknown: TripFile["unknown"], kept: TripContents, choices: ShareChoices, rough: ReadonlySet<string>, partial: boolean): TripFile["unknown"] {
  const held = new Set([
    ...kept.places.map((p) => `place:${p.id}`),
    ...kept.logs.map((l) => `log:${l.id}`),
    ...kept.photos.map((p) => `photo:${p.id}`),
    ...(kept.groups ?? []).map((g) => `group:${g.id}`),
  ]);
  const exact = new Set([...[...choices.areaOnly].map((id) => `place:${id}`), ...[...rough].map((id) => `photo:${id}`)]);
  return new Map(
    [...unknown].filter(([key]) => {
      if (key === "trip.importedFrom") return false;
      // A partial file records no deletions.
      if (key.startsWith("removed:") || key.startsWith(UNKNOWN_REMOVAL)) return !partial;
      const item = /^(place|log|photo|group):[^.]+/.exec(key)?.[0];
      if (item === undefined) return true;
      // ".values" holds a known field's value from a newer app, which the record cannot say without.
      return held.has(item) && (!exact.has(item) || key === `${item}.values`);
    }),
  );
}

/** What the file will hold, for the sheet's "152 photos · about 45 MB". */
export async function exportEstimate(folder: Folder, id: TripId, choices: ShareChoices): Promise<{ photos: number; bytes: number }> {
  const { file, size } = await readShareable(folder, id);
  const photos = sharedPhotos(file.contents, choices);
  const listed = await folder.list(`${id}/photos`);
  let bytes = size;
  for (const photo of photos) {
    for (const name of findPhotoFiles(listed, photo)) bytes += (await folder.read(`${id}/photos/${name}`))?.size ?? 0;
  }
  return { photos: photos.length, bytes };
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
  /** Set for a share export: who shared it, and whether it leaves something out. */
  shared?: TripFile["shared"];
}

export async function readArchive(zip: Blob): Promise<{ ok: true; archive: CheckedArchive } | Refusal> {
  const data = await bytesOf(zip);
  // A zip starts with its first entry, or with its end record when it is empty.
  const isZip = data[0] === 0x50 && data[1] === 0x4b && ((data[2] === 3 && data[3] === 4) || (data[2] === 5 && data[3] === 6));
  if (!isZip) return { ok: false, reason: "not-trip-file", detail: "not a zip file" };
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(data);
  } catch (e) {
    return { ok: false, reason: "damaged", detail: `the zip cannot be opened (${e instanceof Error ? e.message : String(e)})`, cause: "The zip can't be opened." };
  }
  // Some Windows tools write \ between folders. Read as / before any check, so "..\x" still leaves.
  const all = Object.fromEntries(Object.entries(raw).map(([name, data]) => [name.replaceAll("\\", "/"), data]));

  const names = Object.keys(all);
  // Checked before anything is ignored, since ".." would otherwise pass as a dot-name.
  const leaving = names.find((n) => n.startsWith("/") || n.split("/").includes(".."));
  if (leaving !== undefined) return { ok: false, reason: "damaged", detail: `"${leaving}" leaves the trip's folder`, cause: `The file "${leaving}" leaves the trip's folder.` };

  // Folder entries, and what zip tools add (__MACOSX/, .DS_Store and other dot-names), are not the trip's.
  const files = names.filter((n) => !n.endsWith("/") && !n.startsWith("__MACOSX/") && !n.split("/").some((part) => part.startsWith(".")));
  const layout = checkLayout(files);
  if (typeof layout !== "string") return layout;
  const top = layout;

  const json = entry(all, `${top}/trip.json`);
  const text = new TextDecoder().decode(json);
  const read = readTripIn(top, text);
  if (!read.ok) {
    if (read.reason !== "invalid") return { ok: false, reason: read.reason, detail: read.detail };
    // A file that reads on its own was refused for the folder it is in.
    const cause = readTripFile(text).ok ? "The folder's name doesn't match the trip inside it." : "The trip's record, trip.json, can't be read.";
    return { ok: false, reason: "damaged", detail: read.detail, cause };
  }
  const { contents, shared } = read.file;

  // Only the copies of the trip's own photos, found by hash, as photo-names.ts finds them on the device.
  const photoDir = `${top}/photos/`;
  const jpegs = files.filter((n) => n.startsWith(photoDir) && !n.slice(photoDir.length).includes("/") && n.endsWith(".jpg")).map((n) => n.slice(photoDir.length));
  const photos = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const p of contents.photos) {
    const name = findPhotoFile(jpegs, p);
    if (name !== undefined) photos.set(name, entry(all, `${photoDir}${name}`));
  }
  return { ok: true, archive: { contents, json, photos, ...(shared && { shared }) } };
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
  const refuse = (detail: string, cause: string): Refusal => ({ ok: false, reason: "damaged", detail, cause });
  if (files.includes("trip.json")) return refuse("trip.json is at the top of the zip, not inside the trip's folder", "The zip has trip.json at the top, not inside the trip's folder.");
  const loose = files.find((n) => !n.includes("/"));
  if (loose !== undefined) return refuse(`"${loose}" is outside the trip's folder`, `The file "${loose}" is outside the trip's folder.`);
  const tops = [...new Set(files.map((n) => n.split("/")[0] ?? ""))];
  const [top] = tops;
  if (top === undefined) return refuse("the zip holds no trip folder", "The zip holds no trip folder.");
  if (tops.length > 1) {
    const many = `zip holds ${String(tops.length)} folders (${tops.map((t) => `"${t}"`).join(", ")}), and an exported trip holds one trip's folder`;
    return refuse(`the ${many}`, `The ${many}.`);
  }
  if (!files.includes(`${top}/trip.json`)) return refuse(`the folder "${top}" holds no trip.json`, `The folder "${top}" holds no trip.json.`);
  return top;
}

function entry(all: Record<string, Uint8Array>, name: string): Uint8Array<ArrayBuffer> {
  const data = all[name];
  if (!data) throw new Error(`"${name}" is missing from the zip`);
  return new Uint8Array(data);
}
