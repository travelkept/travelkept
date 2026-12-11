/** The gaps the to-do list offers for grouping photos with no place (spec/features/photo-import.md, "Dealing with the to-do list"). */
const OFFERED = [0, 5, 30];
/** What the trip uses until the user chooses. */
const DEFAULT_GAP_MINUTES = 5;

/**
 * The options of the gap control, in order, for the gap the trip has: the three offered, and one
 * more, kept chosen, when a newer app wrote some other gap.
 */
export function gapOptions(chosen: number | undefined): { minutes: number; label: string; selected: boolean }[] {
  const current = chosen ?? DEFAULT_GAP_MINUTES;
  const all = OFFERED.includes(current) ? OFFERED : [...OFFERED, current].sort((a, b) => a - b);
  return all.map((minutes) => ({ minutes, label: minutes === 0 ? "Off" : `${String(minutes)} min`, selected: minutes === current }));
}

/** The line under the control, saying what the chosen gap does. */
export function gapHint(minutes: number): string {
  return minutes === 0
    ? "Every photo with no place is its own row."
    : `Photos with no place taken within ${String(minutes)} minutes of each other share one row.`;
}
