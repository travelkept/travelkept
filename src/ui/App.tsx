import { useEffect, useRef, useState } from "react";
import type { TripId, Zone } from "../domain";
import "./app.css";
import { ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { NewTrip } from "./NewTrip";
import { TripPage, type OpenTrip, type TripServices } from "./TripPage";
import { TripScreen, type TripView } from "./TripScreen";

/** What the app opens on; the composition root decides it. */
export type Start =
  /** The browser cannot keep files, so nothing would survive a reload. */
  | { kind: "no-storage" }
  | { kind: "error"; report: ErrorReport }
  /** A made-up trip, shown read-only in development. */
  | { kind: "demo"; trip: TripView }
  /** The device's storage, with its trip if it holds one. */
  | { kind: "device"; services: DeviceServices; trip?: OpenTrip | undefined };

export interface DeviceServices extends TripServices {
  newTripId: () => TripId;
  deviceZone: Zone;
  /** Imports an exported trip into storage, then reads the trip back as a stored one (spec/features/trips.md). */
  importTrip: (zip: Blob) => Promise<{ trip: OpenTrip } | { error: ErrorReport }>;
  /** Asks the browser to keep the app's storage, unless it already does (spec/platform.md, "Installing"). */
  keepData: () => Promise<void>;
}

export function App({ start }: { start: Start }) {
  const [later, setLater] = useState<ErrorReport[]>([]);
  const add = (r: ErrorReport) => { setLater((rs) => [...rs, r]); };

  // Anything that fails after the app is up is shown as it is, never swallowed.
  useEffect(() => {
    const onError = (e: ErrorEvent) => { setLater((rs) => [...rs, errorReport("Something went wrong", e.error ?? e.message)]); };
    const onRejection = (e: PromiseRejectionEvent) => { setLater((rs) => [...rs, errorReport("Something went wrong", e.reason)]); };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const notices = later.length > 0 && (
    <div className="error-stack">
      {later.map((r, i) => (
        <ErrorNotice key={`${String(i)}-${r.summary}`} report={r} onDismiss={() => { setLater((rs) => rs.filter((_, j) => j !== i)); }} />
      ))}
    </div>
  );

  switch (start.kind) {
    case "no-storage":
      return (
        <main className="empty">
          <h1>This browser can't keep your trips</h1>
          <p>It has no storage for this site, as in some private windows, so anything you add would be lost on reload.</p>
          <p>Open the app in a regular window of a current browser.</p>
        </main>
      );
    case "error":
      return (
        <main className="empty">
          <h1>Couldn't open your trips</h1>
          <ErrorNotice report={start.report} />
          {notices}
        </main>
      );
    case "demo":
      return (
        <>
          <TripScreen trip={start.trip} />
          {notices}
        </>
      );
    case "device":
      return (
        <>
          <DeviceTrip services={start.services} initial={start.trip} onError={add} />
          {notices}
        </>
      );
  }
}

/** The device's trip, or the form to create one when it holds none (spec/features/trips.md). */
function DeviceTrip({ services, initial, onError }: { services: DeviceServices; initial: OpenTrip | undefined; onError: (r: ErrorReport) => void }) {
  const [trip, setTrip] = useState(initial);
  const [importError, setImportError] = useState<ErrorReport | undefined>();
  // Asked once a trip exists, never before: Firefox prompts for it. The answer is not shown, only a
  // failure to ask, and the trip opens either way.
  const keepData = () => {
    services.keepData().catch((e: unknown) => { onError(errorReport("Couldn't ask the browser to keep your trips", e)); });
  };
  // On each start with a trip, while the browser has not agreed yet. The ref keeps it to one ask
  // when development's strict mode runs effects twice.
  const askedOnStart = useRef(false);
  useEffect(() => {
    if (!initial || askedOnStart.current) return;
    askedOnStart.current = true;
    keepData();
  }, []);
  if (trip) return <TripPage opened={trip} services={services} onError={onError} />;
  return (
    <NewTrip
      deviceZone={services.deviceZone}
      error={importError}
      onImport={async (zip) => {
        setImportError(undefined);
        try {
          const opened = await services.importTrip(zip);
          if ("error" in opened) setImportError(opened.error);
          else {
            setTrip(opened.trip);
            keepData();
          }
        } catch (e) {
          setImportError(errorReport("Couldn't import the trip", e));
        }
      }}
      onCreate={async (name, homeZone) => {
        const created = { id: services.newTripId(), name, homeZone };
        try {
          await services.store.create(created);
          setTrip({ file: { contents: { trip: created, places: [], logs: [], photos: [] }, unknown: new Map() }, photos: {} });
          keepData();
        } catch (e) {
          onError(errorReport("Couldn't create the trip", e));
        }
      }}
    />
  );
}
