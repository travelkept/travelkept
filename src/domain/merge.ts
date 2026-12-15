import type { TripContents } from "./import";
import type { Log, LogId, TodoReason } from "./model";
import { timeline } from "./timeline";

// Merging logs by hand (spec/features/timeline.md, "Merging logs").

/** Why a choice of logs can or cannot be merged; the first reason that applies. */
export type MergeCheck =
  | { kind: "ok" }
  | { kind: "too-few" }
  | { kind: "different-places" }
  /** The logs in the way, in the timeline's order. */
  | { kind: "between"; logs: LogId[] };

/** A log can be merged when it has a place and at least one photo. */
export function canMerge(contents: TripContents, logId: LogId): boolean {
  const log = contents.logs.find((l) => l.id === logId);
  return log?.placeId !== undefined && contents.photos.some((p) => p.logId === logId);
}

/** The ids in the timeline's order, without repeats; throws for one that cannot be merged. */
function inTimelineOrder(contents: TripContents, ids: readonly LogId[]): { order: LogId[]; chosen: Log[] } {
  const wanted = new Set(ids);
  for (const id of wanted) if (!canMerge(contents, id)) throw new Error(`Log ${id} cannot be merged`);
  const order = timeline(contents.logs).flatMap((day) => day.entries.map((e) => e.log.id));
  const chosen = order.filter((id) => wanted.has(id)).map((id) => contents.logs.find((l) => l.id === id)).filter((l): l is Log => l !== undefined);
  return { order, chosen };
}

/** Whether the chosen logs can be merged, in whatever order they are given. */
export function mergeCheck(contents: TripContents, ids: readonly LogId[]): MergeCheck {
  const { order, chosen } = inTimelineOrder(contents, ids);
  if (chosen.length < 2) return { kind: "too-few" };
  if (new Set(chosen.map((l) => l.placeId)).size > 1) return { kind: "different-places" };
  const first = order.indexOf(chosen[0]?.id as LogId);
  const last = order.indexOf(chosen[chosen.length - 1]?.id as LogId);
  const chosenIds = new Set(chosen.map((l) => l.id));
  const between = order.slice(first, last + 1).filter((id) => !chosenIds.has(id));
  return between.length === 0 ? { kind: "ok" } : { kind: "between", logs: between };
}

/**
 * The trip with the chosen logs made one: the earliest chosen log, kept, holding every photo
 * (spec/features/timeline.md, "The merged log"). Throws unless the choice can be merged.
 */
export function mergeLogs(contents: TripContents, ids: readonly LogId[]): { contents: TripContents; log: Log } {
  if (mergeCheck(contents, ids).kind !== "ok") throw new Error("These logs cannot be merged");
  const { chosen } = inTimelineOrder(contents, ids);
  const [earliest, ...others] = chosen;
  if (!earliest) throw new Error("No logs to merge");
  const userSet = chosen.find((l) => l.timeSetByUser === true);

  const title = chosen.find((l) => l.title !== undefined)?.title;
  const description = chosen.map((l) => l.description ?? "").filter((d) => d !== "").join("\n\n");
  // A time the user set is not doubted, and the earliest log's doubt is the merged time's; a later
  // log's doubt was about its own time, which is gone.
  const todo: TodoReason[] = [];
  for (const reason of chosen.flatMap((l) => l.todo ?? [])) {
    if (reason === "time-from-file") continue;
    if (!todo.includes(reason)) todo.push(reason);
  }
  if (userSet === undefined && earliest.todo?.includes("time-from-file")) todo.unshift("time-from-file");

  const log: Log = {
    id: earliest.id,
    tripId: earliest.tripId,
    createdAt: earliest.createdAt,
    ...(earliest.placeId !== undefined ? { placeId: earliest.placeId } : {}),
    time: (userSet ?? earliest).time,
    ...(title !== undefined ? { title } : {}),
    ...(description !== "" ? { description } : {}),
    ...(todo.length > 0 ? { todo } : {}),
    ...(userSet ? { timeSetByUser: true as const } : {}),
    ...(chosen.some((l) => l.placeSetByUser === true) ? { placeSetByUser: true as const } : {}),
    photosSetByUser: true,
  };
  const gone = new Set(others.map((l) => l.id));
  return {
    contents: {
      ...contents,
      logs: contents.logs.filter((l) => !gone.has(l.id)).map((l) => (l.id === log.id ? log : l)),
      photos: contents.photos.map((p) => (gone.has(p.logId) ? { ...p, logId: log.id } : p)),
    },
    log,
  };
}
