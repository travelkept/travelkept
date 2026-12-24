import { useState } from "react";
import { readCardSize, saveCardSize, type CardSize } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { MenuChoices } from "./Menu";
import type { ScreenControls } from "./TripScreen";

const CHOICES: readonly [CardSize, string, string][] = [["small", "S", "Small"], ["medium", "M", "Medium"], ["large", "L", "Large"]];

/**
 * The phone's card size and the trip menu's row that chooses it, shared by a stored trip and the
 * demo (spec/features/timeline.md, "Layout", "On a phone", "Card size").
 */
export function useCardSize(onError: (report: ErrorReport) => void) {
  const [size, setSize] = useState(() => readCardSize());
  const choose = (next: CardSize) => {
    // Applied even when it cannot be kept, until the trip is closed.
    setSize(next);
    try {
      saveCardSize(next);
    } catch (e) {
      onError(errorReport("Couldn't keep the card size on this device", e));
    }
  };
  // Offered only while the timeline is a row. It changes nothing in the trip, so it never waits.
  const items = (arrangement: ScreenControls["arrangement"]): MenuChoices[] =>
    arrangement === "row"
      ? [{ label: "Card size", choices: CHOICES.map(([value, short, name]) => ({ short, name, pressed: value === size, onChoose: () => { choose(value); } })) }]
      : [];
  return { size, items };
}
