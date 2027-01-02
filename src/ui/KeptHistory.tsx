/**
 * The location history kept on this device for a trip, as the screens show and forget it
 * (spec/features/location-history.md, "What is kept", "The result").
 */
import { useState } from "react";
import type { KeptRead } from "../storage";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { formatKeptDays } from "./format";
import type { Language } from "./language";
import { useLanguage, useWords } from "./language-context";
import { wordsFor } from "./words";
import { Dialog } from "./TripDialogs";
import { currentWords } from "./current-words";

/** Forgets the kept history; gives what to say when that failed. */
export type Forget = () => Promise<ErrorReport | undefined>;

export function KeptError({ report }: { report: ErrorReport }) {
  return (
    <div className="not-imported" role="alert">
      <p>{report.summary}</p>
      <ErrorDetails report={report} />
    </div>
  );
}

/** The trip menu item's label for what is kept. */
export function keptLabel(kept: KeptRead, language: Language): string {
  const words = wordsFor(language);
  if (!kept.ok) return words.trip.keptHistory(words.trip.keptUnreadable);
  return words.trip.keptHistory(formatKeptDays(language, kept.kept.days));
}

export function KeptHistoryDialog({ kept, busy, onForget, onClose }: {
  kept: KeptRead;
  /** The trip has work running, so forgetting waits. */
  busy: boolean;
  onForget: Forget;
  onClose: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const [failed, setFailed] = useState<ErrorReport>();
  const forget = () => {
    void onForget().then((report) => {
      if (report) setFailed(report);
      else onClose();
    });
  };
  return (
    <Dialog
      title={words.importSummary.historyTitle}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>{kept.ok ? words.keptHistory.keep : words.form.close}</button>
          <button type="button" className="primary" disabled={busy} onClick={forget}>{words.importSummary.forget}</button>
        </>
      }
    >
      {kept.ok ? (
        <p className="summary-aside">
          {words.keptHistory.text(formatKeptDays(language, kept.kept.days))}
        </p>
      ) : (
        <KeptError report={errorReport(currentWords().errors.keptUnreadable, kept.error)} />
      )}
      {failed && <KeptError report={failed} />}
    </Dialog>
  );
}
