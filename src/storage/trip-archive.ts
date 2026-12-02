/**
 * A trip's folder as one zip, to take a trip out of the app and bring it back (spec/trip-format.md, "Where the
 * folders live"; spec/features/trips.md, "Exporting a trip").
 */
import { unzipSync, zipSync } from "fflate";
import type { TripId } from "../domain";
import { findPhotoFile } from "./photo-names";
import { readTripIn } from "./trip-file";
import type { Folder } from "./folder";

export type ArchiveResult =
  | { ok: true; id: TripId }
  | { ok: false; reason: "invalid" | "newer-version" | "layout" | "exists"; detail: string };

type Refusal = Extract<ArchiveResult, { ok: false }>;

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

// NOTE: the whole zip is built and read in memory. Fine for the trips seen so far; how large a
// trip a phone can handle this way is in spec/open-questions.md, "Large exports".
export async function exportArchive(folder: Folder, id: TripId): Promise<Blob> {
  const json = await folder.read(`${id}/trip.json`);
  if (!json) throw new Error(`no trip "${id}" to export`);
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: await bytesOf(json) };
  for (const name of await folder.list(`${id}/photos`)) {
    const photo = await folder.read(`${id}/photos/${name}`);
    if (photo) entries[`${id}/photos/${name}`] = await bytesOf(photo);
  }
  // Stored, not compressed: JPEG does not shrink, and stored entries open fastest anywhere.
  return new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
}

export async function importArchive(folder: Folder, zip: Blob): Promise<ArchiveResult> {
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(await bytesOf(zip));
  } catch (e) {
    return { ok: false, reason: "invalid", detail: `not a zip file (${e instanceof Error ? e.message : String(e)})` };
  }
  // Some Windows tools write \ between folders. Read as / before any check, so "..\x" still leaves.
  const all = Object.fromEntries(Object.entries(raw).map(([name, data]) => [name.replaceAll("\\", "/"), data]));

  const names = Object.keys(all);
  // Checked before anything is ignored, since ".." would otherwise pass as a dot-name.
  const leaving = names.find((n) => n.startsWith("/") || n.split("/").includes(".."));
  if (leaving !== undefined) return { ok: false, reason: "layout", detail: `"${leaving}" leaves the trip's folder` };

  // Folder entries, and what zip tools add (__MACOSX/, .DS_Store and other dot-names), are not the trip's.
  const files = names.filter((n) => !n.endsWith("/") && !n.startsWith("__MACOSX/") && !n.split("/").some((part) => part.startsWith(".")));
  const layout = checkLayout(files);
  if (typeof layout !== "string") return layout;
  const top = layout;

  const read = readTripIn(top, new TextDecoder().decode(entry(all, `${top}/trip.json`)));
  if (!read.ok) return read;
  const { contents } = read.file;
  const id = contents.trip.id;

  // An empty trip.json is a first save that stopped partway, not a trip (spec/trip-format.md).
  const existing = await folder.read(`${id}/trip.json`);
  if (existing && existing.size > 0) {
    return { ok: false, reason: "exists", detail: `this device already holds the trip "${contents.trip.name}" (${id})` };
  }

  // Only the copies of the trip's own photos, found by hash, as photo-names.ts finds them on the device.
  const photoDir = `${top}/photos/`;
  const jpegs = files.filter((n) => n.startsWith(photoDir) && !n.slice(photoDir.length).includes("/") && n.endsWith(".jpg")).map((n) => n.slice(photoDir.length));
  const photos = contents.photos.flatMap((p) => {
    const name = findPhotoFile(jpegs, p);
    return name === undefined ? [] : [name];
  });

  // A folder without trip.json, or with an empty one, is an earlier opening or save that stopped
  // partway, so it is replaced.
  await folder.remove(id);
  try {
    // trip.json last: until it is written the folder does not read as a trip.
    for (const name of photos) await folder.write(`${id}/photos/${name}`, new Blob([entry(all, `${photoDir}${name}`)]));
    await folder.write(`${id}/trip.json`, new Blob([entry(all, `${top}/trip.json`)], { type: "application/json" }));
  } catch (e) {
    await folder.remove(id);
    throw e;
  }
  return { ok: true, id };
}

/** The one top-level folder holding trip.json, or why the zip is not laid out as a trip's folder. */
function checkLayout(files: string[]): string | Refusal {
  const refuse = (detail: string): Refusal => ({ ok: false, reason: "layout", detail });
  if (files.includes("trip.json")) return refuse("trip.json is at the top of the zip, not inside the trip's folder");
  const loose = files.find((n) => !n.includes("/"));
  if (loose !== undefined) return refuse(`"${loose}" is outside the trip's folder`);
  const tops = [...new Set(files.map((n) => n.split("/")[0] ?? ""))];
  const [top] = tops;
  if (top === undefined) return refuse("the zip holds no trip folder");
  if (tops.length > 1) return refuse(`the zip holds ${String(tops.length)} folders (${tops.map((t) => `"${t}"`).join(", ")}), and an exported trip holds one trip's folder`);
  if (!files.includes(`${top}/trip.json`)) return refuse(`the folder "${top}" holds no trip.json`);
  return top;
}

function entry(all: Record<string, Uint8Array>, name: string): Uint8Array<ArrayBuffer> {
  const data = all[name];
  if (!data) throw new Error(`"${name}" is missing from the zip`);
  return new Uint8Array(data);
}
