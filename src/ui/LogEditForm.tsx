import { useId, useLayoutEffect, useRef, useState } from "react";
import { photoOf, placeChoices, timeline, type PhotoId, type PlaceChoice, type PoiCandidate, type TripContents } from "../domain";
import type { ReadPhoto } from "../providers";
import { addedLine } from "./added-lines";
import { draftPlace, draftPlaceholder, followingPhotos, photosKept, photosLeft, searchedChoice, searchedNewPlace, timeIsSet, withAdded, withCandidate, withPlace, withRenameApplied, withRenameOpen, withRemoval, withTimeInputs, type AddedPhoto, type Draft, type RejectedFile } from "./edit-draft";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { removeNote } from "./delete-words";
import { formatTime } from "./format";
import { useLanguage, useWords } from "./language-context";
import type { Card } from "./log-parts";
import { NearbyPlaces } from "./NearbyPlaces";
import { ChoosePlace, MovePhotos, type MoveTarget, type PlaceSearching } from "./PlaceDialogs";
import { TodoBox, type TodoBoxProps } from "./TodoBox";
import { currentWords } from "./current-words";

type Dialogs = "place" | "move" | "move-place" | undefined;

/**
 * The one form a log is edited in (spec/features/timeline.md, "Editing a log"): time, place,
 * description and photos. It holds nothing of its own that matters: the draft is the screen's, so
 * the form can move between a phone's sheet and a desktop's card with its values kept.
 */
