import { readNameLookup, saveNameLookup, type NameLookup } from "../storage";
import { deviceSetting } from "./device-setting";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { Words } from "./words";

// Whether the app looks up place names on its own (spec/features/timeline.md, "Looking up names
// automatically"). A choice that could not be kept still holds in every trip opened until the app
// closes, so nothing is sent that the user turned off.
const nameLookup = deviceSetting(readNameLookup);

/** Asked before each ask, so Off takes effect at once. */
export const looksUpNames = (): boolean => nameLookup.current() === "on";

export const useNameLookupChoice = (): NameLookup => nameLookup.useCurrent();

export function chooseNameLookup(next: NameLookup, words: Words["nameLookup"], onError: (report: ErrorReport) => void): void {
  nameLookup.apply(next);
  try {
    saveNameLookup(next);
  } catch (e) {
    // Off is what would be lost, so its words say what happens next time.
    const said = next === "off" ? words.keepFailedOff : undefined;
    onError(errorReport(words.keepFailed, e, said));
  }
}
