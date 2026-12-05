import { useEffect, useMemo, useRef, useState } from "react";
import { orderTrips, type TripId } from "../domain";
import type { ListedTrip, TripStore } from "../storage";
import { ErrorDetails, ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { exportFileName, formatTripSpan, plural } from "./format";
import { InstallNote, useInstallHint } from "./Install";
import { downloadTrip } from "./open-trip";
import { refusalReport } from "./refusal";
import { DeleteTripDialog } from "./TripDialogs";

/**
 * The trips on this device (spec/features/trips.md, "Several trips"), in the domain's order, with
 * the trips that cannot be read last, each a row that says so with its error a tap away and a way
 * to delete it. Above the list: an import's error, a notice for an address naming no trip here,
 * and until the app is installed, how to install it (spec/platform.md, "Installing").
 */
export function TripList({ trips, store, importError, missing, busy, busyTrip, trackTrip, onOpen, onNew, onImport, onDelete, onError }: {
  trips: ListedTrip[];
  store: TripStore;
  importError: ErrorReport | undefined;
  /** The address named a trip this device does not hold. */
  missing: boolean;
  /** A trip is being imported, so starting another waits. */
  busy: boolean;
  /** The trip has work running, so it cannot be deleted yet (spec/features/trips.md, "Deleting a trip"). */
  busyTrip: (id: TripId) => boolean;
  /** Counts work on a trip toward `busyTrip`, and holds the update notice's Reload while it runs. */
  trackTrip: (id: TripId, work: Promise<void>) => Promise<void>;
  onOpen: (id: TripId) => void;
  onNew: () => void;
  onImport: (zip: File) => void;
  onDelete: (id: TripId) => Promise<void>;
  onError: (report: ErrorReport) => void;
}) {
  const installHint = useInstallHint();
  const picker = useRef<HTMLInputElement>(null);
  const [deleting, setDeleting] = useState<TripId | undefined>();
  const covers = useCovers(trips, store, onError);

  const readable = useMemo(() => orderTrips(trips.flatMap((t) => ("summary" in t ? [t.summary] : []))), [trips]);
  const unread = useMemo(
    () =>
      trips
        .flatMap((t) => ("error" in t ? [{ id: t.id, report: refusalReport(`Trip "${t.id}"`, `Trip "${t.id}"`, t.error) }] : []))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    [trips],
  );

  return (
    <main className="trip-list">
      {importError && <ErrorNotice report={importError} />}
      {missing && <p className="list-notice" role="status">That trip isn't on this device</p>}
      {installHint && <InstallNote hint={installHint} />}
      <header className="trip-list-head">
        <h1>Trips</h1>
        <div className="trip-list-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => picker.current?.click()}>Import a trip</button>
          <button type="button" className="primary" disabled={busy} onClick={onNew}>New trip</button>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Cleared so choosing the same file again, after fixing it, still opens it.
            e.target.value = "";
            if (file) onImport(file);
          }}
        />
      </header>
      <ul className="trip-rows">
        {readable.map((t) => (
          <li key={t.id} className="trip-row">
            <button type="button" className="trip-row-open" onClick={() => { onOpen(t.id); }}>
              {covers[t.id] ? <img className="trip-cover" src={covers[t.id]} alt="" /> : <span className="trip-cover" aria-hidden="true" />}
              <span className="trip-row-text">
                <span className="trip-row-name">{t.name}</span>
                <span className="trip-row-meta">{t.firstDay !== undefined && t.lastDay !== undefined ? formatTripSpan(t.firstDay, t.lastDay) : "No logs yet"}</span>
                <span className="trip-row-meta">{`${String(t.photoCount)} ${plural(t.photoCount, "photo", "photos")}`}</span>
              </span>
            </button>
          </li>
        ))}
        {unread.map(({ id, report }) => (
          <li key={id} className="trip-row unread">
            <span className="trip-cover" aria-hidden="true" />
            <div className="trip-row-text">
              <span className="trip-row-name">Couldn't read this trip</span>
              {/* The one-line error, as a notice says it; the whole error is behind View details. */}
              <span className="trip-row-meta" role="alert">{report.summary}</span>
              <ErrorDetails report={report} />
            </div>
            <button type="button" className="secondary trip-row-delete" onClick={() => { setDeleting(id); }}>Delete</button>
          </li>
        ))}
      </ul>
      {deleting !== undefined && (
        <DeleteTripDialog
          name={undefined}
          busy={busyTrip(deleting)}
          onCancel={() => { setDeleting(undefined); }}
          onExport={() => {
            void trackTrip(deleting, downloadTrip(store, deleting, exportFileName(deleting, undefined))).catch((e: unknown) => { onError(errorReport("Couldn't export the trip", e)); });
          }}
          onDelete={() => {
            void onDelete(deleting).then(() => { setDeleting(undefined); });
          }}
        />
      )}
    </main>
  );
}

/** Object URLs of each listed trip's cover, made while the list shows and revoked when it changes or goes. */
function useCovers(trips: ListedTrip[], store: TripStore, onError: (report: ErrorReport) => void): Partial<Record<TripId, string>> {
  const [covers, setCovers] = useState<Partial<Record<TripId, string>>>({});
  // Held in a ref so a caller passing a new function each render does not reload every cover.
  const report = useRef(onError);
  report.current = onError;
  useEffect(() => {
    // An object, so the check after each await reads its current value.
    const run = { live: true };
    const made: string[] = [];
    setCovers({});
    void (async () => {
      for (const t of trips) {
        if (!("summary" in t) || t.summary.coverPhotoId === undefined) continue;
        try {
          const blob = await store.cover(t.id);
          if (!run.live) return;
          if (!blob) continue;
          const url = URL.createObjectURL(blob);
          made.push(url);
          setCovers((c) => ({ ...c, [t.id]: url }));
        } catch (e) {
          if (run.live) report.current(errorReport(`Couldn't show the cover of "${t.summary.name}"`, e));
        }
      }
    })();
    return () => {
      run.live = false;
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [trips, store]);
  return covers;
}
