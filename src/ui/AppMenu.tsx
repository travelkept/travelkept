import { useEffect, useRef, useState } from "react";
import { appVersion } from "../platform";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { useLanguageChooser } from "./language-chooser";
import { useWords } from "./language-context";
import { Menu, MoreIcon, type MenuItem } from "./Menu";
import { useUpdateCheck } from "./update-check";

/**
 * The menu of what is not about one trip, at the top of the screens that have no trip open:
 * the language, "Check for updates" where a new version can be looked for, and the app's version
 * at its foot (spec/platform.md, "Working offline", "Versions").
 */
export function AppMenu({ onError }: { onError: (report: ErrorReport) => void }) {
  const words = useWords();
  const language = useLanguageChooser(onError);
  const checkNow = useUpdateCheck();
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState(false);
  // Not set once the menu's screen has gone, as when a trip opens while a check is out. Set again
  // on mounting, since React's strict mode mounts twice.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);

  const check: MenuItem[] = checkNow ? [{
    label: checking ? words.update.checking : words.update.check,
    disabled: checking,
    onChoose: () => {
      setChecking(true);
      setLatest(false);
      checkNow().then(
        // A new version's own notice says so, with its Reload.
        (found) => { if (shown.current) setLatest(found === "latest"); },
        (e: unknown) => { onError(errorReport("Couldn't check for updates", e, words.update.failed)); },
      ).finally(() => { if (shown.current) setChecking(false); });
    },
  }] : [];

  return (
    <>
      <Menu label={words.menu.button} icon={<MoreIcon />} className="app-menu" buttonClassName="trip-menu-button" itemsClassName="add-menu trip-menu-items" items={[language.item, ...check]} footer={words.menu.version(appVersion())} />
      {language.dialog}
      {latest && (
        <div className="check-note-stack">
          <section className="update-notice" role="status">
            <p className="update-text">{words.update.latest(appVersion())}</p>
            <button type="button" className="secondary" onClick={() => { setLatest(false); }}>{words.update.ok}</button>
          </section>
        </div>
      )}
    </>
  );
}
