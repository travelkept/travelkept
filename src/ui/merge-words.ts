import { localDate, type MergeCheck, type MergeTime, type Place } from "../domain";
import { formatDate, formatTime } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

// NOTE: the language comes last and defaults to English until every screen has its Chinese
// (spec/platform.md, "The interface language").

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
export function mergeReason(check: MergeCheck, way: readonly LogWords[], chosenDays: readonly number[], language: Language = "en"): string | undefined {
  const { choosing } = wordsFor(language);
  const [first, ...rest] = way;
  const named = (log: LogWords) => (new Set(chosenDays).size > 1 ? choosing.logOnDayAt(log.title, log.day, log.time) : choosing.logAt(log.title, log.time));
  switch (check.kind) {
    case "ok":
      return undefined;
    case "too-few":
      return choosing.tooFew;
    case "cannot": {
      if (!first) return undefined;
      const lacks = (first.lacks === "photos" ? choosing.noPhotos : choosing.noPoint)(named(first));
      return rest.length === 0 ? lacks : choosing.andCannot(lacks, rest.length);
    }
    case "no-place":
      return choosing.noPlace;
    case "between": {
      if (!first) return undefined;
      return rest.length === 0 ? choosing.isBetween(named(first)) : choosing.andBetween(named(first), rest.length);
    }
  }
}

/**
 * The line that says how far apart the farthest two places of a merge are (spec/features/timeline.md,
 * "Merging logs", "Confirming"): kilometres rounded up to a tenth, so it never says less than it is.
 */
export function apartWords(meters: number, language: Language = "en"): string {
  return wordsFor(language).mergeConfirm.apart((Math.ceil(meters / 100) / 10).toFixed(1));
}

/**
 * The line saying which names a merge loses (spec/features/timeline.md, "Merging logs",
 * "Confirming"): with the place kept unnamed, the name of each chosen place the merge removes, in
 * the order given; none when the place kept has a name or no named place goes. `after` is the
 * trip's places once merged.
 */
export function namesGoWords(chosen: readonly Place[], kept: Place, after: readonly Place[], language: Language = "en"): string | undefined {
  if (kept.name !== undefined) return undefined;
  const names = chosen.filter((p) => p.name !== undefined && !after.some((a) => a.id === p.id)).map((p) => p.name ?? "");
  const last = names.at(-1);
  if (last === undefined) return undefined;
  const { mergeConfirm } = wordsFor(language);
  if (names.length === 1) return mergeConfirm.nameGoes(last);
  return mergeConfirm.namesGo(names.slice(0, -1).join(mergeConfirm.listSeparator), last);
}

/**
 * A time the merged log can keep, as its choice reads (spec/features/timeline.md, "Merging logs",
 * "Confirming"): the day when the times offered are on several, the time, then where it comes from.
 * `title` is that of the log whose time it is, said when the user did not set it and it is not the
 * first photo's.
 */
export function timeChoiceWords(choice: Pick<MergeTime, "time" | "setByUser" | "firstPhoto">, acrossDays: boolean, title: string, language: Language = "en"): string {
  const words = wordsFor(language);
  const source = choice.setByUser ? words.card.setByYou : choice.firstPhoto ? words.mergeConfirm.firstPhoto : title;
  const day = acrossDays ? `${formatDate(language, localDate(choice.time))} · ` : "";
  return `${day}${formatTime(language, { time: choice.time })} · ${source}`;
}

/** The bar's line after a drawn loop: how many logs are ticked, and how many of them lie between those it caught. */
export function loopWords(ticked: number, between: number, language: Language = "en"): string {
  const { choosing } = wordsFor(language);
  if (ticked === 1) return choosing.oneLoop;
  return between > 0 ? choosing.loopBetween(ticked, between) : choosing.loop(ticked);
}

/** Why a tap after a loop did nothing. */
export function refusalWords(refused: "inner" | "far", language: Language = "en"): string {
  const { choosing } = wordsFor(language);
  return refused === "inner" ? choosing.onlyEnds : choosing.onlyNext;
}
