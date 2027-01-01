import { useState } from "react";
import { readNameLookup, saveNameLookup, type NameLookup } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { MenuChoices } from "./Menu";

// What was chosen since the app opened, read before the device's storage: a choice that could not
// be kept still holds in every trip opened until the app closes, so nothing is sent that the user
// turned off (spec/features/timeline.md, "Card size").
let chosen: NameLookup | undefined;

/** Whether the app looks up place names on its own. Asked before each ask, so Off takes effect at once. */
export const looksUpNames = (): boolean => (chosen ?? readNameLookup()) === "on";

const CHOICES: readonly [NameLookup, string][] = [["on", "On"], ["off", "Off"]];

/** The trip menu's row that turns the app's own lookups of place names on and off, for a stored trip. */
export function useNameLookupSetting(onError: (report: ErrorReport) => void): { items: MenuChoices[] } {
  const [value, setValue] = useState<NameLookup>(() => (looksUpNames() ? "on" : "off"));
  const choose = (next: NameLookup) => {
    chosen = next;
    setValue(next);
    try {
      saveNameLookup(next);
    } catch (e) {
      // Off is what would be lost, so its words say what happens next time.
      const said = next === "off" ? "Couldn't keep this setting on this device: names will be looked up automatically again next time the app opens." : undefined;
      onError(errorReport("Couldn't keep this setting on this device", e, said));
    }
  };
  // It changes nothing in the trip, so it never waits.
  return { items: [{ label: "Look up names automatically", choices: CHOICES.map(([choice, name]) => ({ short: name, name, pressed: choice === value, onChoose: () => { choose(choice); } })) }] };
}
