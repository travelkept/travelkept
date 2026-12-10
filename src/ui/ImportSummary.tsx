import { plural } from "./format";
import { useEffect, useId, useRef } from "react";
import { ErrorDetails, errorReport } from "./ErrorNotice";
import type { ImportOutcome } from "./run-import";

const photos = (n: number) => `${String(n)} ${plural(n, "photo", "photos")}`;

/**
 * What an import did, opened by itself when it ends (spec/features/photo-import.md, "After
 * import"). `todo` is the trip's to-do count; the list is offered only when it has something.
 */
export function ImportSummary({ outcome, todo, onClose, onOpenTodo }: {
  outcome: ImportOutcome;
  todo: number;
  onClose: () => void;
  onOpenTodo: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLElement>(null);
  const { summary, notImported, strippedCount } = outcome;
  const imported = summary.selected - summary.duplicates;

  // The button the import started from is hidden or waiting, so focus would be lost without this.
  useEffect(() => { dialog.current?.focus(); }, []);

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  const rows = [
    { count: summary.placed, title: "on the map", detail: "Placed from their own location", kind: "placed" },
    { count: summary.estimated, title: "estimated", detail: "Placed where the adjacent photos were", kind: "estimated" },
    { count: summary.toPlace, title: "not placed", detail: "Please check the to-do list for more details", kind: "to-place" },
  ].filter((r) => r.count > 0);
  const aside = [
    summary.duplicates > 0 && `${String(summary.duplicates)} ${plural(summary.duplicates, "was", "were")} already in this trip`,
    notImported.length > 0 && `${String(notImported.length)} not imported`,
    outcome.skipped > 0 && `${String(outcome.skipped)} ${plural(outcome.skipped, "file skipped: not a photo", "files skipped: not photos")}`,
    // Photos this import did not bring but did place, so their change is not silent.
    summary.estimatedEarlier > 0 && `${String(summary.estimatedEarlier)} earlier ${plural(summary.estimatedEarlier, "photo", "photos")} placed by estimate`,
  ].filter(Boolean);

  return (
    <div className="scrim">
      <section ref={dialog} tabIndex={-1} className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <div>
          <h2 id={titleId}>{`${photos(imported)} imported`}</h2>
          {aside.length > 0 && <p className="summary-aside">{aside.join(" · ")}</p>}
        </div>
        {rows.length > 0 && (
          <ul className="summary-rows">
            {rows.map((r) => (
              <li key={r.kind} className={`summary-row ${r.kind}`}>
                <span className="summary-icon" aria-hidden="true" />
                <span>
                  <span className="summary-title">{`${String(r.count)} ${r.title}`}</span>
                  <span className="summary-detail">{r.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {strippedCount > 0 && (
          // One plain paragraph, so the whole note reads as one text.
          <p className="summary-note">
            {`Location was removed from ${photos(strippedCount)} by the phone. Android hides photo locations from browsers. Import ${plural(strippedCount, "it", "them")} from a computer to keep ${plural(strippedCount, "its location", "theirs")}.`}
          </p>
        )}
        {notImported.length > 0 && (
          <div className="not-imported">
            <p>Not imported:</p>
            <ul>
              {notImported.map((n, i) => (
                <li key={`${n.name}-${String(i)}`}>
                  <span className="file-name">{n.name}</span>
                  {n.reason === "unsupported" ? (
                    ` — ${n.format}, a format not supported yet`
                  ) : (
                    <>
                      {" — could not be read"}
                      <ErrorDetails report={errorReport(`Couldn't read ${n.name}`, n.error)} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="summary-actions">
          {todo > 0 && <button type="button" className="primary" onClick={onOpenTodo}>{`Open to-do list (${String(todo)})`}</button>}
          <button type="button" className="secondary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
