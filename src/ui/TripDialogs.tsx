import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { missingFrom, tripSummary, type TripSummary } from "../domain";
import type { ReadArchive } from "../storage";
import { formatTripSpan, plural } from "./format";
import { replaceLosses } from "./share-words";

/** A sheet from the bottom on a phone and a box in the middle on a desktop, as the import summary is. */
export function Dialog({ title, children, actions, onClose }: { title: string; children?: ReactNode; actions: ReactNode; onClose: () => void }) {
  const titleId = useId();

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  return (
    <div className="scrim">
      <section className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id={titleId}>{title}</h2>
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
  const where = from !== undefined
    ? `on this device, and in ${from}'s Google Drive when you next sign in with it`
    : synced ? "on all your devices and in your Google Drive" : "on this device";
  return (
    <Dialog
      title={name === undefined ? "Delete this trip?" : `Delete ${name}?`}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="secondary" disabled={busy} onClick={onExport}>Export first</button>
          <button type="button" className="primary danger" disabled={busy} onClick={onDelete}>Delete</button>
        </>
      }
    >
      <p className="summary-aside">{`It moves to Recently deleted ${where}, where you can restore it for 30 days.`}</p>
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
  const reaches = from !== undefined
    ? `, and from ${from}'s Google Drive when you next sign in with it`
    : synced ? " and your Google Drive. Your other devices remove it at their next sync" : "";
  return (
    <Dialog
      title={name === undefined ? "Delete this trip for good?" : `Delete ${name} for good?`}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary danger" disabled={busy} onClick={onDelete}>Delete now</button>
        </>
      }
    >
      <p className="summary-aside">
        {`It is removed for good from this device${reaches}. This cannot be undone.${kept ? " The location history kept for it goes too." : ""}`}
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
      title="Rename trip"
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={!canSave} onClick={save}>Save</button>
        </>
      }
    >
      <div className="add-place-row">
        <label htmlFor={fieldId}>Name</label>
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
function Version({ label, summary, sharedBy, problem }: { label: string; summary?: TripSummary | undefined; sharedBy?: string | undefined; problem?: string | undefined }) {
  return (
    <div className="version">
      <span className="version-label">{label}</span>
      {summary && (
        <>
          <span className="summary-title">{summary.name}</span>
          <span className="summary-detail">{spanWords(summary)}</span>
          <span className="summary-detail">{`${String(summary.photoCount)} ${plural(summary.photoCount, "photo", "photos")}`}</span>
          <span className="summary-detail">{`${String(summary.logCount)} ${plural(summary.logCount, "log", "logs")}`}</span>
        </>
      )}
      {sharedBy !== undefined && <span className="summary-detail">{`Shared by ${sharedBy}`}</span>}
      {problem !== undefined && <span className="summary-detail">{problem}</span>}
    </div>
  );
}

const spanWords = ({ firstDay, lastDay }: TripSummary) => (firstDay !== undefined && lastDay !== undefined ? formatTripSpan(firstDay, lastDay) : "No logs yet");

/**
 * What a picked file holds, for a trip the device does not have (spec/features/trips.md, "Import a
 * trip"): nothing is written until Import.
 */
export function ImportPreview({ read, onImport, onCancel }: { read: ReadArchive; onImport: () => void; onCancel: () => void }) {
  const summary = tripSummary(read.contents);
  const sharedBy = read.archive.shared?.sharedBy;
  return (
    <Dialog
      title="Import this trip?"
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" onClick={onImport}>Import</button>
        </>
      }
    >
      <div className="version">
        <span className="summary-title">{summary.name}</span>
        <span className="summary-detail">{spanWords(summary)}</span>
        <span className="summary-detail">{`${String(summary.logCount)} ${plural(summary.logCount, "log", "logs")} · ${String(summary.photoCount)} ${plural(summary.photoCount, "photo", "photos")}`}</span>
        {sharedBy !== undefined && <span className="summary-detail">{`Shared by ${sharedBy}`}</span>}
      </div>
    </Dialog>
  );
}

/**
 * Importing a trip the device already holds (spec/features/trips.md, "Exporting a trip"): both
 * versions, then Replace (after a confirm), Keep both, Merge, or Cancel. A device version from a
 * newer app cannot be replaced or merged into, since the app never rewrites a file it cannot read,
 * and one with work running is not until that work ends. A broken version has nothing to merge
 * into, and Merge is not offered into a trip in Recently deleted.
 */
export function SameTripChoice({ read, busy, onReplace, onKeepBoth, onMerge, onCancel }: {
  read: ReadArchive & { existing: "readable" | "broken" | "newer-version" };
  /** The device's version has photos, an export or an import being processed. */
  busy: boolean;
  onReplace: () => void;
  onKeepBoth: () => void;
  onMerge: () => void;
  onCancel: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const device = read.existing === "readable" ? read.existingSummary : undefined;
  const mergeable = read.existing === "readable" && !read.recentlyDeleted && !busy;
  const losses = read.existing === "readable" ? replaceLosses(missingFrom(read.existingContents, read.contents), read.archive.shared?.partial === true) : undefined;

  if (confirming) {
    return (
      <Dialog
        title="Replace the trip on this device?"
        onClose={() => { setConfirming(false); }}
        actions={
          <>
            <button type="button" className="secondary" onClick={() => { setConfirming(false); }}>Cancel</button>
            <button type="button" className="primary danger" disabled={busy} onClick={onReplace}>Replace</button>
          </>
        }
      >
        <p className="summary-aside">
          {`The version on this device${device ? `, ${device.name},` : ""} is removed with its photos, and the zip's version takes its place. This cannot be undone.`}
        </p>
        {losses !== undefined && <p className="summary-note">{losses}</p>}
      </Dialog>
    );
  }

  return (
    <Dialog
      title="This trip is already on this device"
      onClose={onCancel}
      actions={
        <>
          {/* Four answers do not fit a phone's row, so with Merge the way out goes under them. */}
          <button type="button" className={mergeable ? "quiet" : "secondary"} onClick={onCancel}>Cancel</button>
          <button type="button" className="secondary" onClick={onKeepBoth}>Keep both</button>
          {read.existing !== "newer-version" && !busy && <button type="button" className={mergeable ? "secondary" : "primary"} onClick={() => { setConfirming(true); }}>Replace</button>}
          {mergeable && <button type="button" className="primary" onClick={onMerge}>Merge</button>}
        </>
      }
    >
      <p className="summary-aside">{`The zip holds a version of a trip this device has. Replace the device's version with it, keep both as two trips${mergeable ? ", or merge it into the device's version" : ""}.`}</p>
      <div className="versions">
        <Version
          label="On this device"
          summary={device}
          problem={{ readable: undefined, broken: "This version can't be read", "newer-version": "Saved by a newer version of the app" }[read.existing]}
        />
        <Version label="In the zip" summary={tripSummary(read.contents)} sharedBy={read.archive.shared?.sharedBy} />
      </div>
      {busy && read.existing !== "newer-version" && (
        <p className="summary-note">The trip on this device is still being worked on. Wait for that to finish to replace it, or keep both.</p>
      )}
      {read.existing === "newer-version" && (
        <p className="summary-note">The version on this device was saved by a newer version of the app, so this app can't replace it. Keep both, or update the app first.</p>
      )}
    </Dialog>
  );
}
