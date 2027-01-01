import { useEffect, useState } from "react";
import { useLanguage, useWords } from "./language-context";
import { statusText, type LookupStatus } from "./lookup-schedule";

/**
 * The one line at the top of "Name places" that says where looking up names stands (spec/features/
 * photo-import.md, "One status line"): grey with a spinner while it looks, orange while it waits to
 * look again, and then the way to look at once; orange too, with no countdown, when the user's own
 * lookup got no answer while automatic lookups are Off. Nothing when there is nothing to say.
 */
export function LookupLine({ status, onLookAgain, disabled }: { status: LookupStatus; onLookAgain?: () => void; disabled?: boolean }) {
  const language = useLanguage();
  const words = useWords();
  const counting = status.kind === "waiting";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!counting) return;
    setNow(Date.now());
    const tick = setInterval(() => { setNow(Date.now()); }, 1000);
    return () => { clearInterval(tick); };
  }, [counting]);

  const text = statusText(status, now, language);
  const orange = counting || status.kind === "stopped";
  if (text === undefined) return null;
  // Not announced as it changes: a countdown read out every second would drown everything else.
  return (
    <div role="status" aria-live="off" className={orange ? "lookup-line waiting" : "lookup-line"}>
      {status.kind === "looking" && <span className="lookup-spinner" aria-hidden="true" />}
      <span>{text}</span>
      {counting && onLookAgain && <button type="button" className="secondary" disabled={disabled} onClick={onLookAgain}>{words.lookupLine.lookAgain}</button>}
    </div>
  );
}
