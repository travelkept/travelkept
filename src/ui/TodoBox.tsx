import type { Place } from "../domain";
import { coordinates } from "./edit-draft";
import { useLanguage, useWords } from "./language-context";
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
  /** How many logs naming the place here names. */
  logs: number;
  /** The "Type a name" input's text, which the form's draft keeps. */
  text: string;
  onText: (text: string) => void;
  /** OK, or Enter: names the place in the form. */
  onOk: () => void;
  onName: (providerId: string) => void;
  onLookUp: () => void;
  /** Says the place needs no name. */
  onNoNameNeeded: () => void;
  /** Puts a place marked "No name needed" back on the list. */
  onUndoNoName: () => void;
  onSeeAll: () => void;
}

/**
 * Where a log's place stands on the to-do list, shown in the log's edit form in place of the place
 * field, so the place can be named from the log (spec/features/timeline.md, "Editing a log",
 * "To do"): the row's words and candidates, "Type a name", a row of smaller buttons ("Open in
 * maps", "Look up again", "No name needed"), and the way to the whole list. A place marked "No
 * name needed" keeps "Type a name", and its row holds only that mark and its "Undo".
 */
export function TodoBox({ place, lookup, count, working, saving, canLookUpAgain, logs, text, onText, onOk, onName, onLookUp, onNoNameNeeded, onUndoNoName, onSeeAll }: TodoBoxProps) {
  const language = useLanguage();
  const words = useWords().todo;
  const blank = text.trim() === "";
  const marked = place.noNameNeeded === true;
  return (
    <section className="todo-box" aria-label={words.title}>
      <span className="todo-box-title">{words.nameThisPlace(coordinates(place.lat, place.lng))}</span>
      {!marked && (
        <>
          <p className="todo-box-state">{nameStateWords(language, place, lookup)}</p>
          <div className="todo-actions">
            <CandidateChips candidates={place.candidates ?? []} disabled={working} onChoose={onName} />
          </div>
        </>
      )}
      <div className="place-name-row">
        <input type="text" aria-label={words.typeName} value={text} placeholder={words.typeName} onChange={(e) => { onText(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter" && !blank) onOk(); }} />
        <button type="button" className="primary" disabled={blank} onClick={onOk}>{words.ok}</button>
      </div>
      <p className="todo-box-hint">{words.namesEveryLog(logs)}</p>
      <div className="todo-actions todo-box-small">
        {marked ? (
          <p className="todo-box-state">
            {`${words.noNameNeeded} · `}
            <button type="button" className="link-button" disabled={working} onClick={onUndoNoName}>{words.undo}</button>
          </p>
        ) : (
          <>
            <OpenInMaps point={place} className="secondary" />
            {canLookUpAgain && <button type="button" className="secondary" disabled={working} onClick={onLookUp}>{words.lookUpAgain}</button>}
            <button type="button" className="secondary" disabled={working} onClick={onNoNameNeeded}>{words.noNameNeeded}</button>
          </>
        )}
      </div>
      <button type="button" className="link-button todo-box-all" disabled={saving} onClick={onSeeAll}>{words.seeAll(count)}</button>
    </section>
  );
}
