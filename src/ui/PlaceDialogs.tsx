import { useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LogId, Place, PlaceId } from "../domain";
import { plural } from "./format";
import { AreaNote, placeName } from "./log-parts";
import { Dialog } from "./TripDialogs";

// The steps that choose or name a place and move photos (spec/features/timeline.md, "Editing a
// log"; spec/features/map.md, "Editing a place"): a sheet from the bottom on a phone and a centred
// dialog on a desktop. They are placed on the page itself, not inside the sheet or card that opens
// them, so each is a dialog of its own.

const Over = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) =>
  createPortal(
    <Dialog title={title} onClose={onClose} actions={<button type="button" className="secondary" onClick={onClose}>Cancel</button>}>
      {children}
    </Dialog>,
    document.body,
  );

/**
 * "Choose a place": picking a point on the map where the map can be picked on, then the places the
 * trip has a log at, in the order given, the current one marked.
 */
export function ChoosePlace({ choices, current, onChoose, onPick, onClose }: {
  choices: { place: Place; logs: number }[];
  current: PlaceId | undefined;
  onChoose: (id: PlaceId) => void;
  /** Starts picking on the map; undefined where the map cannot be picked on. */
  onPick: (() => void) | undefined;
  onClose: () => void;
}) {
  return (
    <Over title="Choose a place" onClose={onClose}>
      <div className="choices">
        {onPick && <button type="button" className="choice dashed" onClick={onPick}>Pick a point on the map</button>}
        {choices.map(({ place, logs }) => {
          const isCurrent = place.id === current;
          return (
            <button key={place.id} type="button" className="choice" aria-current={isCurrent ? "true" : undefined} onClick={() => { onChoose(place.id); }}>
              <span className="choice-title">{placeName(place)}</span>{" "}
              <span className="choice-meta">{`${String(logs)} ${plural(logs, "log", "logs")}${isCurrent ? " · current" : ""}`}</span>
              <AreaNote place={place} />
            </button>
          );
        })}
      </div>
    </Over>
  );
}

/** A log photos can be moved into, as "Move photos to" lists it. */
export interface MoveTarget {
  id: LogId;
  title: string;
  date: string;
  times: string;
  photos: number;
}

/** "Move 2 photos to": a new log at the log's place, then the logs nearest in time. */
export function MovePhotos({ count, newAt, targets, onChoose, onClose }: {
  count: number;
  /** The name of the place a new log would be at; undefined for none. */
  newAt: string | undefined;
  targets: MoveTarget[];
  onChoose: (to: { kind: "new" } | { kind: "log"; id: LogId }) => void;
  onClose: () => void;
}) {
  return (
    <Over title={`Move ${String(count)} ${plural(count, "photo", "photos")} to`} onClose={onClose}>
      <div className="choices">
        <button type="button" className="choice dashed" onClick={() => { onChoose({ kind: "new" }); }}>
          {newAt === undefined ? "A new log with no place" : `A new log at ${newAt}`}
        </button>
        {targets.map((t) => (
          <button key={t.id} type="button" className="choice" onClick={() => { onChoose({ kind: "log", id: t.id }); }}>
            <span className="choice-title">{t.title}</span>{" "}
            <span className="choice-meta">{`${t.date} · ${t.times}${t.photos > 0 ? ` · ${String(t.photos)} ${plural(t.photos, "photo", "photos")}` : ""}`}</span>
          </button>
        ))}
      </div>
    </Over>
  );
}

/**
 * The rename step (spec/features/map.md, "Editing a place"): a name, which may be empty to leave the
 * place unnamed, and how many logs it will be renamed in.
 */
export function RenamePlace({ name, logs, onRename, onClose }: {
  /** The name now, empty for a place with none. */
  name: string;
  logs: number;
  onRename: (name: string | undefined) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(name);
  const fieldId = useId();
  const rename = () => { onRename(text.trim() || undefined); };
  return createPortal(
    <Dialog
      title="Rename place"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="primary" onClick={rename}>Rename</button>
        </>
      }
    >
      <div className="add-place-row">
        <label htmlFor={fieldId}>Name</label>
        <input
          id={fieldId}
          value={text}
          autoFocus
          placeholder="Unnamed, shown by its coordinates"
          onChange={(e) => { setText(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") rename(); }}
        />
      </div>
      <p className="summary-aside">{`Renames it in ${String(logs)} ${plural(logs, "log", "logs")}.`}</p>
    </Dialog>,
    document.body,
  );
}
