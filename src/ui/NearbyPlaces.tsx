import { useCallback, useEffect, useRef, useState } from "react";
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

/** What is near a point; `afresh` asks the service again rather than take what the device keeps. */
export type Nearby = (point: { lat: number; lng: number }, signal: AbortSignal, afresh?: boolean) => Promise<PoiCandidate[]>;

/**
 * One ask at a time of what is near a point, and where it stands. An ask on its way is given up
 * when the caller is unmounted.
 */
export function useNearbyLookup(nearby: Nearby) {
  const [lookup, setLookup] = useState<Lookup>({ kind: "idle" });
  const asking = useRef<AbortController>(undefined);
  useEffect(() => () => { asking.current?.abort(); }, []);

  const look = useCallback(async (point: { lat: number; lng: number }, afresh?: boolean) => {
    if (!isOnline()) {
      setLookup({ kind: "offline" });
      return;
    }
    const ask = new AbortController();
    asking.current = ask;
    setLookup({ kind: "looking" });
    try {
      const candidates = await nearby(point, ask.signal, afresh);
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
  }, [nearby]);
  return { lookup, look };
}

/** The lines while the ask waits, offline, busy or failed, and when `saysNone` that nothing was found. */
export function NearbyStatus({ lookup, saysNone }: { lookup: Lookup; saysNone: boolean }) {
  return (
    <>
      <div role="status">
        {lookup.kind === "looking" && <p className="field-note rename-looking"><span className="lookup-spinner" aria-hidden="true" />Looking up nearby places</p>}
        {saysNone && lookup.kind === "found" && lookup.candidates.length === 0 && <p className="field-note">No nearby place found</p>}
        {lookup.kind === "offline" && <p className="field-note">No network, so nearby places can't be looked up.</p>}
        {lookup.kind === "trouble" && <p className="field-note">{lookup.line}</p>}
      </div>
      {lookup.kind === "trouble" && lookup.report && <ErrorDetails report={lookup.report} />}
    </>
  );
}

/**
 * The help under Rename's input: "Nearby places" and "Open in maps" for the place's point
 * (spec/features/timeline.md, "Editing a log", "Help with the name"). What is found lives here and
 * nowhere else, so it goes, and an ask on its way is given up, when this is unmounted.
 */
export function NearbyPlaces({ point, nearby, onChoose }: {
  point: { lat: number; lng: number };
  nearby: Nearby;
  onChoose: (candidate: PoiCandidate) => void;
}) {
  const { lookup, look } = useNearbyLookup(nearby);
  const found = lookup.kind === "found" ? nearestCandidates(lookup.candidates) : [];

  return (
    <div className="rename-helpers">
      <div className="todo-actions rename-helper-buttons">
        <button type="button" className="secondary" disabled={lookup.kind === "looking"} onClick={() => { void look(point, lookup.kind === "found"); }}>Nearby places</button>
        <OpenInMaps point={point} className="secondary" />
      </div>
      <NearbyStatus lookup={lookup} saysNone />
      {found.length > 0 && (
        <div className="todo-actions">
          <CandidateChips
            candidates={found}
            disabled={false}
            onChoose={(providerId) => {
              const candidate = found.find((c) => c.providerId === providerId);
              if (candidate) onChoose(candidate);
            }}
          />
        </div>
      )}
    </div>
  );
}
