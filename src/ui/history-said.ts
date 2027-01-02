// Why a location history could not be read, in the interface's language
// (spec/features/location-history.md).
import { HistoryRefusal, type HistoryFault } from "../providers";
import { currentWords } from "./current-words";
import { formats } from "./words";

function faultWords(fault: HistoryFault): string {
  const words = currentWords().errors;
  const { gpx, json, timeline } = formats;
  switch (fault) {
    case "empty":
      return words.historyEmpty;
    case "neither":
      return words.historyNeither(gpx, json);
    case "bad-gpx":
      return words.historyBadGpx(gpx);
    case "cut-gpx":
      return words.historyCutGpx(gpx);
    case "not-gpx":
      return words.historyNotGpx(gpx);
    case "cut":
      return words.historyCut;
    case "not-segments":
      return words.historyNotSegments(timeline);
    case "not-list":
      return words.historyNotList;
    case "no-lists":
      return words.historyNoLists;
  }
}

/**
 * The line for a file the app refused as a location history, for `errorReport`, whose details keep
 * the error as it is. Undefined for any other failure, which is shown as itself.
 */
export function historySaid(what: string, error: unknown): string | undefined {
  if (!(error instanceof HistoryRefusal)) return undefined;
  const words = currentWords().errors;
  return words.withReason(what, words.notHistory(faultWords(error.fault)));
}
