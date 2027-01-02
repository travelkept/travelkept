import { localDate, wallClockAt, type LocalDate, type LocalTime, type Zone } from "../domain";
import type { Language } from "./language";

const DAY = 86_400_000;
const dateFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** A point picked or pasted, to six decimals at most. */
export const coordinatesText = (lat: number, lng: number) => `${String(Number(lat.toFixed(6)))}, ${String(Number(lng.toFixed(6)))}`;

// Chinese dates are put together from their parts: browsers and Node write them differently
// ("12/31（週四）"), and neither as the spec does.
const chineseWeekdays = "日一二三四五六";
const chineseMonthDay = (at: Date) => `${String(at.getUTCMonth() + 1)}月${String(at.getUTCDate())}日`;
const chineseYearMonthDay = (date: LocalDate) => `${String(Number(date.slice(0, 4)))}年${chineseMonthDay(new Date(date))}`;

/** "Thu 22 Oct", "10月22日 週四", for a calendar date, optionally moved by a number of days. */
export function formatDate(language: Language, date: LocalDate, shiftDays = 0): string {
  const at = new Date(Date.parse(date) + shiftDays * DAY);
  switch (language) {
    case "en":
      return dateFormat.format(at).replace(",", "");
    case "zh-Hant":
      return `${chineseMonthDay(at)} 週${chineseWeekdays.charAt(at.getUTCDay())}`;
  }
}

/** "1 photo", "3 photos": `one` for exactly one, `many` otherwise. */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

const distanceUnits: Record<Language, { m: string; km: string }> = { en: { m: "m", km: "km" }, "zh-Hant": { m: "公尺", km: "公里" } };

/** "120 m", "1.4 km": how far apart two points are, in whole metres under a kilometre. */
export function formatDistance(language: Language, meters: number): string {
  const whole = Math.round(meters);
  const units = distanceUnits[language];
  return whole < 1000 ? `${String(whole)} ${units.m}` : `${(whole / 1000).toFixed(1)} ${units.km}`;
}

/** "18 m", always whole metres and never broken from its unit, for what is only ever near. */
export function formatMetres(language: Language, meters: number): string {
  return `${String(Math.round(meters))}\u00a0${distanceUnits[language].m}`;
}

/** "Thu 1 Oct" for a one-day span, "Thu 1 Oct – Sat 3 Oct" otherwise. */
export function formatSpan(language: Language, first: LocalDate, last: LocalDate): string {
  return first === last ? formatDate(language, first) : `${formatDate(language, first)} – ${formatDate(language, last)}`;
}

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "1 Oct" for a calendar date. */
function formatDayMonth(date: LocalDate): string {
  return dayMonth.format(Date.parse(date));
}

const dayMonthYear = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * A trip's span where room is short, in the phone's trip header: "5 Mar", "20 – 24 Oct", "28 Oct –
 * 2 Nov", with the month said once when both ends share it and no weekday or year.
 */
export function formatShortSpan(language: Language, first: LocalDate, last: LocalDate): string {
  if (language === "zh-Hant") {
    const start = chineseMonthDay(new Date(first));
    if (first === last) return start;
    const sameMonth = first.slice(0, 7) === last.slice(0, 7);
    return `${start} – ${sameMonth ? `${String(Number(last.slice(8, 10)))}日` : chineseMonthDay(new Date(last))}`;
  }
  const end = dayMonth.format(Date.parse(last));
  if (first === last) return end;
  const start = first.slice(0, 7) !== last.slice(0, 7) ? dayMonth.format(Date.parse(first)) : String(Number(first.slice(8, 10)));
  return `${start} – ${end}`;
}

/**
 * A trip's span on its row of the list (spec/features/trips.md, "Several trips"): "5 Mar 2026",
 * "20 – 24 Oct 2026", "28 Oct – 2 Nov 2026", "28 Dec 2026 – 2 Jan 2027". The year and month are
 * said once when both ends share them.
 */
export function formatTripSpan(language: Language, first: LocalDate, last: LocalDate): string {
  if (language === "zh-Hant") {
    const start = chineseYearMonthDay(first);
    if (first === last) return start;
    const end = first.slice(0, 4) !== last.slice(0, 4) ? chineseYearMonthDay(last)
      : first.slice(0, 7) !== last.slice(0, 7) ? chineseMonthDay(new Date(last))
      : `${String(Number(last.slice(8, 10)))}日`;
    return `${start} – ${end}`;
  }
  const end = dayMonthYear.format(Date.parse(last));
  if (first === last) return end;
  const start = first.slice(0, 4) !== last.slice(0, 4) ? dayMonthYear.format(Date.parse(first))
    : first.slice(0, 7) !== last.slice(0, 7) ? dayMonth.format(Date.parse(first))
    : String(Number(first.slice(8, 10)));
  return `${start} – ${end}`;
}

