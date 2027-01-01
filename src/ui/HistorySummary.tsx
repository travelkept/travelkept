import { useState } from "react";
import { localDate } from "../domain";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { formatKeptDays } from "./format";
import { useLanguage, useWords } from "./language-context";
import { SummaryRows, useSummarySheet } from "./ImportSummary";
import { KeptError, type Forget } from "./KeptHistory";
import type { HistoryOutcome } from "./run-history-import";
import { historyNothingBetween, namingFailures, namingLines } from "./summary-lines";
import { currentWords } from "./current-words";

/**
 * What a location history import did, opened by itself when it ends (spec/features/
 * location-history.md, "The result"), in the look of a photo import's summary. `todo` is the
 * trip's to-do count; the list is offered when it is not 0.
 */
export function HistorySummary({ outcome, todo, busy, onForget, onClose, onOpenTodo }: {
  outcome: HistoryOutcome;
  todo: number;
  /** The trip has work running, so forgetting waits. */
  busy: boolean;
  onForget: Forget;
  onClose: () => void;
  onOpenTodo: () => void;
}) {
  const language = useLanguage();
  const words = useWords().importSummary;
  const { titleId, dialog } = useSummarySheet(onClose);
  const { summary, span, naming } = outcome;
  const rows = [
    { count: summary.fromHistory, title: words.fromHistory(summary.fromHistory), detail: words.fromHistoryDetail, kind: "placed" },
    { count: summary.estimated, title: words.estimated(summary.estimated), detail: words.estimatedDetail, kind: "estimated" },
    { count: summary.stillUnplaced, title: words.stillWithoutPlace(summary.stillUnplaced), detail: words.toDoDetail, kind: "to-place" },
  ].filter((r) => r.count > 0);
  const aside = namingLines(language, naming);
  const [forgotten, setForgotten] = useState(false);
  const [forgetFailed, setForgetFailed] = useState<ErrorReport>();
  const forget = (
    <button
      type="button"
      className="secondary summary-history"
      disabled={busy}
      onClick={() => {
        void onForget().then((report) => {
          setForgetFailed(report);
          if (!report) setForgotten(true);
        });
      }}
    >
      {words.forget}
    </button>
  );

  return (
    <div className="scrim">
      <section ref={dialog} tabIndex={-1} className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <div>
          <h2 id={titleId}>{words.historyTitle}</h2>
          {aside.length > 0 && <p className="summary-aside">{aside.join(" · ")}</p>}
        </div>
        {summary.nothingToPlace && <p className="summary-note">{words.nothingWaiting}</p>}
        {/* With nothing to place, what the file holds does not matter. */}
        {summary.outsideSpan && !summary.nothingToPlace && span && <p className="summary-note">{historyNothingBetween(language, localDate(span.first), localDate(span.last))}</p>}
        {rows.length > 0 && <SummaryRows rows={rows} />}
        {namingFailures(naming).map(({ what, error, said }) => (
          <div key={what} className="not-imported">
            <p>{errorReport(what, error, said).summary}</p>
            <ErrorDetails report={errorReport(what, error, said)} />
          </div>
        ))}
        {forgotten ? (
          <p className="summary-note" role="status">{words.forgotten}</p>
        ) : outcome.keptError !== undefined ? (
          <>
            <KeptError report={errorReport(currentWords().errors.keptUnreadable, outcome.keptError)} />
            {forget}
          </>
        ) : outcome.kept && (
          <>
            <p className="summary-note">{words.keptFor(formatKeptDays(language, outcome.kept.days))}</p>
            {forget}
          </>
        )}
        {forgetFailed && <KeptError report={forgetFailed} />}
        {outcome.keepError !== undefined && <KeptError report={errorReport(currentWords().errors.keepHistory, outcome.keepError)} />}
        <div className="summary-actions">
          {todo > 0 && <button type="button" className="primary" onClick={onOpenTodo}>{words.openToDo(todo)}</button>}
          <button type="button" className="secondary" onClick={onClose}>{words.close}</button>
        </div>
      </section>
    </div>
  );
}
