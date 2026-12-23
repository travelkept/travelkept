import { isCloseEnough, type Place } from "../domain";
import { rowWords, type LookupStatus } from "./lookup-schedule";

/**
 * The state line of a place to name, in the words of its row on the to-do list and of its "To do"
 * box in a log's edit form (spec/features/photo-import.md, "Name places"; spec/features/timeline.md,
 * "Editing a log"): what its candidates are, or that there are none, or, while it is owed a lookup,
 * what looking up says about it.
 */
export function nameStateWords(place: Place, lookup: LookupStatus): string {
  const candidates = place.candidates ?? [];
  if (candidates.length === 0) return (place.lookUp === true ? rowWords(lookup) : undefined) ?? "No nearby place found";
  if (candidates.length > 1) return "Several places nearby";
  // One candidate within 30 m is offered as the likely one, not taken (photo-import.md, "Placing photos").
  return candidates.every(isCloseEnough) ? "A place nearby" : "A place nearby, not close enough to be sure";
}
