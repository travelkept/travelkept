/** What the user chose in "Language" (spec/platform.md, "The interface language"). */
export type LanguageChoice = "auto" | "en" | "zh-Hant";

// A setting of this device, for every trip, kept apart from the trips' folders as the card size is,
// so it is never synced or exported. Not the visit's "?lang", which the tab keeps for itself.
const KEY = "travelkept.languageChoice";

/**
 * The choice kept on this device; Automatic where none was made, and also where the device's storage
 * cannot be read, which is a missing capability rather than a failure.
 */
export function readLanguageChoice(store?: Pick<Storage, "getItem">): LanguageChoice {
  try {
    // Reaching for localStorage can itself throw, so it is inside the try.
    const kept = (store ?? localStorage).getItem(KEY);
    return kept === "en" || kept === "zh-Hant" ? kept : "auto";
  } catch {
    return "auto";
  }
}

/** Keeps the choice; throws when the device cannot, for the screen to say so. */
export function saveLanguageChoice(choice: LanguageChoice, store?: Pick<Storage, "setItem">): void {
  (store ?? localStorage).setItem(KEY, choice);
}
