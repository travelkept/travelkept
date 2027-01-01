import { localDate, type LocalTime } from "../domain";
import { formatDate, formatTime, plural } from "./format";

/** How many start times the line lists before it says how many more there are. */
const TIMES_SHOWN = 5;

/**
 * What a "Name places" row says of the visits it covers (spec/features/photo-import.md, "Name
 * places"): a line counting them with their photos, and one with their start times in time order,
 * "16:43, 18:10 · Fri 10:02", the first day's times bare and each later day's led by its short
 * weekday. A row with one visit says neither, so there are no lines.
 */
export function visitLines(visits: readonly { time: LocalTime }[], photoCount: number): string[] {
  if (visits.length < 2) return [];
  const times = visits.map((v) => v.time).sort((a, b) => a.instant - b.instant);
  const shown = times.slice(0, TIMES_SHOWN);
  const days: { date: string; times: string[] }[] = [];
  for (const time of shown) {
    const date = localDate(time);
    const last = days.at(-1);
    if (last?.date === date) last.times.push(formatTime("en", { time }));
    else days.push({ date, times: [formatTime("en", { time })] });
  }
  const groups = days.map((day, i) => `${i === 0 ? "" : `${weekday(day.date)} `}${day.times.join(", ")}`);
  const more = times.length - shown.length;
  return [
    `${String(visits.length)} ${plural(visits.length, "visit", "visits")} · ${String(photoCount)} ${plural(photoCount, "photo", "photos")}`,
    `${groups.join(" · ")}${more > 0 ? ` and ${String(more)} more` : ""}`,
  ];
}

/** "Fri" for a calendar date: the first word of its short date. */
const weekday = (date: string): string => formatDate("en", date).split(" ")[0] ?? "";
