import { useEffect, useRef, useState } from "react";

/** What the to-do list is given back when it returns: where it was scrolled, and the row it was left from. */
export interface TodoMemory {
  scrollTop: number;
  row: string | undefined;
  /** The groups whose row was opened into its places' rows, by "Name them". */
  named: ReadonlySet<string>;
}

const fresh = (): TodoMemory => ({ scrollTop: 0, row: undefined, named: new Set() });

/**
 * The to-do list closed to show one of its rows' logs, with its step of history kept, so back
 * returns to it (spec/features/timeline.md, "Layout", "A row's words show its log in the trip").
 * The trip page and the demo both need it.
 *
 * `open` says the list is open, or waits behind what it opened; `dropped` that something has
 * happened which takes the kept step with it. Once the step is gone, the next opening starts afresh.
 */
export function useTodoAway(open: boolean, dropped: boolean) {
  const [left, setAway] = useState(false);
  const memory = useRef<TodoMemory>(fresh());
  // Read and cleared during the render, so no screen is drawn with a step that should have gone.
  const away = left && !dropped;
  if (left && dropped) setAway(false);
  const kept = open || away;
  useEffect(() => {
    if (!kept) memory.current = fresh();
  }, [kept]);
  return { away, setAway, memory };
}

/** Presses Escape for the back button, so what is open answers it as it answers the key. */
export function escape(): void {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

/**
 * A dialog over the list, such as its "Choose a place", closes first on back, as Escape closes it.
 * It is placed on the page itself, so it is found as any modal dialog open there. True when one was.
 */
export function closesDialogFirst(): boolean {
  if (!document.querySelector("[role='dialog'][aria-modal='true']")) return false;
  escape();
  return true;
}
