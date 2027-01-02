import type { Language } from "./language";
import { wordsFor } from "./words";

/** The gaps the to-do list offers for grouping photos with no place (spec/features/photo-import.md, "Dealing with the to-do list"). */
const OFFERED = [0, 5, 30];
/** What the trip uses until the user chooses. */
const DEFAULT_GAP_MINUTES = 5;

/**
 * The options of the gap control, in order, for the gap the trip has: the three offered, and one
 * more, kept chosen, when a newer app wrote some other gap.
 */
export function gapOptions(language: Language, chosen: number | undefined): { minutes: number; label: string; selected: boolean }[] {
  const words = wordsFor(language).todo;
  const current = chosen ?? DEFAULT_GAP_MINUTES;
  const all = OFFERED.includes(current) ? OFFERED : [...OFFERED, current].sort((a, b) => a - b);
  return all.map((minutes) => ({ minutes, label: minutes === 0 ? words.gapOff : words.gapMinutes(minutes), selected: minutes === current }));
}

/** The line under the control, saying what the chosen gap does. */
export function gapHint(language: Language, minutes: number): string {
  const words = wordsFor(language).todo;
  return minutes === 0 ? words.gapHintOff : words.gapHint(minutes);
}
