import { errorReport, type ErrorReport } from "./ErrorNotice";

type Refused = { reason: string; detail: string };

/**
 * Why a trip file was refused. One from a newer app says what to do (spec/trip-format.md,
 * "Changing the format"). `toDo` is what updating lets the user do with it.
 */
export function refusalReport(subject: string, failed: string, result: Refused, toDo: "open" | "restore" = "open"): ErrorReport {
  if (result.reason !== "newer-version") return errorReport(failed, result.detail);
  return errorReport(`${subject} was saved by a newer version of the app. To ${toDo} it, update the app`, result.detail);
}

/**
 * `refusalReport`, and for a file from a newer app a look for a new version at once, so the update
 * notice and its Reload are how the user updates (spec/platform.md, "Working offline", "Update the app").
 */
export function refusal(subject: string, failed: string, result: Refused, checkForUpdate: () => void): ErrorReport {
  if (result.reason === "newer-version") checkForUpdate();
  return refusalReport(subject, failed, result);
}
