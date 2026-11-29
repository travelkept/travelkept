/**
 * The time zone at a point on Earth, from a table shipped with the app, so it works offline and
 * sends no one the user's coordinates (spec/features/photo-import.md, "Reading metadata").
 */
import tzLookup from "@photostructure/tz-lookup";
import type { Zone } from "../domain";

/** Undefined when the table names a zone this browser does not know, so no unreadable zone is saved. */
export function zoneAt(lat: number, lng: number): Zone | undefined {
  const name = tzLookup(lat, lng);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
  } catch {
    return undefined;
  }
  return { kind: "iana", name };
}
