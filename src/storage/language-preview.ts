// The interface language asked for in the address, kept for the visit in this tab
// (spec/platform.md, "The interface language"), so it is not in the device's lasting settings.
const KEY = "travelkept.language";

type Kept = "en" | "zh-Hant";

/**
 * Keeps `asked` for the visit and gives it back, or the one kept earlier. Where the tab's storage
 * cannot be used, which is a missing capability rather than a failure, only `asked` holds.
 */
export function visitLanguage(asked: Kept | undefined, store?: Pick<Storage, "getItem" | "setItem">): Kept | undefined {
  try {
    // Reaching for sessionStorage can itself throw, so it is inside the try.
    const visit = store ?? sessionStorage;
    if (asked !== undefined) {
      visit.setItem(KEY, asked);
      return asked;
    }
    const kept = visit.getItem(KEY);
    return kept === "en" || kept === "zh-Hant" ? kept : undefined;
  } catch {
    return asked;
  }
}

/** Ends the visit's language, as when the user chooses one (spec/platform.md, "The interface language"). */
export function endVisitLanguage(store?: Pick<Storage, "removeItem">): void {
  try {
    (store ?? sessionStorage).removeItem(KEY);
  } catch {
    // Nothing was kept where the tab's storage cannot be used.
  }
}
