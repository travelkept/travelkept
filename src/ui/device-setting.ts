import { useSyncExternalStore } from "react";

/**
 * A setting of this device, held while the app is open, beside every screen rather than in one
 * trip: what is chosen from the list is what the next trip opened has, and a choice that could not
 * be kept still holds until the app is closed (spec/features/trips.md, "Settings").
 */
export function deviceSetting<T extends string>(read: () => T) {
  // What was chosen since the app opened, read before the device's storage.
  let chosen: T | undefined;
  const listeners = new Set<() => void>();
  const current = (): T => chosen ?? read();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return {
    current,
    /** Applies a choice at once, without keeping it. */
    apply: (next: T) => {
      chosen = next;
      for (const listener of listeners) listener();
    },
    /** The choice in use, drawing its reader again when it changes. */
    useCurrent: (): T => useSyncExternalStore(subscribe, current),
  };
}
