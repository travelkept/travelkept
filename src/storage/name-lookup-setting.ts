/** Whether the app looks up place names on its own (spec/features/timeline.md, "Card size", the trip menu's second row). */
export type NameLookup = "on" | "off";

// A setting of this device, for every trip, kept apart from the trips' folders like the card size,
// so it is never synced or exported.
const KEY = "travelkept.nameLookup";

/**
 * The choice kept on this device; On where none was made, and also where the device's storage
 * cannot be read, which is a missing capability rather than a failure.
 */
export function readNameLookup(store?: Pick<Storage, "getItem">): NameLookup {
  try {
    // Reaching for localStorage can itself throw, so it is inside the try.
    return (store ?? localStorage).getItem(KEY) === "off" ? "off" : "on";
  } catch {
    return "on";
  }
}

/** Keeps the choice; throws when the device cannot, for the screen to say so. */
export function saveNameLookup(value: NameLookup, store?: Pick<Storage, "setItem">): void {
  (store ?? localStorage).setItem(KEY, value);
}
