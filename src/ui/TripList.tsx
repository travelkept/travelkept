import { useMemo, useRef, useState } from "react";
import { orderTrips, type TripContents, type TripId } from "../domain";
import type { ListedTrip, TripStore } from "../storage";
import { AccountButton } from "./Account";
import type { AccountSession } from "./account-session";
import { unopenedWords, type Unopened } from "./address";
import { ErrorDetails, ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { exportFileName, formatTripSpan, plural } from "./format";
import { ExportSheet, type ShareServices } from "./ExportSheet";
import { InstallNote, useInstallHint } from "./Install";
import { Menu, MoreIcon } from "./Menu";
import { downloadTrip } from "./open-trip";
import { refusal, refusalReport } from "./refusal";
import { importedLine } from "./share-words";
import { DeleteTripDialog, RenameTripDialog } from "./TripDialogs";
import { useCovers } from "./use-covers";

/**
 * The trips on this device (spec/features/trips.md, "Several trips"), in the domain's order, with
 * the trips that cannot be read last, each a row that says so with its error a tap away and a way
 * to delete it. Each readable row opens its trip, and has a menu beside it to rename, export or delete the
 * trip without opening it. Above the list: an import's error, a notice for an address naming no trip here,
 * and until the app is installed, how to install it (spec/platform.md, "Installing").
 */
export function TripList({ trips, store, importError, unopened, busy, busyTrip, trackTrip, services, onOpen, onNew, onImport, onDelete, onRename, onError, account, deletedCount, onRecentlyDeleted }: {
  trips: ListedTrip[];
  store: TripStore;
  importError: ErrorReport | undefined;
  /** The address named a trip that could not be opened. */
  unopened: Unopened | undefined;
  /** A trip is being imported, so starting another, and the row menus, wait. */
  busy: boolean;
  /** The trip has work running, so it cannot be deleted yet (spec/features/trips.md, "Deleting a trip"). */
  busyTrip: (id: TripId) => boolean;
  /** Counts work on a trip toward `busyTrip`, and holds the update notice's Reload while it runs. */
  trackTrip: (id: TripId, work: Promise<void>) => Promise<void>;
  services: ShareServices;
  onOpen: (id: TripId) => void;
  onNew: () => void;
  onImport: (zip: File) => void;
  onDelete: (id: TripId) => Promise<void>;
  /** Saves a trip's new name; false when it failed, and has been reported. */
  onRename: (id: TripId, name: string) => Promise<boolean>;
  onError: (report: ErrorReport) => void;
  /** Absent where sign-in is not offered. */
  account: AccountSession | "update-app" | undefined;
  /** How many trips Recently deleted holds. */
  deletedCount: number;
  onRecentlyDeleted: () => void;
}) {
  const installHint = useInstallHint();
  const picker = useRef<HTMLInputElement>(null);
  // The trip the delete confirm is for, with its name, absent for a trip that cannot be read, and
  // the file name "Export first" saves it as.
  const [deleting, setDeleting] = useState<{ id: TripId; name: string | undefined; file: string } | undefined>();
  // The trip whose rename dialog is open, with the name it has now.
  const [renaming, setRenaming] = useState<{ id: TripId; name: string } | undefined>();
  // The trip whose export sheet is open, with its records once they are read.
  const [sharing, setSharing] = useState<{ id: TripId; contents?: TripContents; file: string } | undefined>();
  const covers = useCovers(trips, store, onError);

  const readable = useMemo(() => orderTrips(trips.flatMap((t) => ("summary" in t ? [t.summary] : []))), [trips]);
  const unread = useMemo(
    () =>
      trips
        .flatMap((t) => ("error" in t ? [{ id: t.id, report: refusalReport(`Trip "${t.id}"`, `Trip "${t.id}"`, t.error) }] : []))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    [trips],
  );

  // The sheet opens at once and the records follow, so a slow device still answers the tap.
  const openSheet = async (id: TripId, file: string) => {
    setSharing({ id, file });
    const failed = (report: ErrorReport) => {
      setSharing(undefined);
      onError(report);
    };
    try {
      const read = await store.load(id);
      if (read?.ok) setSharing((now) => (now?.id === id ? { ...now, contents: read.file.contents } : now));
      else if (read) failed(refusal(`Trip "${id}"`, `Couldn't read trip "${id}"`, read, () => undefined));
    } catch (e) {
      failed(errorReport("Couldn't export the trip", e));
    }
  };

  // "Export first", a backup of the whole trip (spec/features/trips.md, "Deleting a trip"): tracked
  // as the trip's work.
  const backUp = (id: TripId, file: string) => {
    void trackTrip(id, downloadTrip(store, id, file, services.saveDownload)).catch((e: unknown) => { onError(errorReport("Couldn't export the trip", e)); });
  };

  return (
    <main className="trip-list">
      {importError && <ErrorNotice report={importError} />}
      {unopened && <p className="list-notice" role="status">{unopenedWords[unopened]}</p>}
      {installHint && <InstallNote hint={installHint} />}
      <header className="trip-list-head">
        <h1>Trips</h1>
        <div className="trip-list-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => picker.current?.click()}>Import a trip</button>
          <button type="button" className="primary" disabled={busy} onClick={onNew}>New trip</button>
        </div>
        {account && <AccountButton account={account} />}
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
                {t.importedFrom && <span className="trip-row-meta">{importedLine(t.importedFrom.sharedBy)}</span>}
              </span>
            </button>
            <Menu
              label={`Menu for ${t.name}`}
              icon={<MoreIcon />}
              disabled={busy}
              className="trip-row-menu"
              buttonClassName="trip-menu-button"
              itemsClassName="add-menu trip-menu-items"
              items={[
                { label: "Rename trip", disabled: busyTrip(t.id), onChoose: () => { setRenaming({ id: t.id, name: t.name }); } },
                { label: "Export trip", onChoose: () => { void openSheet(t.id, exportFileName(t.name, t.firstDay)); } },
                {
                  label: "Delete trip",
                  disabled: busyTrip(t.id),
                  onChoose: () => { setDeleting({ id: t.id, name: t.name, file: exportFileName(t.name, t.firstDay) }); },
                },
              ]}
            />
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
            <button type="button" className="secondary trip-row-delete" disabled={busy} onClick={() => { setDeleting({ id, name: undefined, file: exportFileName(id, undefined) }); }}>Delete</button>
          </li>
        ))}
      </ul>
      {deletedCount > 0 && <button type="button" className="bin-row" onClick={onRecentlyDeleted}>{`Recently deleted · ${String(deletedCount)}`}</button>}
      {renaming !== undefined && (
        <RenameTripDialog
          name={renaming.name}
          busy={busyTrip(renaming.id)}
          onCancel={() => { setRenaming(undefined); }}
          onSave={(name) => {
            void onRename(renaming.id, name).then((saved) => { if (saved) setRenaming(undefined); });
          }}
        />
      )}
      {sharing !== undefined && (
        <ExportSheet
          id={sharing.id}
          contents={sharing.contents}
          fileName={sharing.file}
          services={services}
          track={(work) => trackTrip(sharing.id, work)}
          onError={onError}
          onClose={() => { setSharing(undefined); }}
        />
      )}
      {deleting !== undefined && (
        <DeleteTripDialog
          name={deleting.name}
          synced={account !== "update-app" && account?.synced === true && !account.keptHere(deleting.id)}
          from={account === "update-app" ? undefined : account?.keptFrom(deleting.id)}
          busy={busyTrip(deleting.id)}
          onCancel={() => { setDeleting(undefined); }}
          onExport={() => { backUp(deleting.id, deleting.file); }}
          onDelete={() => {
            void onDelete(deleting.id).then(() => { setDeleting(undefined); });
          }}
        />
      )}
    </main>
  );
}
