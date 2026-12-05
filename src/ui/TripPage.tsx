import { useMemo, useRef, useState } from "react";
import { timeline, type Photo } from "../domain";
import { promptInstall } from "../platform";
import type { ReadPhoto } from "../providers";
import type { TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { exportFileName } from "./format";
import { ImportSummary } from "./ImportSummary";
import { InstallDialog, useInstallHint } from "./Install";
import { downloadTrip, type OpenTrip, type TripUrls } from "./open-trip";
import { runImport, type ImportOutcome } from "./run-import";
import { photosByLog } from "./shown-photos";
import { TodoList, todoCount } from "./TodoList";
import { DeleteTripDialog } from "./TripDialogs";
import { TripScreen } from "./TripScreen";
import type { Track } from "./UpdateNotice";

/** What working on a stored trip needs from the rest of the app; the composition root supplies it. */
export interface TripServices {
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
}

/**
 * A stored trip: the timeline, adding photos to it (spec/features/photo-import.md), and the trip
 * menu's export and delete (spec/features/trips.md).
 */
export function TripPage({ opened, urls, services, busy, onError, track, onBack, onDelete }: {
  opened: OpenTrip;
  /** Where the trip's photo URLs are made, so they are revoked together when the trip is left. */
  urls: TripUrls;
  services: TripServices;
  /**
   * The trip has photos, an export, an import or a delete running, started here or on an earlier
   * visit to it, so Delete and a second photo import wait (spec/features/trips.md, "Deleting a trip").
   */
  busy: boolean;
  onError: (report: ErrorReport) => void;
  /** Counts work on this trip toward `busy`, and holds the update notice's Reload while it runs. */
  track: Track;
  /** Back to the trip list. */
  onBack: () => void;
  /** Deletes the trip and leaves it; failures are reported by the caller. */
  onDelete: () => Promise<void>;
}) {
  const [trip, setTrip] = useState(opened);
  const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
  const [outcome, setOutcome] = useState<ImportOutcome | undefined>();
  const [showTodo, setShowTodo] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tripMenuOpen, setTripMenuOpen] = useState(false);
  const installHint = useInstallHint();
  const [installSteps, setInstallSteps] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const { contents } = trip.file;
  // Built from the trip's photo records each time, since an import can move photos between logs.
  // Every record is in it, loaded or not, so counts are of the trip's photos.
  const shown = useMemo(() => photosByLog(contents.photos, trip.photos), [contents.photos, trip.photos]);
  const view = useMemo(() => ({ name: contents.trip.name, places: contents.places, logs: contents.logs, photos: shown }), [contents, shown]);
  const todo = todoCount(contents.logs, shown);

  const importFiles = async (files: File[]) => {
    setProgress({ done: 0, total: files.length });
    try {
      const result = await runImport(files, {
        contents,
        unknown: trip.file.unknown,
        store: services.store,
        readPhoto: services.readPhoto,
        writeCopy: services.writeCopy,
        now: Date.now(),
        onProgress: (done, total) => { setProgress({ done, total }); },
      });
      const photos = { ...trip.photos };
      for (const [id, copy] of result.copies) photos[id] = urls.make(copy);
      setTrip({ file: { ...trip.file, contents: result.contents }, photos });
      setOutcome(result);
    } catch (e) {
      // The trip as saved is unchanged, so the screen keeps showing it as it was.
      onError(errorReport("Couldn't save the imported photos", e));
    } finally {
      setProgress(undefined);
    }
  };

  // spec/features/trips.md, "Exporting a trip": the browser's download saves the file.
  const exportTrip = async () => {
    try {
      await downloadTrip(services.store, contents.trip.id, exportFileName(contents.trip.name, timeline(contents.logs)[0]?.date));
    } catch (e) {
      onError(errorReport("Couldn't export the trip", e));
    }
  };

  const menu = (
    <div className="trip-menu">
      <button type="button" className="trip-menu-button" aria-expanded={tripMenuOpen} aria-label="Trip menu" onClick={() => { setTripMenuOpen(!tripMenuOpen); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {tripMenuOpen && (
        <div className="add-menu trip-menu-items">
          <button
            type="button"
            onClick={() => {
              setTripMenuOpen(false);
              void track(exportTrip());
            }}
          >
            Export trip
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setTripMenuOpen(false);
              setConfirmDelete(true);
            }}
          >
            Delete trip
          </button>
          {installHint && (
            <button
              type="button"
              onClick={() => {
                setTripMenuOpen(false);
                if (installHint === "prompt") void promptInstall();
                else setInstallSteps(true);
              }}
            >
              Install app
            </button>
          )}
        </div>
      )}
    </div>
  );

  const tools = (
    <>
      {todo > 0 && (
        <button type="button" className="todo-button" onClick={() => { setShowTodo(true); }}>{`To do · ${String(todo)}`}</button>
      )}
      <button
        type="button"
        className="add"
        aria-expanded={menuOpen}
        aria-label="Add to this trip"
        disabled={busy}
        onClick={() => { setMenuOpen(!menuOpen); }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      {menuOpen && (
        <div className="add-menu">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              picker.current?.click();
            }}
          >
            Import photos
          </button>
        </div>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // Cleared so choosing the same files again still starts an import.
          e.target.value = "";
          if (files.length > 0) void track(importFiles(files));
        }}
      />
      {progress && <p className="progress" role="status">{`Importing ${String(progress.done)} of ${String(progress.total)}`}</p>}
    </>
  );

  const back = (
    <button type="button" className="back-button" aria-label="Back to trips" onClick={onBack}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );

  const panel = showTodo ? (
    <TodoList tripName={contents.trip.name} logs={contents.logs} photos={shown} onBack={() => { setShowTodo(false); }} />
  ) : undefined;

  return (
    <>
      <TripScreen trip={view} tools={tools} menu={menu} panel={panel} back={back} />
      {confirmDelete && (
        <DeleteTripDialog
          name={contents.trip.name}
          busy={busy}
          onCancel={() => { setConfirmDelete(false); }}
          onExport={() => { void track(exportTrip()); }}
          onDelete={() => { void onDelete(); }}
        />
      )}
      {installSteps && installHint && installHint !== "prompt" && <InstallDialog hint={installHint} onClose={() => { setInstallSteps(false); }} />}
      {outcome && (
        <ImportSummary
          outcome={outcome}
          todo={todo}
          onClose={() => { setOutcome(undefined); }}
          onOpenTodo={() => {
            setOutcome(undefined);
            setShowTodo(true);
          }}
        />
      )}
    </>
  );
}
