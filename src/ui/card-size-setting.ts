import { useState } from "react";
import { readCardSize, saveCardSize, type CardSize } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { useWords } from "./language-context";
import type { MenuChoices } from "./Menu";
import type { ScreenControls } from "./TripScreen";
import { currentWords } from "./current-words";

/**
 * The phone's card size and the trip menu's row that chooses it, shared by a stored trip and the
 * demo (spec/features/timeline.md, "Layout", "On a phone", "Card size").
 */
export function useCardSize(onError: (report: ErrorReport) => void) {
  const { cardSize: words } = useWords();
  const [size, setSize] = useState(() => readCardSize());
  const choices: readonly [CardSize, string, string][] = [["small", words.small, words.smallName], ["medium", words.medium, words.mediumName], ["large", words.large, words.largeName]];
  const choose = (next: CardSize) => {
    // Applied even when it cannot be kept, until the trip is closed.
    setSize(next);
    try {
      saveCardSize(next);
    } catch (e) {
      onError(errorReport(currentWords().errors.cardSize, e));
    }
  };
  // Offered only while the timeline is a row. It changes nothing in the trip, so it never waits.
  const items = (arrangement: ScreenControls["arrangement"]): MenuChoices[] =>
    arrangement === "row"
      ? [{ label: words.label, choices: choices.map(([value, short, name]) => ({ short, name, pressed: value === size, onChoose: () => { choose(value); } })) }]
      : [];
  return { size, items };
}
