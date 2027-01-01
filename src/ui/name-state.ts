import { isCloseEnough, type Place } from "../domain";
import type { Language } from "./language";
import { rowWords, type LookupStatus } from "./lookup-schedule";
import { wordsFor } from "./words";

/**
 * The state line of a place to name, in the words of its row on the to-do list and of its "To do"
 * box in a log's edit form (spec/features/photo-import.md, "Name places"; spec/features/timeline.md,
 * "Editing a log"): what its candidates are, or that there are none, or, while it is owed a lookup,
 * what looking up says about it.
 */
export function nameStateWords(language: Language, place: Place, lookup: LookupStatus): string {
  const words = wordsFor(language).lookup;
  const candidates = place.candidates ?? [];
  // "No suggested names" claims no search: a place made while lookups are off was never asked about.
  const askedNow = place.lookUp === true && !(lookup.kind === "looking" && lookup.only !== undefined && !lookup.only.has(place.id));
  if (candidates.length === 0) return (askedNow ? rowWords(language, lookup) : undefined) ?? words.noSuggestions;
  if (candidates.length > 1) return words.several;
  // One candidate within 30 m is offered as the likely one, not taken (photo-import.md, "Placing photos").
  return candidates.every(isCloseEnough) ? words.oneNearby : words.oneFar;
}
