import { errorReport, type ErrorReport } from "./ErrorNotice";

/**
 * Why a trip file was refused. One from a newer app says what to do (spec/trip-format.md,
 * "Changing the format") and looks for a new version at once, so the update notice and its Reload
 * are how the user updates (spec/platform.md, "Working offline", "Update the app").
 */
export function refusal(
  subject: string,
  failed: string,
  result: { reason: string; detail: string },
  checkForUpdate: () => void,
): ErrorReport {
  if (result.reason !== "newer-version") return errorReport(failed, result.detail);
  checkForUpdate();
  return errorReport(`${subject} was saved by a newer version of the app. To open it, update the app`, result.detail);
}
