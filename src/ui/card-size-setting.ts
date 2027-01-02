import { readCardSize, saveCardSize, type CardSize } from "../storage";
import { deviceSetting } from "./device-setting";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { currentWords } from "./current-words";

// The size of the phone's cards, for every trip (spec/features/timeline.md, "Card size").
const cardSize = deviceSetting(readCardSize);

export const useCardSize = (): CardSize => cardSize.useCurrent();

export function chooseCardSize(next: CardSize, onError: (report: ErrorReport) => void): void {
  // Applied even when it cannot be kept, until the app is closed.
  cardSize.apply(next);
  try {
    saveCardSize(next);
  } catch (e) {
    onError(errorReport(currentWords().errors.cardSize, e));
  }
}
