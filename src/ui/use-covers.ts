import { useEffect, useRef, useState } from "react";
import type { TripId } from "../domain";
import type { ListedTrip, TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { currentWords } from "./current-words";

/** Object URLs of each listed trip's cover, made while the list shows and revoked when it changes or goes. */
export function useCovers(trips: ListedTrip[], store: TripStore, onError: (report: ErrorReport) => void): Partial<Record<TripId, string>> {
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
          if (run.live) report.current(errorReport(currentWords().errors.showCover(t.summary.name), e));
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
