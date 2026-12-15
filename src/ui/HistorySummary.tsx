import { localDate } from "../domain";
import { ErrorDetails, errorReport } from "./ErrorNotice";
import { SummaryRows, useSummarySheet } from "./ImportSummary";
import type { HistoryOutcome } from "./run-history-import";
import { historyNothingBetween, namingFailures, namingLines } from "./summary-lines";

/**
 * What a location history import did, opened by itself when it ends (spec/features/
 * location-history.md, "The result"), in the look of a photo import's summary. `todo` is the
 * trip's to-do count; the list is offered when it is not 0.
 */
export function HistorySummary({ outcome, todo, onClose, onOpenTodo }: {
  outcome: HistoryOutcome;
  todo: number;
  onClose: () => void;
  onOpenTodo: () => void;
}) {
  const { titleId, dialog } = useSummarySheet(onClose);
  const { summary, span, naming } = outcome;
  const rows = [
    { count: summary.fromHistory, title: "placed from location history", detail: "Placed where your history says you were", kind: "placed" },
    { count: summary.estimated, title: "estimated", detail: "Placed where the adjacent photos were", kind: "estimated" },
    { count: summary.stillUnplaced, title: "still without a place", detail: "Please check the to-do list for more details", kind: "to-place" },
  ].filter((r) => r.count > 0);
  const aside = namingLines(naming);

  return (
    <div className="scrim">
      <section ref={dialog} tabIndex={-1} className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <div>
          <h2 id={titleId}>Location history</h2>
          {aside.length > 0 && <p className="summary-aside">{aside.join(" · ")}</p>}
        </div>
        {summary.nothingToPlace && <p className="summary-note">No photo in this trip is waiting for a place.</p>}
        {/* With nothing to place, what the file holds does not matter. */}
        {summary.outsideSpan && !summary.nothingToPlace && span && <p className="summary-note">{historyNothingBetween(localDate(span.first), localDate(span.last))}</p>}
        {rows.length > 0 && <SummaryRows rows={rows} />}
        {namingFailures(naming).map(({ what, error, said }) => (
          <div key={what} className="not-imported">
            <p>{errorReport(what, error, said).summary}</p>
            <ErrorDetails report={errorReport(what, error, said)} />
          </div>
        ))}
        <div className="summary-actions">
          {todo > 0 && <button type="button" className="primary" onClick={onOpenTodo}>{`Open to-do list (${String(todo)})`}</button>}
          <button type="button" className="secondary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
