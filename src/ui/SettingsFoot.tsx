import { useEffect, useRef, useState } from "react";
import { appVersion } from "../platform";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { useWords } from "./language-context";
import { useUpdateCheck } from "./update-check";

/**
 * The foot of the Settings sheet, above "Close" (spec/platform.md, "Working offline", "Versions"):
 * "Check for updates" where a new version can be looked for, then the app's version with the
 * build's commit. A new version brings the app's own notice; none says so here; a check that
 * fails is an error, with its details one tap away.
 */
export function SettingsFoot({ onError }: { onError: (report: ErrorReport) => void }) {
  const words = useWords();
  const checkNow = useUpdateCheck();
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState(false);
  // Not set once the sheet has closed while a check is out. Set again on mounting, since React's
  // strict mode mounts twice.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);

  const check = () => {
    if (!checkNow) return;
    setChecking(true);
    setLatest(false);
    checkNow().then(
      // A new version's own notice says so, with its Reload.
      (found) => { if (shown.current) setLatest(found === "latest"); },
      (e: unknown) => { onError(errorReport("Couldn't check for updates", e, words.update.failed)); },
    ).finally(() => { if (shown.current) setChecking(false); });
  };

  return (
    <div className="settings-foot">
      {checkNow && (
        <button type="button" className="secondary settings-check" disabled={checking} onClick={check}>
          {checking ? words.update.checking : words.update.check}
        </button>
      )}
      {latest && <p className="settings-latest" role="status">{words.update.latest(appVersion())}</p>}
      <p className="settings-version">{words.settings.version(appVersion())}</p>
    </div>
  );
}
