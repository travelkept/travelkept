import { groupsAfterMerge, withGroups } from "./groups";
import type { TripContents } from "./import";
import { distanceMeters } from "./distance";
import type { Log, LogId, Photo, Place, PlaceId, TodoReason } from "./model";
import type { LocalTime } from "./time";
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

/** A time the merged log can keep. */
export interface MergeTime {
  time: LocalTime;
  /** A chosen log's user set this time. */
  setByUser: boolean;
  /** It is the earliest photo's time of all the chosen logs. */
  firstPhoto: boolean;
  /** The chosen logs whose time this is, the one it is offered as first; empty when only the first photo has it. */
  logs: LogId[];
}

/** The earliest photo of all the logs; of equal ones, the first log's in the order given. */
function earliestPhoto(contents: TripContents, logs: readonly Log[]): Photo | undefined {
  let found: Photo | undefined;
  for (const l of logs) {
    for (const p of contents.photos) {
      if (p.logId === l.id && (!found || p.time.instant < found.time.instant)) found = p;
    }
  }
  return found;
}

const setByItsUser = (log: Log) => log.timeSetByUser === true;

/**
 * The times the merged log can keep, in time order, each instant once: every chosen log's time and
 * the earliest photo's (spec/features/timeline.md, "Merging logs", "Confirming"). Throws as
 * `mergePlaces` does.
 */
export function mergeTimes(contents: TripContents, ids: readonly LogId[]): MergeTime[] {
  const { chosen } = inTimelineOrder(contents, ids);
  const photo = earliestPhoto(contents, chosen);
  if (!photo) return [];
  const userFirst = [...chosen].sort((a, b) => Number(setByItsUser(b)) - Number(setByItsUser(a)));
  // Equal instants are offered as the first of these, which settles the zone and title shown: a time
  // the user set, then the earliest photo's, then a log's.
  const candidates = [...userFirst.filter(setByItsUser).map((l) => l.time), photo.time, ...userFirst.map((l) => l.time)];
  return candidates
    .filter((time, i) => candidates.findIndex((other) => other.instant === time.instant) === i)
    .sort((a, b) => a.instant - b.instant)
    .map((time) => {
      const at = userFirst.filter((l) => l.time.instant === time.instant);
      return { time, setByUser: at.some(setByItsUser), firstPhoto: time.instant === photo.time.instant, logs: at.map((l) => l.id) };
    });
}

/** The instant the merged log keeps without a choice: the earliest time the user set, else the first photo's. */
export function mergeDefaultTime(contents: TripContents, ids: readonly LogId[]): number {
  const { chosen } = inTimelineOrder(contents, ids);
  const time = chosen.find(setByItsUser)?.time ?? earliestPhoto(contents, chosen)?.time;
  if (!time) throw new Error("No logs to merge");
  return time.instant;
}

/**
 * The trip with the chosen logs made one: the earliest chosen log, kept, holding every photo, at
 * the place `keep` (the first of `mergePlaces` when not given) and the time `time` (an instant of
 * `mergeTimes`; `mergeDefaultTime` when not given), as in spec/features/timeline.md, "The merged
 * log". Throws unless the choice can be merged and `keep` and `time` are among what it offers.
 */
export function mergeLogs(contents: TripContents, ids: readonly LogId[], keep?: PlaceId, time?: number): { contents: TripContents; log: Log } {
  if (mergeCheck(contents, ids).kind !== "ok") throw new Error("These logs cannot be merged");
  return mergeChosen(contents, ids, keep, time);
}

/**
 * `mergeLogs` without asking whether the logs are next to each other in the timeline, for a join
 * with its own rule for what may lie between them ("Same place", places-apart.ts). Each log must
 * be one `canMerge` accepts.
 */
export function mergeChosen(contents: TripContents, ids: readonly LogId[], keep?: PlaceId, time?: number): { contents: TripContents; log: Log } {
  const { chosen } = inTimelineOrder(contents, ids);
  const [earliest, ...others] = chosen;
  if (!earliest) throw new Error("No logs to merge");
  const offered = mergePlaces(contents, ids);
  const placeId = keep ?? offered[0]?.place.id;
  if (placeId === undefined || !offered.some((x) => x.place.id === placeId)) throw new Error("That place is not one of the chosen logs' places");
  const instant = time ?? mergeDefaultTime(contents, ids);
  const kept = mergeTimes(contents, ids).find((t) => t.time.instant === instant);
  if (!kept) throw new Error("That time is not one of the chosen logs' times");
  // Only the first photo's time can keep following the photos; any other the user picked over it.
  const setByUser = kept.setByUser || !kept.firstPhoto;

  const title = chosen.find((l) => l.title !== undefined)?.title;
  const description = chosen.map((l) => l.description ?? "").filter((d) => d !== "").join("\n\n");
  // A time the user set is not doubted. A time following the first photo is doubted as the log
  // holding that photo was; a log whose time was the user's says nothing about the photo's, so the
  // photo's own source does. The other logs' doubts were about times that are gone.
  const photo = earliestPhoto(contents, chosen);
  const holder = chosen.find((l) => l.id === photo?.logId);
  const doubted = !setByUser && (holder?.timeSetByUser === true ? photo?.timeSource === "file" : holder?.todo?.includes("time-from-file") === true);
  const todo: TodoReason[] = [];
  for (const reason of chosen.flatMap((l) => l.todo ?? [])) {
    // The merged log has a place, so a "no place" reason leaves the to-do list with it.
    if (reason === "time-from-file" || reason === "no-place") continue;
    if (!todo.includes(reason)) todo.push(reason);
  }
  if (doubted) todo.unshift("time-from-file");

  // Only the kept log's chosen cover lasts (spec/features/timeline.md, "The merged log").
  const cover = contents.photos.some((p) => p.id === earliest.cover && chosen.some((l) => l.id === p.logId)) ? earliest.cover : undefined;

  const log: Log = {
    id: earliest.id,
    tripId: earliest.tripId,
    createdAt: earliest.createdAt,
    placeId,
    time: kept.time,
    ...(title !== undefined ? { title } : {}),
    ...(description !== "" ? { description } : {}),
    ...(cover !== undefined ? { cover } : {}),
    ...(todo.length > 0 ? { todo } : {}),
    ...(setByUser ? { timeSetByUser: true as const } : {}),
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
