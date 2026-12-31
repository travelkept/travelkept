/**
 * Looking up names for the open trip's places owed a lookup (spec/features/photo-import.md,
 * "Dealing with the to-do list", "Name places": "Looking up names", "When it looks"). It lives with
 * the open trip: it starts when the trip opens and when the device comes back online, again after
 * a lookup that did not get an answer (1 minute, then 3, then 10, then every 10), and on "Look
 * again now", and it stops when the trip closes. One lookup runs at a time, never while the trip
 * has other work running, and each ask's answer is applied to the trip as it is by then.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { applyLookups, placesOwedLookup, type NameLanguage, type Place, type PlaceId, type PoiCandidate, type TripContents } from "../domain";
import type { PointsOfInterest } from "../providers";
import type { TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { retryDelayMs, type LookupStatus } from "./lookup-schedule";
import type { OpenTrip } from "./open-trip";
import { PLACES_PER_ASK, whyStopped, type NamingOutcome } from "./run-import";
import { lookupTrouble } from "./summary-lines";
import type { Track } from "./UpdateNotice";

/** How long the note of the names found stays on the trip page. */
const NOTE_MS = 5000;

export interface LookupDeps {
  /** The trip as last known, which an answer is applied to. */
  latest: RefObject<OpenTrip>;
  setTrip: (trip: OpenTrip) => void;
  services: {
    store: TripStore;
    pointsOfInterest: PointsOfInterest;
    names: NameLanguage;
    isOnline: () => boolean;
    onOnline: (callback: () => void) => () => void;
  };
  /** The trip has an import or other work running, which a lookup waits for. */
  working: boolean;
  track: Track;
  /** Runs a write of the trip after any other of the app's own has finished. */
  inTurn: <T>(write: () => Promise<T>) => Promise<T>;
  onError: (report: ErrorReport) => void;
}

type Phase = { kind: "idle" } | { kind: "looking" } | { kind: "waiting"; why: "busy" | "timeout" | "failed"; found: number; at: number } | { kind: "offline" };

interface Controls {
  lookAgain: () => void;
  afterNaming: (naming: NamingOutcome, contents: TripContents) => void;
}