/**
 * The days a location history is kept for (spec/features/location-history.md, "What is kept"):
 * "12–19 Dec", "28 Nov – 3 Dec", "28 Dec 2026 – 2 Jan 2027", "12 Dec", several ranges listed.
 * In Chinese by the same rules: "12月12日 – 19日", "11月28日 – 12月3日".
 */
export function formatKeptDays(language: Language, days: readonly { first: LocalDate; last: LocalDate }[]): string {
  return days
    .map(({ first, last }) => {
      if (language === "zh-Hant") {
        // Only a range across two years says them, which the menu on a phone has no room for otherwise.
        return first.slice(0, 4) === last.slice(0, 4) ? formatShortSpan(language, first, last) : formatTripSpan(language, first, last);
      }
      if (first === last) return formatDayMonth(first);
      if (first.slice(0, 4) !== last.slice(0, 4)) return `${dayMonthYear.format(Date.parse(first))} – ${dayMonthYear.format(Date.parse(last))}`;
      if (first.slice(0, 7) !== last.slice(0, 7)) return `${formatDayMonth(first)} – ${formatDayMonth(last)}`;
      return `${String(Number(first.slice(8, 10)))}–${formatDayMonth(last)}`;
    })
    .join(language === "zh-Hant" ? "、" : ", ");
}

/**
 * "09:40", read on the clock of the zone the log or photo was in. Every language so far writes the
 * same 24-hour clock; the language is asked for so that no caller is missed when one does not.
 */
export function formatTime(_language: Language, { time }: { time: LocalTime }): string {
  const w = wallClockAt(time.instant, time.zone);
  return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
}

/**
 * "12:12 – 12:25", a card's range as `cardTimeRange` gives it (spec/features/timeline.md, "Logs in
 * the timeline"), each end on its own clock. An end on a later date says by how many days,
 * "23:40 – 00:20 +1", since the log stays in its own day. One time when both read the same.
 */
export function formatTimes(language: Language, first: LocalTime, last: LocalTime): string {
  const days = (Date.parse(localDate(last)) - Date.parse(localDate(first))) / DAY;
  const [start, end] = [formatTime(language, { time: first }), formatTime(language, { time: last })];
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

/** Characters a file name cannot hold on some system: / \ : * ? " < > | and control characters. */
const unsafeInFileName = /[/\\:*?"<>|\p{Cc}]/gu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * "Japan & Hawaii 2026-10-20.zip": an exported trip's file name (spec/features/trips.md, "Exporting a
 * trip"), from the trip's name and its first day, the name alone when it has no logs.
 */
export function exportFileName(tripName: string, firstDay: LocalDate | undefined): string {
  return tripFileName(tripName, firstDay, "zip");
}

/** The name of a file made from a trip: its zip, or the image it is shared as. */
export function tripFileName(tripName: string, firstDay: LocalDate | undefined, extension: "zip" | "jpg"): string {
  const full = firstDay === undefined ? tripName : `${tripName} ${firstDay}`;
  // Leading dots hide a file, and leading spaces are easily lost.
  const safe = full.replace(unsafeInFileName, "-").replace(/^[. ]+/, "");
  // Cut by characters as a person counts them, so an accented letter or an emoji is never split.
  const kept = Array.from(graphemes.segment(safe), (s) => s.segment).slice(0, 100);
  // A name that leaves nothing still needs a file name to save under.
  return `${kept.join("") || "trip"}.${extension}`;
}

const zoneOffsets = new Map<string, Intl.DateTimeFormat>();

/**
 * "Asia/Tokyo · GMT+9": the zone the confirm step's date and time are read in, by name with its
 * offset at that moment, or "GMT+09:00" for a fixed offset.
 */
export function formatZone(zone: Zone, instant: number): string {
  if (zone.kind === "offset") {
    const m = Math.abs(zone.minutes);
    return `GMT${zone.minutes < 0 ? "-" : "+"}${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }
  let f = zoneOffsets.get(zone.name);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone.name, timeZoneName: "shortOffset" });
    zoneOffsets.set(zone.name, f);
  }
  const offset = f.formatToParts(instant).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${zone.name.replace(/_/g, " ")}${offset ? ` · ${offset}` : ""}`;
}

/** "14:32", by the device's own clock. */
export function timeOfDay(ms: number): string {
  const at = new Date(ms);
  return [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
}
