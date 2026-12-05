import { useMemo, useRef, useState } from "react";
import { timeline, type Photo } from "../domain";
import { promptInstall } from "../platform";
import type { ReadPhoto } from "../providers";
import type { TripFile, TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { exportFileName } from "./format";
import { ImportSummary } from "./ImportSummary";
import { InstallDialog, useInstallHint } from "./Install";
import { runImport, type ImportOutcome } from "./run-import";
import { photosByLog, type PhotoUrls } from "./shown-photos";
import { TodoList, todoCount } from "./TodoList";
import { TripScreen } from "./TripScreen";
import type { Track } from "./UpdateNotice";

/** A trip kept on the device, as opened. */
export interface OpenTrip {
  file: TripFile;
  photos: PhotoUrls;
}

/** What working on a stored trip needs from the rest of the app; the composition root supplies it. */
export interface TripServices {
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
}

/** A stored trip: the timeline, and adding photos to it (spec/features/photo-import.md). */
export function TripPage({ opened, services, onError, track }: {
  opened: OpenTrip;
  services: TripServices;
  onError: (report: ErrorReport) => void;
  /** Holds the update notice's Reload while an import or export runs. */
  track: Track;
}) {
  const [trip, setTrip] = useState(opened);
  const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
  const [outcome, setOutcome] = useState<ImportOutcome | undefined>();
  const [showTodo, setShowTodo] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tripMenuOpen, setTripMenuOpen] = useState(false);
  const installHint = useInstallHint();
  const [installSteps, setInstallSteps] = useState(false);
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
      for (const [id, copy] of result.copies) photos[id] = URL.createObjectURL(copy);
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
      const zip = await services.store.exportArchive(contents.trip.id);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(zip);
      link.download = exportFileName(contents.trip.name, timeline(contents.logs)[0]?.date);
      link.click();
      // The download has its own copy once started, so the object URL can go on the next turn.
      setTimeout(() => { URL.revokeObjectURL(link.href); });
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
        disabled={progress !== undefined}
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

  const panel = showTodo ? (
    <TodoList tripName={contents.trip.name} logs={contents.logs} photos={shown} onBack={() => { setShowTodo(false); }} />
  ) : undefined;

  return (
    <>
      <TripScreen trip={view} tools={tools} menu={menu} panel={panel} />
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
