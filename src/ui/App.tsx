import { useEffect, useState } from "react";
import "./app.css";
import { ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { TripScreen, type TripView } from "./TripScreen";

export function App({ trip, canStore, error }: { trip?: TripView | undefined; canStore: boolean; error?: ErrorReport | undefined }) {
  const [later, setLater] = useState<ErrorReport[]>([]);

  // Anything that fails after the app is up is shown as it is, never swallowed.
  useEffect(() => {
    const add = (r: ErrorReport) => { setLater((rs) => [...rs, r]); };
    const onError = (e: ErrorEvent) => { add(errorReport("Something went wrong", e.error ?? e.message)); };
    const onRejection = (e: PromiseRejectionEvent) => { add(errorReport("Something went wrong", e.reason)); };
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

  if (!canStore) {
    return (
      <main className="empty">
        <h1>This browser can't keep your trips</h1>
        <p>It has no storage for this site, as in some private windows, so anything you add would be lost on reload.</p>
        <p>Open the app in a regular window of a current browser.</p>
      </main>
    );
  }
  if (error) {
    return (
      <main className="empty">
        <h1>Couldn't open your trips</h1>
        <ErrorNotice report={error} />
        {notices}
      </main>
    );
  }
  if (!trip) {
    return (
      <main className="empty">
        <h1>No trips yet</h1>
        <p>Importing photos and creating trips come next.</p>
        {notices}
      </main>
    );
  }
  return (
    <>
      <TripScreen trip={trip} />
      {notices}
    </>
  );
}
