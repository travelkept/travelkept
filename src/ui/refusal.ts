import type { ArchiveFault } from "../storage";
import { currentWords } from "./current-words";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { formats } from "./words";


type Refused = { reason: string; detail: string; fault?: ArchiveFault };

/** What is wrong with a zip, in the interface's language. */
function faultWords(fault: ArchiveFault): string {
  const words = currentWords().errors;
  const { zip, tripJson } = formats;
  switch (fault.kind) {
    case "not-zip":
      return words.notZip(zip, fault.why);
    case "leaves":
      return words.leavesFolder(fault.name);
    case "json-at-top":
      return words.jsonAtTop(tripJson, zip);
    case "outside":
      return words.outsideFolder(fault.name);
    case "no-folder":
      return words.noTripFolder(zip);
    case "many-folders":
      return words.manyFolders(zip, fault.names.length, fault.names.map(words.quoted).reduce(words.listed));
    case "no-json":
      return words.folderWithoutJson(fault.folder, tripJson);
  }
}

/**
 * Why a trip file was refused. One from a newer app says what to do (spec/trip-format.md,
 * "Changing the format"). `toDo` is what updating lets the user do with it.
 */
export function refusalReport(subject: string, failed: string, result: Refused, toDo: "open" | "restore" = "open"): ErrorReport {
  if (result.reason !== "newer-version") {
    // The summary is worded here, and the details keep the English.
    const said = result.fault && currentWords().errors.withReason(failed, faultWords(result.fault));
    return errorReport(failed, result.detail, said);
  }
  const words = currentWords().errors;
  return errorReport((toDo === "open" ? words.newerToOpen : words.newerToRestore)(subject), result.detail);
}

/**
 * `refusalReport`, and for a file from a newer app a look for a new version at once, so the update
 * notice and its Reload are how the user updates (spec/platform.md, "Working offline", "Update the app").
 */
export function refusal(subject: string, failed: string, result: Refused, checkForUpdate: () => void): ErrorReport {
  if (result.reason === "newer-version") checkForUpdate();
  return refusalReport(subject, failed, result);
}
