import { useState } from "react";
import { appVersion, copyText, environment } from "../platform";
import { currentWords } from "./current-words";
import { useWords } from "./language-context";

/**
 * An error as the user sees it (spec/implementation-guidelines.md, "Errors"): one line saying what
 * failed and why, and the whole error behind a click, ready to paste into an issue.
 */
export interface ErrorReport {
  summary: string;
  details: string;
}

/**
 * `what` says what the app was doing; `error` is what went wrong, a thrown value or a reason.
 * `said`, when given, is the line shown in plain words in place of `what` and the raw reason, which
 * stay in the details.
 */
export function errorReport(what: string, error: unknown, said?: string): ErrorReport {
  const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const stack = error instanceof Error ? error.stack ?? "" : "";
  return {
    summary: said ?? currentWords().errors.withReason(what, reason),
    details: [what, reason, stack, `Version: TravelKept ${appVersion()}`, `Time: ${new Date().toISOString()}`, `Browser: ${environment()}`].filter(Boolean).join("\n\n"),
  };
}

export function ErrorNotice({ report, onDismiss }: { report: ErrorReport; onDismiss?: () => void }) {
  return (
    <section className="error-notice" role="alert">
      <p className="error-summary">{report.summary}</p>
      <ErrorDetails report={report} {...(onDismiss && { onDismiss })} />
    </section>
  );
}

/** The whole error behind a click, and a button to copy it, for wherever an error is named. */
export function ErrorDetails({ report, onDismiss }: { report: ErrorReport; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const { errors: words } = useWords();
  return (
    <>
      <div className="error-actions">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); }}>
          {open ? words.hideDetails : words.viewDetails}
        </button>
        <button
          type="button"
          onClick={() => {
            copyText(report.details).then(() => { setCopy("copied"); }, () => { setCopy("failed"); });
          }}
        >
          {{ idle: words.copyError, copied: words.copied, failed: words.copyFailed }[copy]}
        </button>
        {onDismiss && <button type="button" onClick={onDismiss}>{words.dismiss}</button>}
      </div>
      {open && <pre className="error-details">{report.details}</pre>}
    </>
  );
}
