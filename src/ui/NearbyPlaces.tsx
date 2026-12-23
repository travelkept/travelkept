import { useEffect, useRef, useState } from "react";
import { nearestCandidates, type PoiCandidate } from "../domain";
import { isOnline } from "../platform";
import { CandidateChips } from "./CandidateChips";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { OpenInMaps } from "./OpenInMaps";
import { whyStopped } from "./run-import";
import { lookupTrouble } from "./summary-lines";

type Lookup =
  | { kind: "idle" }
  | { kind: "looking" }
  | { kind: "found"; candidates: PoiCandidate[] }
  | { kind: "offline" }
  /** `report` only for a failure that is an error: a busy or silent service is not one. */
  | { kind: "trouble"; line: string; report?: ErrorReport };

/**
 * The help under Rename's input: "Nearby places" and "Open in maps" for the place's point
 * (spec/features/timeline.md, "Editing a log", "Help with the name"). What is found lives here and
 * nowhere else, so it goes, and an ask on its way is given up, when this is unmounted.
 */
export function NearbyPlaces({ point, nearby, onChoose }: {
  point: { lat: number; lng: number };
  nearby: (point: { lat: number; lng: number }, signal: AbortSignal) => Promise<PoiCandidate[]>;
  onChoose: (candidate: PoiCandidate) => void;
}) {
  const [lookup, setLookup] = useState<Lookup>({ kind: "idle" });
  const asking = useRef<AbortController>(undefined);
  useEffect(() => () => { asking.current?.abort(); }, []);

  const look = async () => {
    if (!isOnline()) {
      setLookup({ kind: "offline" });
      return;
    }
    const ask = new AbortController();
    asking.current = ask;
    setLookup({ kind: "looking" });
    try {
      const candidates = nearestCandidates(await nearby(point, ask.signal));
      if (!ask.signal.aborted) setLookup({ kind: "found", candidates });
    } catch (error) {
      if (ask.signal.aborted) return;
      // A network lost while the ask was out is no failure of the service.
      if (!isOnline()) {
        setLookup({ kind: "offline" });
        return;
      }
      const line = `Couldn't look up nearby places: ${lookupTrouble(error)}.`;
      setLookup({ kind: "trouble", line, ...(!("busy" in whyStopped(error)) && { report: errorReport("Couldn't look up nearby places", error, line) }) });
    }
  };

  return (
    <div className="rename-helpers">
      <div className="todo-actions rename-helper-buttons">
        <button type="button" className="secondary" disabled={lookup.kind === "looking"} onClick={() => { void look(); }}>Nearby places</button>
        <OpenInMaps point={point} className="secondary" />
      </div>
      <div role="status">
        {lookup.kind === "looking" && <p className="field-note rename-looking"><span className="lookup-spinner" aria-hidden="true" />Looking up nearby places</p>}
        {lookup.kind === "found" && lookup.candidates.length === 0 && <p className="field-note">No nearby place found</p>}
        {lookup.kind === "offline" && <p className="field-note">No network, so nearby places can't be looked up.</p>}
        {lookup.kind === "trouble" && <p className="field-note">{lookup.line}</p>}
      </div>
      {lookup.kind === "trouble" && lookup.report && <ErrorDetails report={lookup.report} />}
      {lookup.kind === "found" && lookup.candidates.length > 0 && (
        <div className="todo-actions">
          <CandidateChips
            candidates={lookup.candidates}
            disabled={false}
            onChoose={(providerId) => {
              const candidate = lookup.candidates.find((c) => c.providerId === providerId);
              if (candidate) onChoose(candidate);
            }}
          />
        </div>
      )}
    </div>
  );
}
