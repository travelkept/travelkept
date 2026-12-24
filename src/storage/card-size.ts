/** The size of the phone's cards (spec/features/timeline.md, "Layout", "On a phone", "Card size"). */
export type CardSize = "small" | "medium" | "large";

// A setting of this device, for every trip, so it is kept apart from the trips' folders and is
// never synced or exported (spec/features/sync.md, "What is stored in Drive").
const KEY = "travelkept.cardSize";

/**
 * The size kept on this device; Medium where none was chosen, and also where the device's storage
 * cannot be read, which is a missing capability rather than a failure.
 */
export function readCardSize(store?: Pick<Storage, "getItem">): CardSize {
  try {
    // Reaching for localStorage can itself throw, so it is inside the try.
    const kept = (store ?? localStorage).getItem(KEY);
    return kept === "small" || kept === "large" ? kept : "medium";
  } catch {
    return "medium";
  }
}

/** Keeps the choice; throws when the device cannot, for the screen to say so. */
export function saveCardSize(size: CardSize, store?: Pick<Storage, "setItem">): void {
  (store ?? localStorage).setItem(KEY, size);
}
