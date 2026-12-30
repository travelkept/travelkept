import { useState } from "react";
import { copyText, environment } from "../platform";

/**
 * An error as the user sees it (spec/implementation-guidelines.md, "Errors"): one line saying what
 * failed and why, and the whole error behind a click, ready to paste into an issue.
 */
export interface ErrorReport {
  summary: string;
  details: string;
  /** A second line under a summary in plain words: what exactly was wrong. */
  cause?: string;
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
    summary: said ?? `${what}: ${reason}`,
    details: [what, reason, stack, `Time: ${new Date().toISOString()}`, `Browser: ${environment()}`].filter(Boolean).join("\n\n"),
  };
}

export function ErrorNotice({ report, onDismiss }: { report: ErrorReport; onDismiss?: () => void }) {
  return (
    <section className="error-notice" role="alert">
      <p className="error-summary">{report.summary}</p>
      {report.cause !== undefined && <p className="error-summary">{report.cause}</p>}
      <ErrorDetails report={report} {...(onDismiss && { onDismiss })} />
    </section>
  );
}

/** The whole error behind a click, and a button to copy it, for wherever an error is named. */
export function ErrorDetails({ report, onDismiss }: { report: ErrorReport; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <>
      <div className="error-actions">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); }}>
          {open ? "Hide details" : "View details"}
        </button>
        <button
          type="button"
          onClick={() => {
            copyText(report.details).then(() => { setCopy("copied"); }, () => { setCopy("failed"); });
          }}
        >
          {{ idle: "Copy error", copied: "Copied", failed: "Couldn't copy" }[copy]}
        </button>
        {onDismiss && <button type="button" onClick={onDismiss}>Dismiss</button>}
      </div>
      {open && <pre className="error-details">{report.details}</pre>}
    </>
  );
}
