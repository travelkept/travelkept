import type { LogId, PlaceId } from "./model";
import type { Day } from "./timeline";

/** One line on the map, from one place to the next in log order. */
export interface RouteSegment {
  from: PlaceId;
  to: PlaceId;
  /** The log the segment leads to, so the current log can highlight its own segment. */
  logId: LogId;
  /** That log's day number, for the segment's color. */
  day: number;
}

/**
 * The lines between places (spec/features/map.md, "Lines between places"): one for each pair of
 * consecutive logs that have places, skipping logs without one.
 */
export function routeSegments(days: readonly Day[]): RouteSegment[] {
  const segments: RouteSegment[] = [];
  let previous: PlaceId | undefined;
  for (const day of days) {
    for (const { log } of day.entries) {
      if (log.placeId === undefined) continue;
      if (previous !== undefined) segments.push({ from: previous, to: log.placeId, logId: log.id, day: day.number });
      previous = log.placeId;
    }
  }
  return segments;
}
