import type { Log } from "./model";
import { localDate, type LocalDate, type LocalTime } from "./time";

export interface Entry {
  log: Log;
  /** Days between the log's own local date and its day's date: 0, or negative after crossing the date line eastward. */
  dateShift: number;
}

export interface Day {
  /** 1 for the trip's first day, then the number of calendar days lived since. Only moves forward. */
  number: number;
  date: LocalDate;
  entries: Entry[];
}

/** Orders logs by instant, then by creation, then by id, so equal inputs always sort the same. */
export function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const DAY = 86_400_000;
const daysBetween = (from: LocalDate, to: LocalDate) => (Date.parse(to) - Date.parse(from)) / DAY;

/**
 * Groups a trip's logs into numbered days (spec/features/timeline.md, "Days"). Logs stay in time
 * order. A new day starts only when the local date moves forward, that is after a local midnight.
 * When it moves back, which happens crossing the date line eastward, the log stays in the current
 * day and carries a negative date shift, as flight itineraries mark "-1".
 */
export function timeline(logs: readonly Log[]): Day[] {
  const days: Day[] = [];
  let previousDate: LocalDate | undefined;
  for (const log of [...logs].sort(byTime)) {
    const date = localDate(log.time);
    const current = days.at(-1);
    if (!current || previousDate === undefined || date > previousDate) {
      const number = current && previousDate !== undefined ? current.number + daysBetween(previousDate, date) : 1;
      days.push({ number, date, entries: [{ log, dateShift: 0 }] });
    } else {
      current.entries.push({ log, dateShift: daysBetween(current.date, date) });
    }
    previousDate = date;
  }
  return days;
}

/**
 * What a card's time shows (spec/features/timeline.md, "Logs in the timeline"): from the log's
 * time to its latest photo whose time came from the photo, when that is later. A time from the
 * file never stretches it, and a time the user set is shown alone.
 */
export function cardTimeRange(log: Log, photos: readonly { time: LocalTime; timeSource: "metadata" | "file" }[]): { start: LocalTime; end?: LocalTime } {
  if (log.timeSetByUser) return { start: log.time };
  let end: LocalTime | undefined;
  for (const p of photos) {
    if (p.timeSource === "metadata" && p.time.instant > (end ?? log.time).instant) end = p.time;
  }
  return end ? { start: log.time, end } : { start: log.time };
}
