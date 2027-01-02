import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * What can be open over the trip page, lowest first (spec/features/timeline.md, "Layout", the
 * paragraphs on the back button): the to-do list, a phone's sheet or the choosing of logs to merge,
 * an edit form or a merge's confirmation, the cover picker, the photo viewer, a camera clock's dialog, "Same place?", an assistant's
 * sheet, sharing as an image and then its second step, drawing around places, a point being picked, a pin's card on the map (spec/features/map.md, "Map and timeline
 * together"), Settings, over all of them. The list of trips and the new-trip form have Settings alone.
 */
export type Layer = PageLayer | "sheet" | "merge" | "form" | "confirm" | "cover" | "viewer" | "draw" | "pick" | "card" | "settings";

/** The layers the trip page holds rather than its screen: the to-do list, a camera clock's dialog, "Same place?", an assistant's sheet, sharing. */
export type PageLayer = "todo" | "clock" | "same-place" | "assistant" | "share" | "share-layout" | "settings";

/** How many layer entries sit above the trip's own entry in the history, as the current entry says. */
function layerDepth(): number {
  const depth = (history.state as { layer?: unknown } | null)?.layer;
  return typeof depth === "number" && depth > 0 ? depth : 0;
}

// While the page steps back off its layer entries to leave the trip, no layer reacts to the pop:
// the trip is going, so nothing is asked and nothing is pushed back.
let unwinding = false;

// Pops between a screen's own entry and its layers' entries.
const layerPops = new WeakSet<Event>();

/**
 * Whether a pop was between the screen's own entry and one of its layers', so the screen under
 * them stays as it is. For the screens whose address does not say so, as a trip's does.
 */
export function isLayerPop(event: Event): boolean {
  return layerPops.has(event);
}

/**
 * Steps back to the trip's own entry and resolves once the browser has got there, so leaving the
 * trip from a layer takes one press of the trip page's own back button (spec/features/timeline.md,
 * "Layout").
 */
export function unwindLayers(): Promise<void> {
  const depth = layerDepth();
  if (depth === 0) return Promise.resolve();
  return new Promise((resolve) => {
    unwinding = true;
    window.addEventListener("popstate", () => { unwinding = false; resolve(); }, { once: true });
    history.go(-depth);
  });
}

/**
 * Gives each open layer a step of the browser's history, so the back button closes the top one
 * (spec/features/timeline.md, "Layout"; spec/platform.md, "The Android app").
 *
 * An entry carries only how deep it is; the names of the layers are held here, so the layers can
 * change with the window's width without the entries having to. When layers open it pushes entries;
 * when they close another way, it goes back over theirs and ignores the pop that causes. On a pop
 * to a shallower entry it closes the layers above it, top first. `close` says whether the layer
 * is closing; one that is not (a dialog of its own answered, a save is running) gets its entry
 * back. The address is never touched, so links and reloads open the trip with nothing open.
 */
export function useBackLayers(open: readonly Layer[], close: (layer: Layer) => boolean): void {
  // The layers the history has entries for, as of the last time it was brought in line.
  const held = useRef<readonly Layer[]>([]);
  // Pops this hook caused itself, which are not the user's back.
  const ignored = useRef(0);
  const latest = useRef({ open, close });
  useLayoutEffect(() => { latest.current = { open, close }; });

  const stepBack = (n: number) => {
    ignored.current += 1;
    history.go(-n);
  };
  const push = (from: number, to: number) => {
    for (let depth = from + 1; depth <= to; depth++) history.pushState({ ...(history.state as Record<string, unknown> | null), layer: depth }, "");
  };

  // After a reload with a layer's entry current, nothing is open: go back to the trip's own entry.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const depth = layerDepth();
    if (depth > 0) stepBack(depth);
  }, []);

  const key = open.join();
  // Before the browser paints, so a layer is never on screen without its step: a back pressed as
  // soon as it shows closes it.
  useLayoutEffect(() => {
    const now = latest.current.open;
    const had = held.current.length;
    held.current = [...now];
    if (now.length > had) push(had, now.length);
    else if (now.length < had) stepBack(had - now.length);
  }, [key]);

  useEffect(() => {
    const onPop = (event: Event) => {
      if (unwinding) return;
      if (ignored.current > 0 || held.current.length > 0 || layerDepth() > 0) layerPops.add(event);
      if (ignored.current > 0) {
        ignored.current -= 1;
        return;
      }
      const depth = layerDepth();
      const layers = held.current;
      // Forward into an entry of a layer that is no longer open: step back off it.
      if (depth > layers.length) {
        stepBack(depth - layers.length);
        return;
      }
      for (let i = layers.length - 1; i >= depth; i--) {
        const layer = layers[i];
        if (layer === undefined) continue;
        held.current = layers.slice(0, i);
        if (!latest.current.close(layer)) {
          held.current = layers.slice(0, i + 1);
          push(depth, i + 1);
          return;
        }
      }
    };
    // Capturing, so a pop is marked before the screens' own listener reads it, also when this one
    // was added after that one.
    window.addEventListener("popstate", onPop, true);
    return () => { window.removeEventListener("popstate", onPop, true); };
  }, []);
}