/** The status to show, the number of names the schedule found once it ended, and what the trip page can ask of the lookup. */
export function useNameLookup(deps: LookupDeps, contents: TripContents): { status: LookupStatus; foundNote: number | undefined; lookAgain: () => void; afterNaming: Controls["afterNaming"] } {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [foundNote, setFoundNote] = useState<number>();
  const d = useRef(deps);
  d.current = deps;
  const controls = useRef<Controls>(undefined);
  const idleWaiters = useRef<(() => void)[]>([]);

  // Work that ended lets a lookup that waited for it go on.
  useEffect(() => {
    if (!deps.working) for (const wake of idleWaiters.current.splice(0)) wake();
  }, [deps.working]);

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    // A function, since the flag changes while an await is pending, which narrowing cannot see.
    const closed = () => signal.aborted;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let noteTimer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    // Lookups in a row that did not get an answer, the names found since the schedule began, and
    // whether its error was said: all start over when it does.
    let failures = 0;
    let found = 0;
    let said = false;

    const idle = (): Promise<void> => (d.current.working ? new Promise((resolve) => { idleWaiters.current.push(resolve); }) : Promise.resolve());
    const latest = () => d.current.latest.current;
    const owed = () => placesOwedLookup(latest().file.contents);

    const finish = () => {
      setPhase({ kind: "idle" });
      if (found > 0) {
        setFoundNote(found);
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => { setFoundNote(undefined); }, NOTE_MS);
      }
      failures = 0;
      found = 0;
    };

    const waitThenLook = (why: "busy" | "timeout" | "failed") => {
      failures += 1;
      const delay = retryDelayMs(failures);
      clearTimeout(timer);
      setPhase({ kind: "waiting", why, found, at: Date.now() + delay });
      timer = setTimeout(() => { void run(); }, delay);
    };

    /** Applies one ask's answers to the trip as it is now and saves them; returns how many places got a name. */
    const apply = (places: readonly Place[], answers: readonly PoiCandidate[][]): Promise<number> => d.current.inTurn(async () => {
      const current = latest();
      const before = current.file.contents;
      const next = applyLookups(before, new Map(places.map((p, i) => [p.id, answers[i] ?? []])));
      if (!next.places.some((p, i) => p !== before.places[i])) return 0;
      const unnamed = new Set(before.places.filter((p) => p.name === undefined).map((p) => p.id));
      const named = next.places.filter((p) => p.name !== undefined && unnamed.has(p.id)).length;
      const written = await d.current.track(d.current.services.store.save({ contents: next, unknown: current.file.unknown }, before));
      const saved = { ...current, file: { ...current.file, contents: written } };
      d.current.latest.current = saved;
      d.current.setTrip(saved);
      return named;
    });

    const attempt = async () => {
      // The places asked about in this run: a place owed since the run began (an Undo, a point saved
      // meanwhile) is asked in the same run, but never one twice, so a run always ends.
      const asked = new Set<PlaceId>();
      for (;;) {
        await idle();
        if (closed()) return;
        const all = owed().filter((p) => !asked.has(p.id));
        if (all.length === 0) {
          finish();
          return;
        }
        if (!d.current.services.isOnline()) {
          clearTimeout(timer);
          setPhase({ kind: "offline" });
          return;
        }
        setPhase({ kind: "looking" });
        for (const p of all) asked.add(p.id);
        for (let i = 0; i < all.length; i += PLACES_PER_ASK) {
          // Whatever was named meanwhile is not asked about.
          const stillOwed = new Set(owed().map((p) => p.id));
          const places = all.slice(i, i + PLACES_PER_ASK).filter((p) => stillOwed.has(p.id));
          if (places.length === 0) continue;
          let answers: PoiCandidate[][];
          try {
            answers = await d.current.services.pointsOfInterest.nearEach(places.map((p) => ({ lat: p.lat, lng: p.lng })), { names: d.current.services.names }, signal);
          } catch (error) {
            if (closed()) return;
            // A network lost while the ask was out is no failure of the service: wait for it to come back.
            if (!d.current.services.isOnline()) {
              clearTimeout(timer);
              setPhase({ kind: "offline" });
              return;
            }
            const stopped = whyStopped(error);
            if ("busy" in stopped) {
              waitThenLook(stopped.busy);
              return;
            }
            // Said once for the schedule, in plain words, with the service's own words a click away.
            if (!said) {
              said = true;
              d.current.onError(errorReport("Couldn't look up names", error, `Couldn't look up names: ${lookupTrouble(error)}.`));
            }
            waitThenLook("failed");
            return;
          }
          await idle();
          if (closed()) return;
          try {
            found += await apply(places, answers);
          } catch (error) {
            d.current.onError(errorReport("Couldn't save the names", error));
            said = true;
            waitThenLook("failed");
            return;
          }
        }
      }
    };

    const run = async () => {
      if (running || closed()) return;
      running = true;
      try {
        await attempt();
      } finally {
        running = false;
      }
    };

    /** A schedule from the start: nothing counted yet, the first wait 1 minute. */
    const start = () => {
      // Safe for "Look up again" too: its button shows only when nothing is owed, so none is running.
      if (running || closed()) return;
      clearTimeout(timer);
      failures = 0;
      found = 0;
      said = false;
      void run();
    };

    controls.current = {
      lookAgain: start,
      afterNaming: (naming, contents) => {
        if (running || closed() || placesOwedLookup(contents).length === 0) return;
        if (naming.offline === true) {
          clearTimeout(timer);
          setPhase({ kind: "offline" });
        } else if (naming.busy !== undefined || naming.error !== undefined) {
          // The summary has said what failed, so it is not said again.
          failures = 0;
          found = 0;
          said = true;
          waitThenLook(naming.busy ?? "failed");
        }
      },
    };

    const stopListening = d.current.services.onOnline(start);
    // Not at once: a development build mounts, unmounts and mounts again, and one ask is enough.
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) start(); });
    return () => {
      cancelled = true;
      stop.abort();
      clearTimeout(timer);
      clearTimeout(noteTimer);
      stopListening();
      controls.current = undefined;
    };
  }, []);

  const left = placesOwedLookup(contents).length;
  // Nothing owed is nothing to say, whatever the schedule last said: the user may have named the rest.
  // While looking, the bar counts the places owed now, the rows that say "Looking up": one dismissed or
  // named meanwhile leaves the count, and one put back joins it.
  const status: LookupStatus = left === 0 || phase.kind === "idle" ? { kind: "idle" } : phase.kind === "waiting" ? { ...phase, left } : phase.kind === "looking" ? { kind: "looking", places: left } : phase;
  return {
    status,
    foundNote,
    lookAgain: () => { controls.current?.lookAgain(); },
    afterNaming: (naming, owedContents) => { controls.current?.afterNaming(naming, owedContents); },
  };
}
