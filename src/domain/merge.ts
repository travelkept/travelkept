import { groupsAfterMerge, withGroups } from "./groups";
import type { TripContents } from "./import";
import { distanceMeters } from "./distance";
import type { Log, LogId, Photo, Place, PlaceId, TodoReason } from "./model";
import { timeline } from "./timeline";

// Merging logs by hand (spec/features/timeline.md, "Merging logs").

/** Why a choice of logs can or cannot be merged; the first reason that applies. */
export type MergeCheck =
  | { kind: "ok" }
  | { kind: "too-few" }
  /** The chosen logs that cannot be merged (no place, or no photo), in the timeline's order. */
  | { kind: "cannot"; logs: LogId[] }
  /** The logs in the way, in the timeline's order. */
  | { kind: "between"; logs: LogId[] }
  /** None of the chosen logs has a place for the merged log to be at. */
  | { kind: "no-place" };

/** A log can be merged when it has at least one photo and no place to find; a place is optional. */
export function canMerge(contents: TripContents, logId: LogId): boolean {
  const log = contents.logs.find((l) => l.id === logId);
  return log !== undefined && log.toFind === undefined && contents.photos.some((p) => p.logId === logId);
}

/** Whether merging is offered: two or more logs can be merged and at least one of them has a place. */
export function mergeOffered(contents: TripContents): boolean {
  const logs = contents.logs.filter((l) => canMerge(contents, l.id));
  return logs.length >= 2 && logs.some((l) => l.placeId !== undefined);
}

/** The ids in the timeline's order, without repeats; throws for one the trip does not have, and for one that cannot be merged unless `lenient`. */
function inTimelineOrder(contents: TripContents, ids: readonly LogId[], lenient = false): { order: LogId[]; chosen: Log[] } {
  const wanted = new Set(ids);
  for (const id of wanted) {
    if (!contents.logs.some((l) => l.id === id)) throw new Error(`No log ${id}`);
    if (!lenient && !canMerge(contents, id)) throw new Error(`Log ${id} cannot be merged`);
  }
  const order = timeline(contents.logs).flatMap((day) => day.entries.map((e) => e.log.id));
  const chosen = order.filter((id) => wanted.has(id)).map((id) => contents.logs.find((l) => l.id === id)).filter((l): l is Log => l !== undefined);
  return { order, chosen };
}

/** Whether the chosen logs can be merged, in whatever order they are given. */
export function mergeCheck(contents: TripContents, ids: readonly LogId[]): MergeCheck {
  const { order, chosen } = inTimelineOrder(contents, ids, true);
  if (chosen.length < 2) return { kind: "too-few" };
  const cannot = chosen.filter((l) => !canMerge(contents, l.id)).map((l) => l.id);
  if (cannot.length > 0) return { kind: "cannot", logs: cannot };
  const first = order.indexOf(chosen[0]?.id as LogId);
  const last = order.indexOf(chosen[chosen.length - 1]?.id as LogId);
  const chosenIds = new Set(chosen.map((l) => l.id));
  const between = order.slice(first, last + 1).filter((id) => !chosenIds.has(id));
  if (between.length > 0) return { kind: "between", logs: between };
  return chosen.some((l) => l.placeId !== undefined) ? { kind: "ok" } : { kind: "no-place" };
}

/**
 * The places the chosen logs are at, each once, with how many of the chosen logs' photos are
 * there, in the order the choice offers them: a named place first, then the most photos, then the
 * place whose first chosen log is earliest. The first is the default (spec/features/timeline.md,
 * "Merging logs", "Confirming").
 */
export function mergePlaces(contents: TripContents, ids: readonly LogId[]): { place: Place; photos: number }[] {
  const { chosen } = inTimelineOrder(contents, ids);
  const found: { place: Place; photos: number }[] = [];
  for (const l of chosen) {
    const place = contents.places.find((p) => p.id === l.placeId);
    if (!place) continue;
    const count = contents.photos.filter((p) => p.logId === l.id).length;
    const seen = found.find((f) => f.place.id === place.id);
    if (seen) seen.photos += count;
    else found.push({ place, photos: count });
  }
  // The sort is stable, so `found`'s order (earliest first chosen log) settles what is left.
  return found.sort((a, b) => Number(b.place.name !== undefined) - Number(a.place.name !== undefined) || b.photos - a.photos);
}

