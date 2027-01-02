import type { PhotoLocations } from "../platform";
import { useEffect, useId, useRef } from "react";
import { ErrorDetails, errorReport } from "./ErrorNotice";
import { useLanguage, useWords } from "./language-context";
import type { ImportOutcome } from "./run-import";
import { asideLines, namingFailures, namingLines, startFailure } from "./summary-lines";
import { brands, type Words } from "./words";
import { currentWords } from "./current-words";

/** The note on photos whose location was removed, by what this device lets an import know (spec/features/photo-import.md, "After import"). */
function strippedNote(words: Words["importSummary"], locations: PhotoLocations, count: number): string {
  switch (locations) {
    case "kept":
      return words.strippedOnTheWay(count);
    case "allow-in-settings":
      return words.strippedAllow(count, brands.android);
    case "lost-on-this-device":
      return words.strippedByPhone(count, brands.android);
  }
}

/**
 * What every summary sheet does: it takes focus, since the button it was opened from is hidden or
 * waiting, and Escape closes it. Give `dialog` and `titleId` to its section.
 */
export function useSummarySheet(onClose: () => void) {
  const titleId = useId();
  const dialog = useRef<HTMLElement>(null);

  // The button the import started from is hidden or waiting, so focus would be lost without this.
  useEffect(() => { dialog.current?.focus(); }, []);

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);
  return { titleId, dialog };
}

/** The counts a summary lists, each with what it means and a mark (`kind`) that styles it. */
export function SummaryRows({ rows }: { rows: readonly { title: string; detail: string; kind: string }[] }) {
  return (
    <ul className="summary-rows">
      {rows.map((r) => (
        <li key={r.kind} className={`summary-row ${r.kind}`}>
          <span className="summary-icon" aria-hidden="true" />
          <span>
            <span className="summary-title">{r.title}</span>
            <span className="summary-detail">{r.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What an import did, opened by itself when it ends (spec/features/photo-import.md, "After
 * import"). `todo` is the trip's to-do count, or 0 when this import added nothing to the list, which
 * is then not offered. `onImportHistory` is given when the import left photos without a place.
 */
export function ImportSummary({ outcome, locations, todo, onClose, onOpenTodo, onImportHistory }: {
  outcome: ImportOutcome;
  /** What this device lets an import know of locations, which words the note on removed ones. */
  locations: PhotoLocations;
  todo: number;
  onClose: () => void;
  onOpenTodo: () => void;
  /** Offers importing location history, which waits for the trip's work (spec/features/location-history.md). */
  onImportHistory?: (() => void) | undefined;
}) {
  const language = useLanguage();
  const words = useWords().importSummary;
  const { titleId, dialog } = useSummarySheet(onClose);
  const { summary, notImported, strippedCount } = outcome;
  const imported = summary.selected - summary.duplicates;

  const rows = [
    { count: summary.placed, title: words.onTheMap(summary.placed), detail: words.onTheMapDetail, kind: "placed" },
    { count: summary.estimated, title: words.estimated(summary.estimated), detail: words.estimatedDetail, kind: "estimated" },
    { count: summary.fromHistory ?? 0, title: words.fromHistory(summary.fromHistory ?? 0), detail: words.fromHistoryDetail, kind: "from-history" },
    { count: summary.toPlace, title: words.notPlaced(summary.toPlace), detail: words.toDoDetail, kind: "to-place" },
  ].filter((r) => r.count > 0);
  const aside = [...asideLines(language, outcome), ...namingLines(language, outcome.naming)];

  return (
    <div className="scrim">
      <section ref={dialog} tabIndex={-1} className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <div>
          <h2 id={titleId}>{words.imported(imported)}</h2>
          {aside.length > 0 && <p className="summary-aside">{aside.join(" · ")}</p>}
        </div>
        {rows.length > 0 && <SummaryRows rows={rows} />}
        {/* Beside the photos it can place, not among the sheet's closing actions, which it would crowd. */}
        {onImportHistory && <button type="button" className="secondary summary-history" onClick={onImportHistory}>{words.importHistory}</button>}
        {strippedCount > 0 && (
          // One plain paragraph, so the whole note reads as one text.
          <p className="summary-note">
            {strippedNote(words, locations, strippedCount)}
          </p>
        )}
        {[
          ...(outcome.keptError === undefined ? [] : [{ what: currentWords().errors.keptUnreadable, error: outcome.keptError, said: undefined }]),
          ...startFailure(outcome.startError),
          ...namingFailures(outcome.naming),
        ].map(({ what, error, said }) => (
          <div key={what} className="not-imported">
            <p>{errorReport(what, error, said).summary}</p>
            <ErrorDetails report={errorReport(what, error, said)} />
          </div>
        ))}
        {outcome.readErrors.length > 0 && (
          <div className="not-imported">
            {outcome.readErrors.map((error, i) => (
              <div key={i}>
                <p>{errorReport(currentWords().errors.droppedFolder, error).summary}</p>
                <ErrorDetails report={errorReport(currentWords().errors.droppedFolder, error)} />
              </div>
            ))}
          </div>
        )}
        {notImported.length > 0 && (
          <div className="not-imported">
            <p>{words.notImported}</p>
            <ul>
              {notImported.map((n, i) => (
                <li key={`${n.name}-${String(i)}`}>
                  <span className="file-name">{n.name}</span>
                  {n.reason === "unsupported" ? (
                    words.unsupported(n.format)
                  ) : (
                    <>
                      {words.unreadableFile}
                      <ErrorDetails report={errorReport(currentWords().errors.readFile(n.name), n.error)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="summary-actions">
          {todo > 0 && <button type="button" className="primary" onClick={onOpenTodo}>{words.openToDo(todo)}</button>}
          <button type="button" className="secondary" onClick={onClose}>{words.close}</button>
        </div>
      </section>
    </div>
  );
}
