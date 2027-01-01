import { useState } from "react";
import type { Log, PlaceId, PlaceToCheck } from "../domain";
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
  return (
    <Dialog
      title="Same place?"
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" autoFocus onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={working} onClick={() => { onConfirm(keep); }}>Same place</button>
        </>
      }
    >
      <fieldset className="merge-places">
        <legend>Keep which name?</legend>
        {pair.map((place) => (
          <label key={place.id} className="merge-place">
            <input type="radio" name="same-place" checked={place.id === keep} onChange={() => { setKeep(place.id); }} />
            {placeName(place)}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
