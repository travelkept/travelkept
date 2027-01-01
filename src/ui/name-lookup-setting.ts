import { useState } from "react";
import { readNameLookup, saveNameLookup, type NameLookup } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { useWords } from "./language-context";
import type { MenuChoices } from "./Menu";

// What was chosen since the app opened, read before the device's storage: a choice that could not
// be kept still holds in every trip opened until the app closes, so nothing is sent that the user
// turned off (spec/features/timeline.md, "Card size").
let chosen: NameLookup | undefined;

/** Whether the app looks up place names on its own. Asked before each ask, so Off takes effect at once. */
export const looksUpNames = (): boolean => (chosen ?? readNameLookup()) === "on";

/** The trip menu's row that turns the app's own lookups of place names on and off, for a stored trip. */
export function useNameLookupSetting(onError: (report: ErrorReport) => void): { items: MenuChoices[] } {
  const { nameLookup: words } = useWords();
  const choices: readonly [NameLookup, string][] = [["on", words.on], ["off", words.off]];
  const [value, setValue] = useState<NameLookup>(() => (looksUpNames() ? "on" : "off"));
  const choose = (next: NameLookup) => {
    chosen = next;
    setValue(next);
    try {
      saveNameLookup(next);
    } catch (e) {
      // Off is what would be lost, so its words say what happens next time.
      const said = next === "off" ? words.keepFailedOff : undefined;
      onError(errorReport(words.keepFailed, e, said));
    }
  };
  // It changes nothing in the trip, so it never waits.
  return { items: [{ label: words.label, choices: choices.map(([choice, name]) => ({ short: name, name, pressed: choice === value, onChoose: () => { choose(choice); } })) }] };
}
