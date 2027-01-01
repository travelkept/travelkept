import { useEffect, useId } from "react";
import type { PhotoId } from "../domain";
import { useWords } from "./language-context";
import { usePreferredPhotos } from "./preferred-photos";
import type { ShownPhoto } from "./shown-photos";

/** Whether "Change cover" is offered over a large photo: not at all, waiting, or ready. */
export type CoverState = "none" | "wait" | "ready";

/**
 * The button over the top right of a log's or an open group's large photo
 * (spec/features/timeline.md, "A log's own cover"). It is given itself, so focus can go back to it.
 */
export function ChangeCover({ state, onOpen }: { state: CoverState; onOpen: (button: HTMLElement) => void }) {
  const words = useWords();
  if (state === "none") return null;
  return (
    <button type="button" className="change-cover" disabled={state === "wait"} onClick={(e) => { onOpen(e.currentTarget); }}>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01" /></svg>
      {words.cover.change}
    </button>
  );
}

/** What the picker offers for one log or group. */
export interface CoverChoices {
  /** The log's title or the group's name. */
  name: string;
  photos: readonly ShownPhoto[];
  /** Each photo's tile's name, by its index. */
  label: (index: number) => string;
  /** The photo the rule picks. */
  automatic: ShownPhoto | undefined;
  /** The user's choice, none for the rule's. */
  chosen: PhotoId | undefined;
}

function Tile({ photo, label, pressed, waiting, caption, onPick }: {
  photo: ShownPhoto | undefined;
  label: string;
  pressed: boolean;
  waiting: boolean;
  caption?: string;
  onPick: () => void;
}) {
  const words = useWords();
  return (
    <button type="button" className="cover-tile" aria-label={label} aria-pressed={pressed} disabled={waiting} onClick={onPick}>
      {/* No text alternative: the button is named, and the large photo keeps that name to itself. */}
      {photo?.url
        ? <img src={photo.url} alt="" decoding="async" />
        : photo?.loading !== true && <span className="photo-missing">{words.photo.notLoaded}</span>}
      {caption !== undefined && <span className="cover-caption">{caption}</span>}
      {pressed && (
        <span className="cover-tick">
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
        </span>
      )}
    </button>
  );
}

/**
 * The cover picker: a sheet from the bottom on a phone, a dialog on a desktop
 * (spec/features/timeline.md, "A log's own cover"). A tile chooses at once; no photo means the rule.
 */
export function CoverPicker({ choices, waiting, onPick, onClose }: {
  choices: CoverChoices;
  /** The trip has work running or a log is being edited. */
  waiting: boolean;
  onPick: (photo: PhotoId | undefined) => void;
  onClose: () => void;
}) {
  const { name, photos, label, automatic, chosen } = choices;
  const titleId = useId();
  const words = useWords();
  usePreferredPhotos(name, () => photos.map((p) => p.id));
  // Heard first and stopped, so Escape does not also close the sheet under the picker.
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", close, true);
    return () => { window.removeEventListener("keydown", close, true); };
  }, [onClose]);

  return (
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="summary cover-picker" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <h2 id={titleId}>{words.cover.change}</h2>
            <p className="summary-aside">{name}</p>
          </div>
          <button type="button" className="close" autoFocus onClick={onClose}>{words.photo.viewerClose}</button>
        </div>
        <div className="cover-tiles">
          <Tile photo={automatic} label={words.cover.automatic} caption={words.cover.automatic} pressed={chosen === undefined} waiting={waiting} onPick={() => { onPick(undefined); }} />
          {photos.map((p, i) => <Tile key={p.id} photo={p} label={label(i)} pressed={p.id === chosen} waiting={waiting} onPick={() => { onPick(p.id); }} />)}
        </div>
      </section>
    </div>
  );
}
