/**
 * What the trip list knows of each trip (spec/features/trips.md, "Several trips"), and the name
 * "Keep both" gives an imported copy ("Exporting a trip").
 */
import type { TripContents } from "./import";
import type { PhotoId, TripId } from "./model";
import type { LocalDate } from "./time";
import { timeline } from "./timeline";

export interface TripSummary {
  id: TripId;
  name: string;
  /** The first and last days the timeline shows; absent for a trip with no logs. */
  firstDay?: LocalDate;
  lastDay?: LocalDate;
  photoCount: number;
  logCount: number;
  /** The first photo of the first log; absent when that log has none, and the list shows a plain tile. */
  coverPhotoId?: PhotoId;
}

/** Sums a trip up for its row. The span is the timeline's, so the list never disagrees with the trip screen. */
export function tripSummary({ trip, logs, photos }: TripContents): TripSummary {
  const days = timeline(logs);
  const firstLog = days[0]?.entries[0]?.log;
  const lastDay = days.at(-1)?.date;
  const cover = photos
    .filter((p) => p.logId === firstLog?.id)
    .sort((a, b) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  return {
    id: trip.id,
    name: trip.name,
    ...(days[0] && { firstDay: days[0].date }),
    ...(lastDay !== undefined && { lastDay }),
    photoCount: photos.length,
    logCount: logs.length,
    ...(cover && { coverPhotoId: cover.id }),
  };
}

// Names are sorted as a person sorts them, letter case and accents aside ("amsterdam" before
// "Zurich", "Évora" before "Faro"), in the device's language.
const names = new Intl.Collator(undefined, { sensitivity: "base" });

/**
 * The list's order: trips with no logs first, as they are most likely the ones just made, then by
 * first day, newest first. Ties go by name, then id, so the same trips always show the same way.
 */
export function orderTrips<T extends Pick<TripSummary, "id" | "name" | "firstDay">>(trips: readonly T[]): T[] {
  // Days and ids are compared as plain text: days are ISO dates, and ids only need a fixed order.
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...trips].sort((a, b) => {
    if (a.firstDay !== b.firstDay) {
      if (a.firstDay === undefined) return -1;
      if (b.firstDay === undefined) return 1;
      return text(b.firstDay, a.firstDay);
    }
    return names.compare(a.name, b.name) || text(a.id, b.id);
  });
}

/**
 * What follows a copied trip's name, for the nth copy of it. It follows the interface language at
 * the time the copy is made (spec/platform.md, "The interface language"), so the caller that knows
 * the language supplies it.
 */
export type CopySuffix = (n: number) => string;

export const englishCopySuffix: CopySuffix = (n) => (n === 1 ? " (copy)" : ` (copy ${String(n)})`);

/** "Kyoto (copy)", or "Kyoto (copy 2)" and so on: the first of these not in `taken`, compared exactly. */
export function copyName(name: string, taken: readonly string[], suffix: CopySuffix = englishCopySuffix): string {
  const names = new Set(taken);
  for (let n = 1; ; n++) {
    const candidate = `${name}${suffix(n)}`;
    if (!names.has(candidate)) return candidate;
  }
}
