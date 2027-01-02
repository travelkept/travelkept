import { useCallback, useEffect, useMemo, useState } from "react";
import type { UpdateSource } from "../platform";
import type { DeletedTrip, ListedTrip } from "../storage";
import "./app.css";
import { DemoTrip } from "./DemoTrip";
import { Device, type DeviceServices } from "./Device";
import { ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { ShareContext, type ShareSetup } from "./share-context";
import { MapContext, type MapSetup } from "./TripMap";
import { useWords } from "./language-context";
import type { TripView } from "./TripScreen";
import { UpdateNotice, type Track } from "./UpdateNotice";
import { UpdateCheckContext } from "./update-check";
import { useCancelFileDrops } from "./use-file-drop";
import { currentWords } from "./current-words";

/** What the app opens on; the composition root decides it. */
export type Start =
  /** The browser cannot keep files, so nothing would survive a reload. */
  | { kind: "no-storage" }
  | { kind: "error"; report: ErrorReport }
  /** A made-up trip, shown read-only in development. */
  | { kind: "demo"; trip: TripView }
  /** The device's storage, with the trips it holds and those in Recently deleted. */
  | { kind: "device"; services: DeviceServices; trips: ListedTrip[]; recentlyDeleted: DeletedTrip[] };

export function App({ start, updates, map, share }: { start: Start; updates: UpdateSource; map: MapSetup; share: ShareSetup }) {
  useCancelFileDrops();
  const words = useWords();
  const [later, setLater] = useState<ErrorReport[]>([]);
  const add = useCallback((r: ErrorReport) => { setLater((rs) => [...rs, r]); }, []);
  const mapEnv = useMemo(() => ({ ...map, onError: add }), [map, add]);
  const [updateReady, setUpdateReady] = useState(false);
  // How many imports, exports and deletes are running, so Reload never cuts one off.
  const [running, setRunning] = useState(0);
  const track: Track = useCallback(<T,>(work: Promise<T>) => {
    setRunning((n) => n + 1);
    return work.finally(() => { setRunning((n) => n - 1); });
  }, []);

  useEffect(() => updates.onUpdateReady(() => { setUpdateReady(true); }), [updates]);
  useEffect(() => updates.onError((e) => { add(errorReport(currentWords().errors.keepOffline, e)); }), [updates]);

  // Anything that fails after the app is up is shown as it is, never swallowed.
  useEffect(() => {
    const onError = (e: ErrorEvent) => { setLater((rs) => [...rs, errorReport(currentWords().errors.somethingWentWrong, e.error ?? e.message)]); };
    const onRejection = (e: PromiseRejectionEvent) => { setLater((rs) => [...rs, errorReport(currentWords().errors.somethingWentWrong, e.reason)]); };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const notices = (updateReady || later.length > 0) && (
    <div className="error-stack">
      {updateReady && <UpdateNotice busy={running > 0} onReload={updates.applyUpdate} />}
      {later.map((r, i) => (
        <ErrorNotice key={`${String(i)}-${r.summary}`} report={r} onDismiss={() => { setLater((rs) => rs.filter((_, j) => j !== i)); }} />
      ))}
    </div>
  );

  switch (start.kind) {
    case "no-storage":
      return (
        <main className="empty">
          <h1>{words.noStorage.title}</h1>
          <p>{words.noStorage.why}</p>
          <p>{words.noStorage.whatToDo}</p>
          {notices}
        </main>
      );
    case "error":
      return (
        <main className="empty">
          <h1>{currentWords().errors.openTrips}</h1>
          <ErrorNotice report={start.report} />
          {notices}
        </main>
      );
    case "demo":
      return (
        <MapContext value={mapEnv}>
          <ShareContext value={share}>
            <UpdateCheckContext value={updates.checkNow}>
              <DemoTrip trip={start.trip} onError={add} />
            </UpdateCheckContext>
          </ShareContext>
          {notices}
        </MapContext>
      );
    case "device":
      return (
        <MapContext value={mapEnv}>
          <ShareContext value={share}>
            <UpdateCheckContext value={updates.checkNow}>
              <Device services={start.services} initialTrips={start.trips} initialDeleted={start.recentlyDeleted} checkForUpdate={updates.checkForUpdate} onError={add} track={track} />
            </UpdateCheckContext>
          </ShareContext>
          {notices}
        </MapContext>
      );
  }
}
