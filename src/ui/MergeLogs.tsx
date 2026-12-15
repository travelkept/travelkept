import { localDate, type Log, type Photo, type Place, type PlaceId } from "../domain";
import { formatDate, formatTime, plural } from "./format";
import { placeName } from "./log-parts";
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
export function MergeConfirm({ count, log, place, photos, choices, keep, onKeep, nameGoes, apart, saving, working, onMerge, onCancel }: {
  count: number;
  log: Log;
  place: Place | undefined;
  photos: readonly Photo[];
  /** The places the chosen logs are at, the default first; the choice shows only when there are several. */
  choices: readonly { place: Place; photos: number; /** "09:30", the time of its first chosen log. */ from: string }[];
  keep: PlaceId | undefined;
  onKeep: (id: PlaceId) => void;
  /** The name of a place that goes with its place when the one kept has none. */
  nameGoes: string | undefined;
  /** How far apart the farthest two places are, when far. */
  apart: string | undefined;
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
      {choices.length > 1 && (
        <fieldset className="merge-places" disabled={saving}>
          <legend>Keep which place?</legend>
          {choices.map((c) => (
            <label key={c.place.id} className="merge-place">
              <input type="radio" name="merge-place" checked={c.place.id === keep} onChange={() => { onKeep(c.place.id); }} />
              {`${placeName(c.place)} · ${String(c.photos)} ${plural(c.photos, "photo", "photos")} · from ${c.from}`}
            </label>
          ))}
        </fieldset>
      )}
      {apart !== undefined && <p className="merge-note">{apart}</p>}
      {nameGoes !== undefined && <p className="merge-note">{`The name ${nameGoes} goes with its place`}</p>}
      <div className="merge-result">
        <strong>{placeName(place)}</strong>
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
