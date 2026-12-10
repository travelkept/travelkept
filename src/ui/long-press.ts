/**
 * Telling a long press on a touch screen from a pan, a pinch or a tap (spec/features/map.md,
 * "Adding a place on the map": "a long press that moves pans and opens nothing"). Fed the
 * pointers' own events, so it needs no DOM and can be tested alone.
 */

/** How long a finger is held still for a long press: about what phones use for their own. */
export const HOLD_MS = 500;
/** How far a held finger may drift, in pixels, before it is a pan rather than a press. */
export const SLOP_PX = 8;

export interface LongPress {
  down(id: number, x: number, y: number): void;
  move(id: number, x: number, y: number): void;
  up(id: number): void;
  /** Stops a press under way, as when the map starts moving or a wheel turns. */
  cancel(): void;
  /**
   * Whether fingers are down that can no longer make a long press (one moved, or a second came),
   * so the browser's own long-press contextmenu for them is ignored too.
   */
  spoiled(): boolean;
}

/** `onPress` is told where the finger is held once it has been still for HOLD_MS. */
export function longPress(onPress: (x: number, y: number) => void): LongPress {
  const down = new Map<number, { x: number; y: number }>();
  let pending: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
  let spoiled = false;

  const stop = () => {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending = undefined;
    spoiled = down.size > 0;
  };

  return {
    down(id, x, y) {
      down.set(id, { x, y });
      if (down.size > 1) {
        // A second finger is a pinch, never a press.
        stop();
        spoiled = true;
        return;
      }
      spoiled = false;
      const timer = setTimeout(() => {
        pending = undefined;
        onPress(x, y);
      }, HOLD_MS);
      pending = { id, x, y, timer };
    },
    move(id, x, y) {
      if (pending?.id !== id || Math.hypot(x - pending.x, y - pending.y) <= SLOP_PX) return;
      stop();
    },
    up(id) {
      down.delete(id);
      if (pending?.id === id) stop();
      if (down.size === 0) spoiled = false;
    },
    cancel: stop,
    spoiled: () => spoiled,
  };
}
