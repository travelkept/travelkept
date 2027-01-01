import { localDate, type MergeCheck, type MergeTime, type Place } from "../domain";
import { formatDate, formatTime } from "./format";

/** A log as the line that says why a merge waits names it. */
export interface LogWords {
  title: string;
  /** "15:10", the log's own time. */
  time: string;
  /** The number of its day in the timeline. */
  day: number;
  /** What a log that cannot be merged lacks; only the logs a "cannot" check names have it. */
  lacks?: "photos" | "point";
}

/**
 * The line that says why "Merge N logs" waits (spec/features/timeline.md, "Merging logs", "What can
 * be merged"); none when it can be merged. `way` describes the logs in the way, in order, and
 * `chosenDays` the day of each chosen log: the day is named when they are not all on one.
 */
export function mergeReason(check: MergeCheck, way: readonly LogWords[], chosenDays: readonly number[]): string | undefined {
  switch (check.kind) {
    case "ok":
      return undefined;
    case "too-few":
      return "Choose two or more logs one after another";
    case "cannot": {
      const [first, ...rest] = way;
      if (!first) return undefined;
      const acrossDays = new Set(chosenDays).size > 1;
      const named = `${first.title}${acrossDays ? ` on Day ${String(first.day)}` : ""} at ${first.time} has ${first.lacks === "photos" ? "no photos" : "no point on the map"}`;
      return rest.length === 0 ? named : `${named} and ${String(rest.length)} more can't be merged`;
    }
    case "no-place":
      return "Choose at least one log with a place";
    case "between": {
      const [first, ...rest] = way;
      if (!first) return undefined;
      const acrossDays = new Set(chosenDays).size > 1;
      const named = `${first.title}${acrossDays ? ` on Day ${String(first.day)}` : ""} at ${first.time}`;
      if (rest.length === 0) return `${named} is between them`;
      return `${named} and ${String(rest.length)} more are between them`;
    }
  }
}

/**
 * The line that says how far apart the farthest two places of a merge are (spec/features/timeline.md,
 * "Merging logs", "Confirming"): kilometres rounded up to a tenth, so it never says less than it is.
 */
export function apartWords(meters: number): string {
  return `These places are ${(Math.ceil(meters / 100) / 10).toFixed(1)} km apart`;
}

/**
 * The line saying which names a merge loses (spec/features/timeline.md, "Merging logs",
 * "Confirming"): with the place kept unnamed, the name of each chosen place the merge removes, in
 * the order given; none when the place kept has a name or no named place goes. `after` is the
 * trip's places once merged.
 */
export function namesGoWords(chosen: readonly Place[], kept: Place, after: readonly Place[]): string | undefined {
  if (kept.name !== undefined) return undefined;
  const names = chosen.filter((p) => p.name !== undefined && !after.some((a) => a.id === p.id)).map((p) => p.name ?? "");
  const last = names.at(-1);
  if (last === undefined) return undefined;
  if (names.length === 1) return `The name ${last} goes with its place`;
  return `The names ${names.slice(0, -1).join(", ")} and ${last} go with their places`;
}

/**
 * A time the merged log can keep, as its choice reads (spec/features/timeline.md, "Merging logs",
 * "Confirming"): the day when the times offered are on several, the time, then where it comes from.
 * `title` is that of the log whose time it is, said when the user did not set it and it is not the
 * first photo's.
 */
export function timeChoiceWords(choice: Pick<MergeTime, "time" | "setByUser" | "firstPhoto">, acrossDays: boolean, title: string): string {
  const source = choice.setByUser ? "set by you" : choice.firstPhoto ? "first photo" : title;
  const day = acrossDays ? `${formatDate("en", localDate(choice.time))} · ` : "";
  return `${day}${formatTime("en", { time: choice.time })} · ${source}`;
}

/** The bar's line after a drawn loop: how many logs are ticked, and how many of them lie between those it caught. */
export function loopWords(ticked: number, between: number): string {
  if (ticked === 1) return "1 log · Choose two or more";
  return `${String(ticked)} logs${between > 0 ? ` · +${String(between)} in between` : ""}`;
}

/** Why a tap after a loop did nothing. */
export const refusalWords = {
  inner: "Only the first or last log can be unticked",
  far: "Only the log just before or after can be added",
} as const;
