import { useEffect, useId, useState } from "react";
import { placeChoices, type PhotoId, type TripContents } from "../domain";
import { draftPlace, followingPhotos, photosLeft, timeIsSet, withPlace, withTimeInputs, type Draft } from "./edit-draft";
import { formatTime } from "./format";
import type { Card } from "./log-parts";
import { ChoosePlace, MovePhotos, RenamePlace, type MoveTarget } from "./PlaceDialogs";

type Dialogs = "place" | "rename" | "move" | undefined;

/**
 * The one form a log is edited in (spec/features/timeline.md, "Editing a log"): time, place,
 * description and photos. It holds nothing of its own that matters: the draft is the screen's, so
 * the form can move between a phone's sheet and a desktop's card with its values kept.
 */
export function LogEditForm({ card, contents, draft, update, picking, onPick, moveTargets, actions, onCancel }: {
  card: Card;
  contents: TripContents;
  draft: Draft;
  update: (change: (draft: Draft) => Draft) => void;
  /** A point is being picked for this form, so Escape is the pick's. */
  picking: boolean;
  /** Starts picking a point on the map; undefined where the map cannot be picked on. */
  onPick: (() => void) | undefined;
  /** Logs photos may move into, nearest in time first. */
  moveTargets: MoveTarget[];
  /** The card's own Cancel and Save; the phone's sheet has them in its head. */
  actions: { saving: boolean; canSave: boolean; onSave: () => void } | undefined;
  onCancel: () => void;
}) {
  const log = card.entry.log;
  const [dialog, setDialog] = useState<Dialogs>();
  const [selected, setSelected] = useState<ReadonlySet<PhotoId>>(new Set());
  const [dateId, timeId, descriptionId] = [useId(), useId(), useId()];

  // Escape closes the form's own dialog first, which closes itself; with none open it cancels.
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => { if (e.key === "Escape" && dialog === undefined && !picking && !actions?.saving) onCancel(); };
    document.addEventListener("keydown", cancel);
    return () => { document.removeEventListener("keydown", cancel); };
  }, [dialog, picking, actions?.saving, onCancel]);

  const place = draftPlace(draft, log, contents);
  const left = photosLeft(card.photos, draft);
  const hasPhotos = card.photos.length > 0;
  const allSelected = selected.size > 0 && selected.size >= left.length;
  const isSet = timeIsSet(draft, log);

  const toggle = (id: PhotoId) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  return (
    <div className="edit-form">
      <div className="field">
        <div className="when-inputs">
          <div>
            <label className="field-label" htmlFor={dateId}>Date</label>
            <input id={dateId} type="date" value={draft.date} onChange={(e) => { const date = e.target.value; update((d) => withTimeInputs(d, log, date, d.time)); }} />
          </div>
          <div>
            <label className="field-label" htmlFor={timeId}>Time</label>
            <input id={timeId} type="time" value={draft.time} onChange={(e) => { const time = e.target.value; update((d) => withTimeInputs(d, log, d.date, time)); }} />
          </div>
        </div>
        {hasPhotos && (
          <p className="field-note">
            {isSet ? "Set by you. It is kept when later imports add photos." : "Follows the first photo until you set it."}
            {isSet && (
              <>
                {" "}
                <button type="button" className="link-button" onClick={() => { update((d) => followingPhotos(d, log, left)); }}>Use the first photo's time</button>
              </>
            )}
          </p>
        )}
      </div>

      <div className="field">
        <span className="field-label">Place</span>
        <button type="button" className="place-button" onClick={() => { setDialog("place"); }}>
          <span className="place-name">{place.name ?? "No place"}</span>{" "}
          <span className="place-change">Change</span>
        </button>
        {place.name !== undefined && (
          <p className="field-note">
            <button type="button" className="link-button" onClick={() => { setDialog("rename"); }}>{`Rename ${place.name}`}</button>
            {" (renames it in every log there)"}
          </p>
        )}
      </div>

      <div className="field">
        <label className="field-label" htmlFor={descriptionId}>Description</label>
        <textarea id={descriptionId} rows={3} value={draft.description} onChange={(e) => { const description = e.target.value; update((d) => ({ ...d, description })); }} />
      </div>

      {hasPhotos && (
        <div className="field">
          <span className="field-label">Photos</span>
          <div className="pick-photos">
            {card.photos.map((p, i) => {
              if (!left.includes(p)) return null;
              const on = selected.has(p.id);
              const time = formatTime(p);
              return (
                <div key={p.id} className="pick-photo">
                  <button
                    type="button"
                    className={on ? "pick-thumb on" : "pick-thumb"}
                    style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                    aria-pressed={on}
                    aria-label={`Select photo ${String(i + 1)}, ${time}${p.estimated !== undefined ? ", estimated" : ""}`}
                    onClick={() => { toggle(p.id); }}
                  >
                    {on && <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                  </button>
                  <span className="pick-time">{time}</span>
                </div>
              );
            })}
          </div>
          {selected.size > 0 && (
            <button type="button" className="secondary move-button" disabled={allSelected} onClick={() => { setDialog("move"); }}>{`Move ${String(selected.size)} to…`}</button>
          )}
          {allSelected && <p className="field-note">A log keeps at least one photo.</p>}
        </div>
      )}

      {actions && (
        <div className="summary-actions form-actions">
          <button type="button" className="secondary" disabled={actions.saving} onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={!actions.canSave} onClick={actions.onSave}>Save</button>
        </div>
      )}

      {dialog === "place" && (
        <ChoosePlace
          choices={placeChoices(contents, log.id)}
          current={place.id}
          onChoose={(id) => {
            update((d) => withPlace(d, id === log.placeId ? { kind: "kept" } : { kind: "existing", id }));
            setDialog(undefined);
          }}
          onPick={onPick && (() => { setDialog(undefined); onPick(); })}
          onClose={() => { setDialog(undefined); }}
        />
      )}
      {dialog === "rename" && (
        <RenamePlace
          name={place.own ?? ""}
          logs={place.logs}
          onRename={(name) => {
            update((d) => ({ ...d, placeName: { name } }));
            setDialog(undefined);
          }}
          onClose={() => { setDialog(undefined); }}
        />
      )}
      {dialog === "move" && (
        <MovePhotos
          count={selected.size}
          newAt={place.name}
          targets={moveTargets}
          onChoose={(to) => {
            const photoIds = card.photos.filter((p) => selected.has(p.id)).map((p) => p.id);
            update((d) => ({ ...d, moves: [...d.moves, { photoIds, to }] }));
            setSelected(new Set());
            setDialog(undefined);
          }}
          onClose={() => { setDialog(undefined); }}
        />
      )}
    </div>
  );
}
