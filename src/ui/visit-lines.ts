import { localDate, type LocalTime } from "../domain";
import { formatDate, formatTime } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

/** How many start times the line lists before it says how many more there are. */
const TIMES_SHOWN = 5;

/**
 * What a "Name places" row says of the visits it covers (spec/features/photo-import.md, "Name
 * places"): a line counting them with their photos, and one with their start times in time order,
 * "16:43, 18:10 · Fri 10:02", the first day's times bare and each later day's led by its short
 * weekday. A row with one visit says neither, so there are no lines.
 */
export function visitLines(language: Language, visits: readonly { time: LocalTime }[], photoCount: number): string[] {
  if (visits.length < 2) return [];
  const words = wordsFor(language).todo;
  const times = visits.map((v) => v.time).sort((a, b) => a.instant - b.instant);
  const shown = times.slice(0, TIMES_SHOWN);
  const days: { date: string; times: string[] }[] = [];
  for (const time of shown) {
    const date = localDate(time);
    const last = days.at(-1);
    if (last?.date === date) last.times.push(formatTime(language, { time }));
    else days.push({ date, times: [formatTime(language, { time })] });
  }
  const groups = days.map((day, i) => `${i === 0 ? "" : `${weekday(language, day.date)} `}${day.times.join(words.timesSeparator)}`).join(" · ");
  const more = times.length - shown.length;
  return [words.visits(visits.length, photoCount), more > 0 ? words.andMore(groups, more) : groups];
}

/** "Fri", "週五" for a calendar date: the weekday of its short date, which Chinese writes last. */
const weekday = (language: Language, date: string): string => {
  const parts = formatDate(language, date).split(" ");
  return (language === "en" ? parts[0] : parts.at(-1)) ?? "";
};
