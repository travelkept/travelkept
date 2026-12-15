import { localDate, type Log, type Photo, type Place } from "../domain";
import { formatDate, formatTime, plural } from "./format";
import { titleOf } from "./log-parts";
import { Dialog } from "./TripDialogs";

/** The bar over the timeline while logs are chosen to merge (spec/features/timeline.md, "Merging logs"). */
export function MergeBar({ count, reason, ready, onMerge, onCancel }: {
  count: number;
  /** Why "Merge N logs" waits; none when it does not. */
  reason: string | undefined;
  ready: boolean;
  onMerge: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="merge-bar">
      {reason !== undefined && <p className="merge-reason">{reason}</p>}
      <div className="merge-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="primary" disabled={!ready} onClick={onMerge}>{`Merge ${String(count)} ${plural(count, "log", "logs")}`}</button>
      </div>
    </div>
  );
}

/**
 * The confirmation that shows the log the merge will make: its place, day and time, its photos and
 * its description. Cancel waits while the save runs.
 */
export function MergeConfirm({ count, log, place, photos, saving, working, onMerge, onCancel }: {
  count: number;
  log: Log;
  place: Place | undefined;
  photos: readonly Photo[];
  saving: boolean;
  /** The trip has other work running: Merge waits. */
  working: boolean;
  onMerge: () => void;
  onCancel: () => void;
}) {
  const estimated = photos.filter((p) => p.estimated !== undefined).length;
  return (
    <Dialog
      title={`Merge ${String(count)} logs into one?`}
      onClose={() => { if (!saving) onCancel(); }}
      actions={
        <>
          <button type="button" className="secondary" autoFocus disabled={saving} onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={saving || working} onClick={onMerge}>Merge</button>
        </>
      }
    >
      <div className="merge-result">
        <strong>{titleOf(log, place)}</strong>
        <span>
          {`${formatDate(localDate(log.time))} · ${formatTime({ time: log.time })}`}
          {log.timeSetByUser === true && <span className="set-by-you">set by you</span>}
        </span>
        <span>{`${String(photos.length)} ${plural(photos.length, "photo", "photos")}${estimated > 0 ? ` · ${String(estimated)} estimated` : ""}`}</span>
        {log.description !== undefined && <p className="merge-description">{log.description}</p>}
      </div>
    </Dialog>
  );
}
