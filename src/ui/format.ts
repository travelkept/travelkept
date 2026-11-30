import { localDate, wallClockAt, type LocalDate, type LocalTime } from "../domain";

const DAY = 86_400_000;
const dateFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "Thu 22 Oct" for a calendar date, optionally moved by a number of days. */
export function formatDate(date: LocalDate, shiftDays = 0): string {
  return dateFormat.format(new Date(Date.parse(date) + shiftDays * DAY)).replace(",", "");
}

/** "1 photo", "3 photos": `one` for exactly one, `many` otherwise. */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** "Thu 1 Oct" for a one-day span, "Thu 1 Oct – Sat 3 Oct" otherwise. */
export function formatSpan(first: LocalDate, last: LocalDate): string {
  return first === last ? formatDate(first) : `${formatDate(first)} – ${formatDate(last)}`;
}

/** "09:40", read on the clock of the zone the log or photo was in. */
export function formatTime({ time }: { time: LocalTime }): string {
  const w = wallClockAt(time.instant, time.zone);
  return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
}

/**
 * "12:12 – 12:25" from a log's first photo to its last (spec/features/timeline.md, "Layout"), each
 * on its own clock. An end on a later date says by how many days, "23:40 – 00:20 +1", since the log
 * stays in its first photo's day. One time when both read the same.
 */
export function formatTimes(first: LocalTime, last: LocalTime): string {
  const days = (Date.parse(localDate(last)) - Date.parse(localDate(first))) / DAY;
  const [start, end] = [formatTime({ time: first }), formatTime({ time: last })];
  if (days === 0 && start === end) return start;
  return `${start} – ${end}${days === 0 ? "" : ` ${days > 0 ? "+" : ""}${String(days)}`}`;
}

// NOTE: a fixed palette cycling by day number; a trip longer than seven days repeats colors.
const dayColors = ["#2563eb", "#ea580c", "#0d9488", "#7c3aed", "#db2777", "#ca8a04", "#0891b2"];

/** The color that marks a day on the map and in the timeline. */
export function dayColor(dayNumber: number): string {
  return dayColors[(dayNumber - 1) % dayColors.length] ?? "#5c5c57";
}

/** "#0d9488" at 35% opacity as "rgba(13, 148, 136, 0.35)", for a halo around a marker. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String(alpha)})`;
}
