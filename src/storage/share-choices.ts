/**
 * What the export sheet remembers on this device (spec/features/trips.md, "Exporting a trip"): the
 * choices of each trip, and the user's name for every trip. Kept apart from the trips' folders, so
 * it is never synced or exported.
 */
import type { PlaceId, ShareChoices, TripId } from "../domain";

const choicesKey = (id: TripId) => `travelkept.share.${id}`;
const NAME_KEY = "travelkept.sharerName";

/** Storage the device cannot read is a missing capability, as for the card size. */
function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The choices kept for the trip; the defaults when there are none, or what is kept is not choices. */
export function readShareChoices(id: TripId): ShareChoices {
  const defaults: ShareChoices = { leaveOutPrivate: true, areaOnly: new Set() };
  let value: unknown;
  try {
    value = JSON.parse(kept(choicesKey(id)) ?? "null");
  } catch {
    return defaults;
  }
  if (typeof value !== "object" || value === null) return defaults;
  const { leaveOutPrivate, areaOnly } = value as { leaveOutPrivate?: unknown; areaOnly?: unknown };
  if (typeof leaveOutPrivate !== "boolean" || !Array.isArray(areaOnly) || !areaOnly.every((p) => typeof p === "string")) return defaults;
  return { leaveOutPrivate, areaOnly: new Set(areaOnly as PlaceId[]) };
}

/** Throws when the device cannot keep them, for the screen to say so. */
export function saveShareChoices(id: TripId, { leaveOutPrivate, areaOnly }: ShareChoices): void {
  localStorage.setItem(choicesKey(id), JSON.stringify({ leaveOutPrivate, areaOnly: [...areaOnly] }));
}

export function readSharerName(): string {
  return kept(NAME_KEY) ?? "";
}

export function saveSharerName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}
