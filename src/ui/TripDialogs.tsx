import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { tripSummary, type TripSummary } from "../domain";
import type { ReadArchive } from "../storage";
import { formatTripSpan } from "./format";
import { useLanguage, useWords } from "./language-context";
import { brands } from "./words";

/** A sheet from the bottom on a phone and a box in the middle on a desktop, as the import summary is. */
export function Dialog({ title, description, className, children, actions, alone = false, onClose }: {
  title: string;
  /** A line under the title that also describes the dialog. */
  description?: string;
  className?: string;
  children?: ReactNode;
  actions: ReactNode;
  /**
   * For a dialog that can open over a form or a selection: a tap outside closes it, and its Escape
   * closes it and nothing under it.
   */
  alone?: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  // A drag that starts inside and ends outside is no tap outside.
  const pressedOutside = useRef(false);

  useEffect(() => {
    const close = (e: Event) => {
      if (!(e instanceof KeyboardEvent) || e.key !== "Escape") return;
      // Ahead of the listeners of what is under the dialog, as an open menu's Escape is.
      if (alone) e.stopImmediatePropagation();
      onClose();
    };
    const target: EventTarget = alone ? window : document;
    target.addEventListener("keydown", close, alone);
    return () => { target.removeEventListener("keydown", close, alone); };
  }, [alone, onClose]);

  return (
    <div
      className="scrim"
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (alone && pressedOutside.current && e.target === e.currentTarget) onClose(); }}
    >
      <section className={className ? `summary ${className}` : "summary"} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description === undefined ? undefined : descriptionId}>
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id={titleId}>{title}</h2>
        {description !== undefined && <p id={descriptionId} className="summary-aside dialog-description">{description}</p>}
        {children}
        <div className="summary-actions">{actions}</div>
      </section>
    </div>
  );
}

/**
 * The confirm before deleting a trip (spec/features/trips.md, "Deleting a trip"). `name` is absent
 * for a trip that cannot be read. "Export first" exports and leaves the confirm open.
 */
export function DeleteTripDialog({ name, synced, from, busy, onExport, onDelete, onCancel }: {
  name: string | undefined;
  /** The device has synced, so the delete reaches Drive and the other devices. */
  synced: boolean;
  /** Another account whose Drive has the trip, which the delete reaches at its next sign-in. */
  from: string | undefined;
  /** The trip has work running, an export included, so it cannot be deleted yet. */
  busy: boolean;
  onExport: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const words = useWords();
  const { tripDialogs, form } = words;
  const binned = from !== undefined
    ? tripDialogs.binnedFrom(from, brands.google)
    : synced ? tripDialogs.binnedEverywhere(brands.google) : tripDialogs.binnedHere;
  return (
    <Dialog
      title={name === undefined ? tripDialogs.deleteUnnamed : tripDialogs.deleteNamed(name)}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>{form.cancel}</button>
          <button type="button" className="secondary" disabled={busy} onClick={onExport}>{tripDialogs.exportFirst}</button>
          <button type="button" className="primary danger" disabled={busy} onClick={onDelete}>{form.delete}</button>
        </>
      }
    >
      <p className="summary-aside">{binned}</p>
    </Dialog>
  );
}

/**
 * The confirm before "Delete now" in Recently deleted (spec/features/trips.md, "Deleting a trip").
 * `name` is absent for a trip that cannot be read.
 */
export function DeleteForGoodDialog({ name, synced, from, kept, busy, onDelete, onCancel }: {
  name: string | undefined;
  /** The trip is in Drive, so the removal reaches it and the other devices. */
  synced: boolean;
  /** Another account whose Drive has the trip, which the removal reaches at its next sign-in. */
  from: string | undefined;
  /** A location history is kept for the trip, which goes with it. */
  kept: boolean;
  /** The trip has work running. */
  busy: boolean;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const { tripDialogs, form } = useWords();
  const removed = from !== undefined
    ? tripDialogs.removedFrom(from, brands.google)
    : synced ? tripDialogs.removedEverywhere(brands.google) : tripDialogs.removedHere;
  return (
    <Dialog
      title={name === undefined ? tripDialogs.forGoodUnnamed : tripDialogs.forGoodNamed(name)}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>{form.cancel}</button>
          <button type="button" className="primary danger" disabled={busy} onClick={onDelete}>{tripDialogs.deleteNow}</button>
        </>
      }
    >
      <p className="summary-aside">
        {`${removed}${kept ? tripDialogs.historyGoesToo : ""}`}
      </p>
    </Dialog>
  );
}

