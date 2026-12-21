import type { TripContents } from "./import";

/**
 * Gives the trip a new name (spec/features/trips.md, "Renaming a trip"): surrounding spaces are
 * dropped, and a name that leaves nothing is refused. Nothing else changes.
 */
export function renameTrip(contents: TripContents, name: string): TripContents {
  const trimmed = name.trim();
  if (trimmed === "") throw new Error("a trip needs a name");
  return { ...contents, trip: { ...contents.trip, name: trimmed } };
}
