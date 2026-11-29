import { useState } from "react";
import { copyText, environment } from "../platform";

/**
 * An error as the user sees it (spec/implementation-guidelines.md, "Errors"): one line saying what
 * failed and why, and the whole error behind a click, ready to paste into an issue.
 */
export interface ErrorReport {
  summary: string;
  details: string;
}

/** `what` says what the app was doing; `error` is what went wrong, a thrown value or a reason. */
export function errorReport(what: string, error: unknown): ErrorReport {
  const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const stack = error instanceof Error ? error.stack ?? "" : "";
  return {
    summary: `${what}: ${reason}`,
    details: [what, reason, stack, `Time: ${new Date().toISOString()}`, `Browser: ${environment()}`].filter(Boolean).join("\n\n"),
  };
}

export function ErrorNotice({ report, onDismiss }: { report: ErrorReport; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <section className="error-notice" role="alert">
      <p className="error-summary">{report.summary}</p>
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
    </section>
  );
}
