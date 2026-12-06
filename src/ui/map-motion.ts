/** The longest a move of the map takes, however far it goes. */
export const MAX_MOVE_MS = 2000;

/**
 * How long the map takes to pan to a place `screensAway` screen widths off (spec/features/map.md,
 * "Map and timeline together"): long enough for the eye to follow, longer for a longer way, up to
 * `MAX_MOVE_MS`.
 */
export function moveDuration(screensAway: number): number {
  return Math.min(MAX_MOVE_MS, 500 + 450 * Math.log2(1 + Math.max(0, screensAway)));
}