export function LogEditForm({ card, contents, draft, update, picking, asking, saving, onPick, moveTargets, reader, nearby, search, todoBox, merge, remove, actions, onEscape, onCancel }: {
  card: Card;
  contents: TripContents;
  draft: Draft;
  update: (change: (draft: Draft) => Draft) => void;
  /** A point is being picked for this form, so Escape is the pick's. */
  picking: boolean;
  /** "Discard your changes?" is open, which Escape answers. */
  asking: boolean;
  /** A save is running, at either size, so Escape waits as Cancel does. */
  saving: boolean;
  /**
   * Starts picking a point on the map, for the log's place or, given `use`, for what `use` makes of
   * the choice; undefined where the map cannot be picked on.
   */
  onPick: ((use?: (choice: PlaceChoice) => (draft: Draft) => Draft) => void) | undefined;
  /** Logs photos may move into, nearest in time first. */
  moveTargets: MoveTarget[];
  /** How files chosen for "Add photo" are read, and where one that cannot be is reported. */
  reader: { read: (file: File) => Promise<ReadPhoto>; makeUrl: (blob: Blob) => string; onError: (report: ErrorReport) => void };
  /** Asks the points-of-interest service what is near a point, for "Nearby places" under Rename's input. */
  nearby: (point: { lat: number; lng: number }, signal: AbortSignal) => Promise<PoiCandidate[]>;
  /** What "Choose a place"'s search field needs, besides the log it moves. */
  search: Omit<PlaceSearching, "log" | "onChoose">;
  /** The place's "To do" box under it; undefined for a log whose place is not waiting for a name (spec/features/timeline.md, "Editing a log"). */
  todoBox: Omit<TodoBoxProps, "logs" | "text" | "onText" | "onOk"> | undefined;
  /** "Merge with…" at the foot; undefined for a log that cannot be merged (spec/features/timeline.md, "Merging logs"). */
  merge: { waiting: boolean; changed: boolean; onMerge: () => void } | undefined;
  /** "Delete log" at the foot; undefined where deleting is not offered (the read-only view). */
  remove: { waiting: boolean; onDelete: () => void } | undefined;
  /** The card's own Cancel and Save; the phone's sheet has them in its head. */
  actions: { saving: boolean; canSave: boolean; onSave: () => void } | undefined;
  /** Escape with nothing of the form's own to close: the screen decides, since the back button asks before cancelling changes. */
  onEscape: () => void;
  onCancel: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const log = card.entry.log;
  const [dialog, setDialog] = useState<Dialogs>();
  const [selected, setSelected] = useState<ReadonlySet<PhotoId>>(new Set());
  const [titleId, dateId, timeId, descriptionId] = [useId(), useId(), useId(), useId()];
  const picker = useRef<HTMLInputElement>(null);
  const renaming = draft.renaming !== undefined;
  const placeLabelId = useId();
  /** The draft with the selected photos moving to `to` on Save. */
  const withMove = (to: Draft["moves"][number]["to"]) => {
    const photoIds = card.photos.filter((p) => selected.has(p.id)).map((p) => p.id);
    return (d: Draft): Draft => ({ ...d, moves: [...d.moves, { photoIds, to }] });
  };
  /** Moves the selected photos to a new log at `place`, and closes the dialog. */
  const toNewLogAt = (place: PlaceChoice) => {
    update(withMove({ kind: "new", place }));
    setSelected(new Set());
    setDialog(undefined);
  };

  // Escape closes the form's own dialog first, which closes itself, then Rename's open input,
  // dropping what was typed; with none open it cancels.
  // Listened for before the browser paints, so a back pressed as soon as the form shows, as when it
  // has just moved into a phone's sheet, finds it listening (spec/features/timeline.md, "Editing a log").
  useLayoutEffect(() => {
    const cancel = (e: KeyboardEvent) => { if (e.key !== "Escape" || dialog !== undefined || picking || asking || saving) return;
      if (renaming) update((d) => ({ ...d, renaming: undefined }));
      else onEscape();
    };
    document.addEventListener("keydown", cancel);
    return () => { document.removeEventListener("keydown", cancel); };
  }, [dialog, picking, asking, saving, renaming, update, onEscape]);

  const place = draftPlace(draft, log, contents);
  // `kept` are the photos still in the log once its moves are made, those marked to be removed
  // included; `left` are the ones the log will have, which Move and the time go by.
  const kept = photosKept(card.photos, draft);
  const left = photosLeft(card.photos, draft);
  const hasPhotos = card.photos.length > 0;
  const allSelected = selected.size > 0 && selected.size >= left.length;
  const isSet = timeIsSet(draft, log);

  // Each file is read as an import reads it; the draft keeps what came of it, so it survives the
  // form moving between a phone's sheet and a desktop's card.
  const addFiles = async (files: File[]) => {
    update((d) => ({ ...d, reading: d.reading + files.length }));
    for (const file of files) {
      const result = await readOne(file, reader);
      update((d) => {
        const done = { ...d, reading: d.reading - 1 };
        if (result.kind === "photo") return withAdded(done, log, contents, [result.photo]);
        return result.kind === "rejected" ? { ...done, rejected: [...done.rejected.filter((r) => r.name !== result.file.name), result.file] } : done;
      });
    }
  };
  const newPhotos = draft.added
    .filter((a) => a.fate.kind === "new" || a.fate.kind === "moves")
    // A photo moving in keeps the time the trip has for it, which is what its tile shows.
    .map((a) => ({ a, time: (a.fate.kind === "moves" ? contents.photos.find((p) => p.contentHash === a.reading.contentHash)?.time : undefined) ?? photoOf(a.reading, contents.trip, log.id).time }))
    .sort((x, y) => x.time.instant - y.time.instant);
  const where = place.name;
  const days = timeline(contents.logs);

  const toggle = (id: PhotoId) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };
  // Marking a selected photo unselects it, since a removed photo cannot be moved.
  const mark = (id: PhotoId, on: boolean) => {
    update((d) => withRemoval(d, id, on));
    if (on && selected.has(id)) toggle(id);
  };
  const adding = draft.added.filter((a) => a.fate.kind === "new" || a.fate.kind === "moves").length;
  const removing = removeNote(draft.removed.length, kept.length, adding, language);

  return (
    <div className="edit-form">
      <div className="field">
        <label className="field-label" htmlFor={titleId}>{words.edit.title}</label>
        <input id={titleId} type="text" className="title-input" value={draft.title} placeholder={draftPlaceholder(draft, log, contents, language)} onChange={(e) => { const title = e.target.value; update((d) => ({ ...d, title })); }} />
        <p className="field-note">{words.edit.titleNote}</p>
      </div>

      <div className="field">
        <div className="when-inputs">
          <div>
            <label className="field-label" htmlFor={dateId}>{words.form.date}</label>
            <input id={dateId} type="date" value={draft.date} onChange={(e) => { const date = e.target.value; update((d) => withTimeInputs(d, log, date, d.time)); }} />
          </div>
          <div>
            <label className="field-label" htmlFor={timeId}>{words.form.time}</label>
            <input id={timeId} type="time" value={draft.time} onChange={(e) => { const time = e.target.value; update((d) => withTimeInputs(d, log, d.date, time)); }} />
          </div>
        </div>
        {hasPhotos && (
          <p className="field-note">
            {isSet ? words.edit.timeSet : words.edit.timeFollows}
            {isSet && left.length > 0 && (
              <>
                {" "}
                <button type="button" className="link-button" onClick={() => { update((d) => followingPhotos(d, log, left)); }}>{words.edit.useFirstTime}</button>
              </>
            )}
          </p>
        )}
      </div>

      {todoBox ? (
        <div className="field">
          <TodoBox
            {...todoBox}
            logs={place.logs}
            text={draft.boxText}
            onText={(boxText) => { update((d) => ({ ...d, boxText })); }}
            onOk={() => { update((d) => ({ ...d, placeName: { name: d.boxText.trim() || undefined }, boxText: "" })); }}
          />
          <button type="button" className="link-button place-move-quiet" onClick={() => { setDialog("place"); }}>{words.edit.moveToAnother}</button>
        </div>
      ) : (
        <div className="field" role="group" aria-labelledby={placeLabelId}>
          <span className="field-label" id={placeLabelId}>{words.edit.place}</span>
          <div className="place-line">
            <span className="place-text">
              <span className="place-name">{place.name ?? place.toFind?.name ?? words.edit.noPlace}</span>
              {place.toFind && <span className="no-point">{words.card.noPoint}</span>}
            </span>
            {place.name !== undefined && (
              <button type="button" className="secondary place-action" onClick={() => { update((d) => withRenameOpen(d, place.own ?? "")); }}>{words.form.rename}</button>
            )}
            <button type="button" className="secondary place-action" onClick={() => { setDialog("place"); }}>{words.edit.move}</button>
          </div>
          {draft.renaming !== undefined && (
            <div className="place-rename">
              <div className="place-name-row">
                <input type="text" aria-label={words.form.name} autoFocus value={draft.renaming} placeholder={words.form.unnamed} onChange={(e) => { const renaming = e.target.value; update((d) => ({ ...d, renaming })); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); update(withRenameApplied); } }} />
                <button type="button" className="primary" onClick={() => { update(withRenameApplied); }}>{words.form.ok}</button>
              </div>
              <p className="field-note">{words.edit.renamesThere(place.logs)}</p>
              {place.point && (
                // A new one for another point, or once Save starts: what was found, or is on its way, is dropped.
                <NearbyPlaces
                  key={`${String(place.point.lat)},${String(place.point.lng)},${String(saving)}`}
                  point={place.point}
                  nearby={nearby}
                  onChoose={(candidate) => { update((d) => withCandidate(d, candidate)); }}
                />
              )}
            </div>
          )}
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor={descriptionId}>{words.edit.description}</label>
        <textarea id={descriptionId} rows={3} value={draft.description} onChange={(e) => { const description = e.target.value; update((d) => ({ ...d, description })); }} />
      </div>

      <div className="field">
        <div className="field-head">
          <span className="field-label">{words.edit.photos}</span>
          <button type="button" className="secondary add-photo" onClick={() => { picker.current?.click(); }}>{words.edit.addPhoto}</button>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              // Cleared so choosing the same files again still adds them.
              e.target.value = "";
              if (files.length > 0) void addFiles(files);
            }}
          />
        </div>
        {(hasPhotos || newPhotos.length > 0) && (
          <div className="pick-photos">
            {card.photos.map((p, i) => {
              if (!kept.includes(p)) return null;
              const on = selected.has(p.id);
              const time = formatTime(language, p);
              if (draft.removed.includes(p.id)) {
                return (
                  <div key={p.id} className="pick-photo">
                    <div className="pick-photo-box">
                      <img className="pick-thumb marked" src={p.url} alt="" />
                      <button type="button" className="undo-remove" aria-label={words.edit.undoRemoving(i + 1)} onClick={() => { mark(p.id, false); }}>{words.edit.undo}</button>
                    </div>
                    <span className="pick-time">{time}</span>
                  </div>
                );
              }
              return (
                <div key={p.id} className="pick-photo">
                  <div className="pick-photo-box">
                    <button
                      type="button"
                      className={on ? "pick-thumb on" : "pick-thumb"}
                      style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                      aria-pressed={on}
                      aria-label={(p.estimated !== undefined ? words.edit.selectEstimatedPhoto : words.edit.selectPhoto)(i + 1, time)}
                      onClick={() => { toggle(p.id); }}
                    >
                      {on && <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                    </button>
                    {/* After a move, the last photo left stays: a log keeps at least one photo. */}
                    <button type="button" className="remove-photo" aria-label={words.edit.removePhoto(i + 1)} disabled={draft.moves.length > 0 && left.length === 1} onClick={() => { mark(p.id, true); }}>×</button>
                  </div>
                  <span className="pick-time">{time}</span>
                </div>
              );
            })}
            {newPhotos.map(({ a, time }) => (
              <div key={a.reading.contentHash} className="pick-photo">
                <div className="pick-thumb new-photo" role="img" aria-label={words.edit.newPhoto(formatTime(language, { time }))} style={{ backgroundImage: `url("${a.url}")` }}>
                  <span className="new-mark">{words.edit.newMark}</span>
                </div>
                <span className="pick-time">{formatTime(language, { time })}</span>
              </div>
            ))}
          </div>
        )}
        {removing !== undefined && <p className="field-note">{removing}</p>}
        {(draft.added.length > 0 || draft.rejected.length > 0) && (
          <ul className="added-notes">
            {draft.added.map((a) => (
              <li key={a.reading.contentHash} className="field-note">{addedLine(a, where, contents, days, log.id, language)}</li>
            ))}
            {draft.rejected.map((r) => (
              <li key={r.name} className="field-note">{words.edit.cannotAdd(r.name, r.why.kind === "not-a-photo" ? words.edit.notAPhoto : words.edit.unsupported(r.why.format))}</li>
            ))}
          </ul>
        )}
        {hasPhotos && (
          <>
          {selected.size > 0 && (
            <button type="button" className="secondary move-button" disabled={allSelected} onClick={() => { setDialog("move"); }}>{words.edit.moveCount(selected.size)}</button>
          )}
          {allSelected && <p className="field-note">{words.edit.keepsAPhoto}</p>}
          </>
        )}
      </div>

      {merge && (
        <div className="field">
          <button type="button" className="secondary merge-with" disabled={merge.changed || merge.waiting} onClick={merge.onMerge}>{words.edit.mergeWith}</button>
          {merge.changed && <p className="field-note">{words.edit.saveFirst}</p>}
        </div>
      )}

      {remove && (
        <div className="field">
          <button type="button" className="link-button delete-log" disabled={remove.waiting || draft.reading > 0 || saving} onClick={remove.onDelete}>{words.edit.deleteLog}</button>
        </div>
      )}

      {actions && (
        <div className="summary-actions form-actions">
          <button type="button" className="secondary" disabled={actions.saving} onClick={onCancel}>{words.form.cancel}</button>
          <button type="button" className="primary" disabled={!actions.canSave} onClick={actions.onSave}>{words.form.save}</button>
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
          search={{
            ...search,
            log: log.id,
            onChoose: ({ candidate }) => {
              update((d) => withPlace(d, searchedChoice(contents, log, candidate)));
              setDialog(undefined);
            },
          }}
          onPick={onPick && (() => { setDialog(undefined); onPick(); })}
          onClose={() => { setDialog(undefined); }}
        />
      )}
      {dialog === "move" && (
        <MovePhotos
          count={selected.size}
          newAt={place.name ?? place.toFind?.name}
          targets={moveTargets}
          onChoose={(to) => {
            update(withMove(to));
            setSelected(new Set());
            setDialog(undefined);
          }}
          onAnother={() => { setDialog("move-place"); }}
          onClose={() => { setDialog(undefined); }}
        />
      )}
      {dialog === "move-place" && (
        // "A new log at another place…": the same "Choose a place", whose Cancel goes back to "Move to…".
        <ChoosePlace
          choices={placeChoices(contents, log.id)}
          current={undefined}
          search={{
            ...search,
            log: log.id,
            onChoose: ({ candidate }) => { toNewLogAt(searchedNewPlace(contents, candidate)); },
          }}
          onChoose={(id) => { toNewLogAt({ kind: "existing", id }); }}
          onPick={onPick && (() => {
            setDialog(undefined);
            const move = withMove;
            // The photos stay selected until a point is used, so a cancelled pick leaves the form as it was.
            onPick((choice) => {
              setSelected(new Set());
              return move({ kind: "new", place: choice });
            });
          })}
          onClose={() => { setDialog("move"); }}
        />
      )}
    </div>
  );
}

type Read = { kind: "photo"; photo: Omit<AddedPhoto, "fate"> } | { kind: "rejected"; file: RejectedFile } | { kind: "failed" };

/**
 * One chosen file, told apart as an import tells them apart: a photo, a file that is not one, one
 * in a format not supported yet, or one that cannot be read, which is shown as the error it is.
 */
async function readOne(file: File, reader: { read: (file: File) => Promise<ReadPhoto>; makeUrl: (blob: Blob) => string; onError: (report: ErrorReport) => void }): Promise<Read> {
  let read: ReadPhoto;
  try {
    read = await reader.read(file);
  } catch (e) {
    reader.onError(errorReport(currentWords().errors.readFile(file.name), e));
    return { kind: "failed" };
  }
  switch (read.kind) {
    case "not-a-photo":
      return { kind: "rejected", file: { name: file.name, why: { kind: "not-a-photo" } } };
    case "unsupported":
      return { kind: "rejected", file: { name: file.name, why: { kind: "unsupported", format: read.format } } };
    case "read":
      return { kind: "photo", photo: { name: file.name, reading: read.reading, pixels: read.pixels, url: reader.makeUrl(read.pixels) } };
  }
}
