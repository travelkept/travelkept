import { useMemo, useRef, useState } from "react";
import type { LogId, Photo } from "../domain";
import type { ReadPhoto } from "../providers";
import type { TripFile, TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { ImportSummary } from "./ImportSummary";
import { runImport, type ImportOutcome } from "./run-import";
import { TodoList, todoCount } from "./TodoList";
import { TripScreen } from "./TripScreen";

/** Image URLs per log, cover first. */
export type PhotoUrls = Partial<Record<LogId, string[]>>;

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
export function TripPage({ opened, services, onError }: { opened: OpenTrip; services: TripServices; onError: (report: ErrorReport) => void }) {
  const [trip, setTrip] = useState(opened);
  const [progress, setProgress] = useState<{ done: number; total: number } | undefined>();
  const [outcome, setOutcome] = useState<ImportOutcome | undefined>();
  const [showTodo, setShowTodo] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const { contents } = trip.file;
  const view = useMemo(() => ({ name: contents.trip.name, places: contents.places, logs: contents.logs, photos: trip.photos }), [contents, trip.photos]);
  const stripped = useMemo(() => new Set(contents.photos.filter((p) => p.coords.kind === "stripped").map((p) => p.logId)), [contents.photos]);
  const todo = todoCount(contents.logs);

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
      for (const photo of result.contents.photos) {
        const copy = result.copies.get(photo.id);
        if (copy) photos[photo.logId] = [...(photos[photo.logId] ?? []), URL.createObjectURL(copy)];
      }
      setTrip({ file: { ...trip.file, contents: result.contents }, photos });
      setOutcome(result);
    } catch (e) {
      // The trip as saved is unchanged, so the screen keeps showing it as it was.
      onError(errorReport("Couldn't save the imported photos", e));
    } finally {
      setProgress(undefined);
    }
  };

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
          if (files.length > 0) void importFiles(files);
        }}
      />
      {progress && <p className="progress" role="status">{`Importing ${String(progress.done)} of ${String(progress.total)}`}</p>}
    </>
  );

  const panel = showTodo ? (
    <TodoList tripName={contents.trip.name} logs={contents.logs} photos={trip.photos} stripped={stripped} onBack={() => { setShowTodo(false); }} />
  ) : undefined;

  return (
    <>
      <TripScreen trip={view} tools={tools} panel={panel} />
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