/** Metres between the farthest two of the places the chosen logs are at; 0 for one place. */
export function mergeSpread(contents: TripContents, ids: readonly LogId[]): number {
  const places = mergePlaces(contents, ids).map((x) => x.place);
  let farthest = 0;
  for (const a of places) for (const b of places) farthest = Math.max(farthest, distanceMeters(a.lat, a.lng, b.lat, b.lng));
  return farthest;
}

/**
 * The trip with the chosen logs made one: the earliest chosen log, kept, holding every photo, at
 * the place `keep` (the first of `mergePlaces` when not given), as in spec/features/timeline.md,
 * "The merged log". Throws unless the choice can be merged and `keep` is one of its places.
 */
export function mergeLogs(contents: TripContents, ids: readonly LogId[], keep?: PlaceId): { contents: TripContents; log: Log } {
  if (mergeCheck(contents, ids).kind !== "ok") throw new Error("These logs cannot be merged");
  const { chosen } = inTimelineOrder(contents, ids);
  const [earliest, ...others] = chosen;
  if (!earliest) throw new Error("No logs to merge");
  const offered = mergePlaces(contents, ids);
  const placeId = keep ?? offered[0]?.place.id;
  if (placeId === undefined || !offered.some((x) => x.place.id === placeId)) throw new Error("That place is not one of the chosen logs' places");
  const userSet = chosen.find((l) => l.timeSetByUser === true);

  const title = chosen.find((l) => l.title !== undefined)?.title;
  const description = chosen.map((l) => l.description ?? "").filter((d) => d !== "").join("\n\n");
  // A time the user set is not doubted, and the earliest log's doubt is the merged time's; a later
  // log's doubt was about its own time, which is gone.
  const todo: TodoReason[] = [];
  for (const reason of chosen.flatMap((l) => l.todo ?? [])) {
    // The merged log has a place, so a "no place" reason leaves the to-do list with it.
    if (reason === "time-from-file" || reason === "no-place") continue;
    if (!todo.includes(reason)) todo.push(reason);
  }
  if (userSet === undefined && earliest.todo?.includes("time-from-file")) todo.unshift("time-from-file");

  const log: Log = {
    id: earliest.id,
    tripId: earliest.tripId,
    createdAt: earliest.createdAt,
    placeId,
    time: (userSet ?? earliest).time,
    ...(title !== undefined ? { title } : {}),
    ...(description !== "" ? { description } : {}),
    ...(todo.length > 0 ? { todo } : {}),
    ...(userSet ? { timeSetByUser: true as const } : {}),
    ...(offered.length > 1 || chosen.some((l) => l.placeSetByUser === true || l.placeId === undefined) ? { placeSetByUser: true as const } : {}),
    photosSetByUser: true,
  };
  const gone = new Set(others.map((l) => l.id));
  const moved = new Set(chosen.filter((l) => l.placeId !== placeId).map((l) => l.id));
  const logs = contents.logs.filter((l) => !gone.has(l.id)).map((l) => (l.id === log.id ? log : l));
  const photos = contents.photos.map((p) => {
    if (!gone.has(p.logId) && p.logId !== log.id) return p;
    // A photo whose log was at another place is no longer estimated for it; the others keep their mark.
    const next: Photo = { ...p, logId: log.id };
    if (moved.has(p.logId)) Reflect.deleteProperty(next, "estimated");
    return next;
  });
  // A chosen place no log is at any more goes whole, its name and candidates with it; merging is
  // the one edit that removes an emptied place (spec/features/map.md, "Editing a place").
  const used = new Set(logs.map((l) => l.placeId));
  const removed = new Set(offered.map((x) => x.place.id).filter((id) => id !== placeId && !used.has(id)));
  const after: TripContents = { ...contents, logs, photos, places: contents.places.filter((p) => !removed.has(p.id)) };
  return { contents: withGroups(after, groupsAfterMerge(contents, after, chosen.map((l) => l.id), log)), log };
}