/**
 * Renaming a trip (spec/features/trips.md, "Renaming a trip"): the name prefilled and selected, so
 * typing replaces it. Save, and Enter, wait for a name that leaves something and for work running.
 */
export function RenameTripDialog({ name, busy, onSave, onCancel }: {
  name: string;
  /** The trip has work running, so it cannot be renamed yet. */
  busy: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const words = useWords();
  const [text, setText] = useState(name);
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const canSave = text.trim() !== "" && !busy;
  const save = () => { if (canSave) onSave(text); };

  useEffect(() => {
    field.current?.select();
  }, []);

  return createPortal(
    <Dialog
      title={words.trip.rename}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>{words.form.cancel}</button>
          <button type="button" className="primary" disabled={!canSave} onClick={save}>{words.form.save}</button>
        </>
      }
    >
      <div className="add-place-row">
        <label htmlFor={fieldId}>{words.form.name}</label>
        <input
          ref={field}
          id={fieldId}
          value={text}
          autoFocus
          onChange={(e) => { setText(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        />
      </div>
    </Dialog>,
    document.body,
  );
}

/** One version of a trip, as the choice shows it side by side with the other. */
function Version({ label, summary, problem }: { label: string; summary?: TripSummary | undefined; problem?: string | undefined }) {
  const words = useWords();
  const language = useLanguage();
  return (
    <div className="version">
      <span className="version-label">{label}</span>
      {summary && (
        <>
          <span className="summary-title">{summary.name}</span>
          <span className="summary-detail">{summary.firstDay !== undefined && summary.lastDay !== undefined ? formatTripSpan(language, summary.firstDay, summary.lastDay) : words.list.noLogs}</span>
          <span className="summary-detail">{words.counts.photos(summary.photoCount)}</span>
          <span className="summary-detail">{words.counts.logs(summary.logCount)}</span>
        </>
      )}
      {problem !== undefined && <span className="summary-detail">{problem}</span>}
    </div>
  );
}

/**
 * Importing a trip the device already holds (spec/features/trips.md, "Exporting a trip"): both
 * versions, then Replace (after a confirm), Keep both, or Cancel. A device version from a newer app
 * cannot be replaced, since the app never rewrites a file it cannot read, and one with work running
 * is not replaced until that work ends.
 */
export function SameTripChoice({ read, busy, onReplace, onKeepBoth, onCancel }: {
  read: ReadArchive & { existing: "readable" | "broken" | "newer-version" };
  /** The device's version has photos, an export or an import being processed. */
  busy: boolean;
  onReplace: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}) {
  const { tripDialogs, form } = useWords();
  const [confirming, setConfirming] = useState(false);
  const device = read.existing === "readable" ? read.existingSummary : undefined;

  if (confirming) {
    return (
      <Dialog
        title={tripDialogs.replaceTitle}
        onClose={() => { setConfirming(false); }}
        actions={
          <>
            <button type="button" className="secondary" onClick={() => { setConfirming(false); }}>{form.cancel}</button>
            <button type="button" className="primary danger" disabled={busy} onClick={onReplace}>{tripDialogs.replace}</button>
          </>
        }
      >
        <p className="summary-aside">
          {device ? tripDialogs.replaceNamedText(device.name) : tripDialogs.replaceText}
        </p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={tripDialogs.sameTitle}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>{form.cancel}</button>
          <button type="button" className="secondary" onClick={onKeepBoth}>{tripDialogs.keepBoth}</button>
          {read.existing !== "newer-version" && !busy && <button type="button" className="primary" onClick={() => { setConfirming(true); }}>{tripDialogs.replace}</button>}
        </>
      }
    >
      <p className="summary-aside">{tripDialogs.sameText}</p>
      <div className="versions">
        <Version
          label={tripDialogs.onDevice}
          summary={device}
          problem={{ readable: undefined, broken: tripDialogs.unreadableVersion, "newer-version": tripDialogs.newerVersion }[read.existing]}
        />
        <Version label={tripDialogs.inZip} summary={tripSummary(read.contents)} />
      </div>
      {busy && read.existing !== "newer-version" && (
        <p className="summary-note">{tripDialogs.stillWorking}</p>
      )}
      {read.existing === "newer-version" && (
        <p className="summary-note">{tripDialogs.newerNote}</p>
      )}
    </Dialog>
  );
}
