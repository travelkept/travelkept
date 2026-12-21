import type { Place } from "../domain";
import { CandidateChips } from "./CandidateChips";
import type { LookupStatus } from "./lookup-schedule";
import { nameStateWords } from "./name-state";
import { OpenInMaps } from "./OpenInMaps";

export interface TodoBoxProps {
  place: Place;
  lookup: LookupStatus;
  /** The trip page's to-do count. */
  count: number;
  /** The trip has work running: the candidates and "Look up again" wait. */
  working: boolean;
  /** The form is saving: "See all to do" waits. */
  saving: boolean;
  /** Whether the list's own "Look up again" would be offered, and this place has no candidates. */
  canLookUpAgain: boolean;
  onName: (providerId: string) => void;
  onLookUp: () => void;
  /** Says the place needs no name. */
  onNoNameNeeded: () => void;
  /** Puts a place marked "No name needed" back on the list. */
  onUndoNoName: () => void;
  onSeeAll: () => void;
}

/**
 * Where a log's place stands on the to-do list, in the log's edit form, so the place can be named
 * from the log (spec/features/timeline.md, "Editing a log", "To do"): the row's words, its
 * candidates, "Look up again", "Open in maps" and "No name needed", and the way to the whole list.
 * No "Type a name": the form's Rename does that. A place marked "No name needed" shows only that
 * and its "Undo".
 */
export function TodoBox({ place, lookup, count, working, saving, canLookUpAgain, onName, onLookUp, onNoNameNeeded, onUndoNoName, onSeeAll }: TodoBoxProps) {
  const marked = place.noNameNeeded === true;
  return (
    <section className="todo-box" aria-label="To do">
      <span className="todo-box-title" aria-hidden="true">To do</span>
      {marked ? (
        <p className="todo-box-state">
          {"No name needed · "}
          <button type="button" className="link-button" disabled={working} onClick={onUndoNoName}>Undo</button>
        </p>
      ) : (
        <>
          <p className="todo-box-state">{nameStateWords(place, lookup)}</p>
          <div className="todo-actions">
            <CandidateChips candidates={place.candidates ?? []} disabled={working} onChoose={onName} />
            {canLookUpAgain && <button type="button" className="secondary" disabled={working} onClick={onLookUp}>Look up again</button>}
            <OpenInMaps point={place} className="secondary" />
            <button type="button" className="link-button" disabled={working} onClick={onNoNameNeeded}>No name needed</button>
          </div>
        </>
      )}
      <button type="button" className="secondary todo-box-all" disabled={saving} onClick={onSeeAll}>{`See all to do (${String(count)})`}</button>
    </section>
  );
}
