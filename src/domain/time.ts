/**
 * Time rules (spec/concepts.md, "Time"). A moment is a UTC instant plus the zone it was
 * experienced in, so "9 am in Tokyo" stays 9 am wherever the trip is viewed from.
 */

/** A fixed offset in minutes east of UTC, as photo metadata records it, or a named IANA zone. */
export type Zone = { kind: "offset"; minutes: number } | { kind: "iana"; name: string };

/** Where a zone came from. A zone the user set is never re-inferred (spec/concepts.md). */
export type ZoneSource = "metadata" | "coordinates" | "trip" | "user";

export interface LocalTime {
  /** Milliseconds since the Unix epoch, UTC. */
  instant: number;
  zone: Zone;
  zoneSource: ZoneSource;
}

/** Calendar fields as read on a clock in some zone. Month is 1 to 12. */
export interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** A calendar date, "YYYY-MM-DD". */
export type LocalDate = string;

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Picks a zone in the order the spec gives: photo metadata, then coordinates, then the trip. */
export function resolveZone(candidates: {
  metadata?: Zone | undefined;
  coordinates?: Zone | undefined;
  trip: Zone;
}): { zone: Zone; zoneSource: ZoneSource } {
  if (candidates.metadata) return { zone: candidates.metadata, zoneSource: "metadata" };
  if (candidates.coordinates) return { zone: candidates.coordinates, zoneSource: "coordinates" };
  return { zone: candidates.trip, zoneSource: "trip" };
}

// NOTE: one formatter per IANA zone for the app's lifetime; zones in use are few.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(name: string): Intl.DateTimeFormat {
  let f = formatters.get(name);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(name, f);
  }
  return f;
}

/** The clock reading at an instant in a zone. */
export function wallClockAt(instant: number, zone: Zone): WallClock {
  if (zone.kind === "offset") {
    const d = new Date(instant + zone.minutes * MINUTE);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }
  const part = new Map(formatterFor(zone.name).formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const field = (type: Intl.DateTimeFormatPartTypes) => Number(part.get(type));
  return {
    year: field("year"),
    month: field("month"),
    day: field("day"),
    hour: field("hour"),
    minute: field("minute"),
    second: field("second"),
  };
}

function asIfUtc(w: WallClock): number {
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
}

function offsetMinutesAt(instant: number, zone: Zone): number {
  if (zone.kind === "offset") return zone.minutes;
  const wholeSecond = Math.floor(instant / 1000) * 1000;
  return (asIfUtc(wallClockAt(wholeSecond, zone)) - wholeSecond) / MINUTE;
}

/**
 * The instant a clock in `zone` showed `w` (spec/concepts.md, "Time"). When the clock went back
 * and showed `w` twice, this is the earlier one. A reading the clock skipped, as it went forward,
 * is read with the offset from before the change, so it lands as far past the change as `w` is
 * past the moment the clock jumped: 02:30 in a gap from 02:00 to 03:00 is 03:30.
 */
export function instantFromWallClock(w: WallClock, zone: Zone): number {
  const local = asIfUtc(w);
  if (zone.kind === "offset") return local - zone.minutes * MINUTE;
  // A change of clocks near `w` lies between the offsets in force a day either side of it.
  const before = offsetMinutesAt(local - DAY, zone);
  const after = offsetMinutesAt(local + DAY, zone);
  const shown = [before, after].map((offset) => ({ offset, instant: local - offset * MINUTE })).filter((c) => offsetMinutesAt(c.instant, zone) === c.offset);
  if (shown.length === 0) return local - before * MINUTE;
  return Math.min(...shown.map((c) => c.instant));
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The calendar day a moment belongs to, read in its own zone (spec/features/timeline.md). */
export function localDate(time: LocalTime): LocalDate {
  const w = wallClockAt(time.instant, time.zone);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`;
}

/** Parses an EXIF date-time ("2026:10:22 13:21:19"). Blank or impossible values give undefined. */
export function parseExifDateTime(text: string): WallClock | undefined {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  const w = { year, month, day, hour, minute, second };
  // Round-tripping through Date.UTC rejects month 13, 31 February, and the all-zero blank value.
  const d = new Date(asIfUtc(w));
  const valid =
    year > 0 &&
    d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month &&
    d.getUTCDate() === day &&
    hour < 24 &&
    minute < 60 &&
    second < 60;
  return valid ? w : undefined;
}

/** Parses an EXIF zone offset ("+09:00", "-03:30"). Anything outside -12:00 to +14:00 gives undefined. */
export function parseExifOffset(text: string): Zone | undefined {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return undefined;
  const minutes = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  if (Number(m[3]) >= 60 || minutes < -12 * 60 || minutes > 14 * 60) return undefined;
  return { kind: "offset", minutes };
}
