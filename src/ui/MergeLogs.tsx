import { localDate, type Log, type Photo, type Place, type PlaceId } from "../domain";
import { formatDate, formatTime } from "./format";
import { useLanguage, useWords } from "./language-context";
import { placeName, titleOf } from "./log-parts";
import { Dialog } from "./TripDialogs";

/** The bar over the timeline while logs are chosen (spec/features/timeline.md, "Choosing logs"). */
export function MergeBar({ count, line, reason, ready, canDelete, group, onClear, onMerge, onDelete, onCancel }: {
  count: number;
  /** What a drawn loop ticked, or why a tap after it did nothing; it comes first. */
  line: string | undefined;
  /** Unticks every log; offered once one is ticked. */
  onClear: (() => void) | undefined;
  /** "Group", or "Remove from group" when every ticked log is a stop of one group, as the screen words it. */
  group: { label: string; ready: boolean; /** Why it waits, when that needs saying. */ reason?: string | undefined; onClick: () => void };
  /** Why "Merge N logs" waits; none when it does not. */
  reason: string | undefined;
  ready: boolean;
  /** At least one log is ticked and the trip has no work running. */
  canDelete: boolean;
  onMerge: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const words = useWords();
  return (
    <div className="merge-bar">
      {(line !== undefined || onClear) && (
        <div className="merge-line">
          <p className="merge-reason" role="status">{line}</p>
          {onClear && <button type="button" className="link-button" onClick={onClear}>{words.choosing.clear}</button>}
        </div>
      )}
      {reason !== undefined && <p className="merge-reason">{reason}</p>}
      {group.reason !== undefined && <p className="merge-reason">{group.reason}</p>}
      {/* The buttons sit in the bar itself, so what holds Cancel and Merge holds the lines too. */}
      <button type="button" className="secondary" onClick={onCancel}>{words.form.cancel}</button>
      <button type="button" className="secondary danger-outline" disabled={!canDelete} onClick={onDelete}>{words.form.delete}</button>
      <button type="button" className="secondary" disabled={!group.ready} onClick={group.onClick}>{group.label}</button>
      <button type="button" className="primary" disabled={!ready} onClick={onMerge}>{words.choosing.merge(count)}</button>
    </div>
  );
}

/**
 * The line and Done shown while drawing around places: in the bar's place on a phone, at the top of
 * the map on a desktop (spec/features/timeline.md, "Drawing around places", "While drawing").
 */
export function DrawBar({ className, hint, onDone }: { className: string; hint: string; onDone: () => void }) {
  const words = useWords();
  return (
    <div className={className}>
      <p className="merge-reason" role="status">{hint}</p>
      <button type="button" className="secondary" onClick={onDone}>{words.choosing.done}</button>
    </div>
  );
}

/** The confirmation of deleting logs (spec/features/timeline.md, "Deleting logs", "Confirming"). Cancel waits while the save runs. */
export function DeleteConfirm({ question, photos, saving, working, onDelete, onCancel }: {
  question: string;
  /** Whether the logs hold photos, which the dialog says go too. */
  photos: boolean;
  saving: boolean;
  /** The trip has other work running: Delete waits. */
  working: boolean;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const words = useWords();
  return (
    <Dialog
      title={question}
      onClose={() => { if (!saving) onCancel(); }}
      actions={
        <>
          <button type="button" className="secondary" autoFocus disabled={saving} onClick={onCancel}>{words.form.cancel}</button>
          <button type="button" className="primary danger" disabled={saving || working} onClick={onDelete}>{words.form.delete}</button>
        </>
      }
    >
      {photos && <p>{words.deleteLogs.photosGo}</p>}
    </Dialog>
  );
}

/**
 * The confirmation that shows the log the merge will make: its place, day and time, its photos and
 * its description, after asking which place and time to keep. Cancel waits while the save runs.
 */
export function MergeConfirm({ count, log, place, photos, choices, keep, onKeep, times, time, onTime, nameGoes, apart, saving, working, onMerge, onCancel }: {
  count: number;
  log: Log;
  place: Place | undefined;
  photos: readonly Photo[];
  /** The places the chosen logs are at, the default first; the choice shows only when there are several. */
  choices: readonly { place: Place; photos: number; /** "09:30", the time of its first chosen log. */ from: string }[];
  keep: PlaceId | undefined;
  onKeep: (id: PlaceId) => void;
  /** The times the merged log can keep, in time order; the choice shows only when there are several. */
  times: readonly { instant: number; label: string }[];
  time: number | undefined;
  onTime: (instant: number) => void;
  /** The line naming the places' names a merge loses, when the place kept has none. */
  nameGoes: string | undefined;
  /** How far apart the farthest two places are, when far. */
  apart: string | undefined;
  saving: boolean;
  /** The trip has other work running: Merge waits. */
  working: boolean;
  onMerge: () => void;
  onCancel: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const estimated = photos.filter((p) => p.estimated !== undefined).length;
  return (
    <Dialog
      title={words.mergeConfirm.title(count)}
      onClose={() => { if (!saving) onCancel(); }}
      actions={
        <>
          <button type="button" className="secondary" autoFocus disabled={saving} onClick={onCancel}>{words.form.cancel}</button>
          <button type="button" className="primary" disabled={saving || working} onClick={onMerge}>{words.mergeConfirm.merge}</button>
        </>
      }
    >
      {choices.length > 1 && (
        <fieldset className="merge-places" disabled={saving}>
          <legend>{words.mergeConfirm.keepPlace}</legend>
          {choices.map((c) => (
            <label key={c.place.id} className="merge-place">
              <input type="radio" name="merge-place" checked={c.place.id === keep} onChange={() => { onKeep(c.place.id); }} />
              {words.mergeConfirm.placeChoice(placeName(c.place, language), c.photos, c.from)}
            </label>
          ))}
        </fieldset>
      )}
      {times.length > 1 && (
        <fieldset className="merge-places" disabled={saving}>
          <legend>{words.mergeConfirm.keepTime}</legend>
          {times.map((t) => (
            <label key={t.instant} className="merge-place">
              <input type="radio" name="merge-time" checked={t.instant === time} onChange={() => { onTime(t.instant); }} />
              {t.label}
            </label>
          ))}
        </fieldset>
      )}
      {apart !== undefined && <p className="merge-note">{apart}</p>}
      {nameGoes !== undefined && <p className="merge-note">{nameGoes}</p>}
      <div className="merge-result">
        <strong>{titleOf(log, place, language)}</strong>
        <span>
          {`${formatDate(language, localDate(log.time))} · ${formatTime(language, { time: log.time })}`}
          {log.timeSetByUser === true && <span className="set-by-you">{words.card.setByYou}</span>}
        </span>
        <span>{`${words.counts.photos(photos.length)}${estimated > 0 ? ` · ${words.mergeConfirm.estimated(estimated)}` : ""}`}</span>
        {log.description !== undefined && <p className="merge-description">{log.description}</p>}
      </div>
    </Dialog>
  );
}
