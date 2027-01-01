import { useState } from "react";
import type { Log, PlaceId, PlaceToCheck } from "../domain";
import { useLanguage, useWords } from "./language-context";
import { placeName } from "./log-parts";
import { earlierFirst } from "./place-pair";
import { Dialog } from "./TripDialogs";

/** "Same place?": which of the two places' names the joined place keeps, the earlier one chosen. */
export function SamePlaceDialog({ row, logs, working, onConfirm, onCancel }: {
  row: PlaceToCheck;
  logs: readonly Log[];
  /** The trip has work running: the join waits. */
  working: boolean;
  onConfirm: (keep: PlaceId) => void;
  onCancel: () => void;
}) {
  const pair = earlierFirst(row, logs);
  const [keep, setKeep] = useState(pair[0].id);
  const { samePlace: words } = useWords();
  const language = useLanguage();
  return (
    <Dialog
      title={words.title}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" autoFocus onClick={onCancel}>{words.cancel}</button>
          <button type="button" className="primary" disabled={working} onClick={() => { onConfirm(keep); }}>{words.confirm}</button>
        </>
      }
    >
      <fieldset className="merge-places">
        <legend>{words.keepWhich}</legend>
        {pair.map((place) => (
          <label key={place.id} className="merge-place">
            <input type="radio" name="same-place" checked={place.id === keep} onChange={() => { setKeep(place.id); }} />
            {placeName(place, language)}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
