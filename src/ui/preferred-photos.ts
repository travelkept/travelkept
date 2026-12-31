/**
 * How a screen says which photos are in view, so those load first (spec/features/timeline.md,
 * "Photos at both sizes"). A context rather than a prop, since what is in view is known deep in
 * the cards, the viewer and the to-do list; where nothing loads, as in the demo, it does nothing.
 */
import { createContext, useContext, useEffect, useRef } from "react";
import type { PhotoId } from "../domain";

export const PreferPhotos = createContext<(ids: readonly PhotoId[]) => void>(() => undefined);

/**
 * Asks for `ids` first, each time `when` changes to another non-empty value. Only then: asking
 * again as photos arrive would take the front back from what has come into view since.
 */
export function usePreferredPhotos(when: string, ids: () => readonly PhotoId[]): void {
  const prefer = useContext(PreferPhotos);
  const latest = useRef(ids);
  latest.current = ids;
  useEffect(() => {
    if (when !== "") prefer(latest.current());
  }, [prefer, when]);
}
