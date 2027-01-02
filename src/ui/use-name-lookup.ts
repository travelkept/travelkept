/**
 * Looking up names for the open trip's places owed a lookup (spec/features/photo-import.md,
 * "Dealing with the to-do list", "Name places": "Looking up names", "When it looks"). It lives with
 * the open trip: it starts when the trip opens and when the device comes back online, again after
 * a lookup that did not get an answer (1 minute, then 3, then 10, then every 10), and on "Look
 * again now", and it stops when the trip closes. One lookup runs at a time, never while the trip
 * has other work running, and each ask's answer is applied to the trip as it is by then.
 *
 * With "Look up names automatically" Off none of that starts by itself: a lookup already running
 * applies the answer of the ask it has sent and asks nothing more, and the user's "Look up again"
 * is one attempt with no retries. "Look up again" in a log's edit form asks about its one place,
 * whether On or Off.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { applyLookups, placesOwedLookup, type NameLanguage, type Place, type PlaceId, type PoiCandidate, type TripContents } from "../domain";
import type { PointsOfInterest } from "../providers";
import type { TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { retryDelayMs, type LookupStatus } from "./lookup-schedule";
import { useNameLookupChoice } from "./name-lookup-setting";
import type { OpenTrip } from "./open-trip";
import { PLACES_PER_ASK, whyStopped, type NamingOutcome } from "./run-import";
import { lookupTrouble } from "./summary-lines";
import type { Track } from "./UpdateNotice";
import { currentWords } from "./current-words";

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
  /** Whether the app looks names up on its own, read before each ask. */
  lookUpAutomatically: () => boolean;
  /** The trip has an import or other work running, which a lookup waits for. */
  working: boolean;
  track: Track;
  /** Runs a write of the trip after any other of the app's own has finished. */
  inTurn: <T>(write: () => Promise<T>) => Promise<T>;
  onError: (report: ErrorReport) => void;
}

type Why = "busy" | "timeout" | "failed";
// `only` names the places a lookup is held to; `whileOff` marks the user's own lookup while
// automatic lookups are Off, which is shown though they are.
type Phase =
  | { kind: "idle" }
  | { kind: "looking"; only?: ReadonlySet<PlaceId>; whileOff: boolean }
  | { kind: "waiting"; why: Why; found: number; at: number }
  | { kind: "offline" }
  | { kind: "stopped"; why: Why }
  | { kind: "no-network" };

/** One lookup: the places it is held to, if not every place owed one, and whether it is the user's while Off. */
interface Run {
  only?: ReadonlySet<PlaceId>;
  whileOff: boolean;
}

interface Controls {
  /** The user's own lookup, of the places `only` names, or of every place owed one. */
  lookAgain: (only?: ReadonlySet<PlaceId>) => void;
  settingChanged: () => void;
  afterNaming: (naming: NamingOutcome, contents: TripContents) => void;
}

/** The status to show, the number of names the schedule found once it ended, and what the trip page can ask of the lookup. */
export function useNameLookup(deps: LookupDeps, contents: TripContents): { status: LookupStatus; foundNote: number | undefined; offersLookUp: boolean; lookAgain: Controls["lookAgain"]; afterNaming: Controls["afterNaming"] } {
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
    const automatic = () => d.current.lookUpAutomatically();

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

    const waitThenLook = (why: Why) => {
      failures += 1;
      const delay = retryDelayMs(failures);
      clearTimeout(timer);
      setPhase({ kind: "waiting", why, found, at: Date.now() + delay });
      timer = setTimeout(() => { void run({ whileOff: false }); }, delay);
    };

    const offline = () => {
      clearTimeout(timer);
      setPhase({ kind: automatic() ? "offline" : "no-network" });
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

    /** `whileOff` is the user's own lookup while automatic lookups are Off, which being Off does not stop. */
    const attempt = async ({ only, whileOff }: Run) => {
      const wanted = () => owed().filter((p) => only?.has(p.id) ?? true);
      // Turned Off since an automatic run began: it ends once the ask already sent is dealt with.
      const halted = () => !whileOff && !automatic();
      const failed = (why: Why) => {
        if (halted()) finish();
        else if (automatic()) waitThenLook(why);
        else setPhase({ kind: "stopped", why });
      };
      // The places asked about in this run: a place owed since the run began (an Undo, a point saved
      // meanwhile) is asked in the same run, but never one twice, so a run always ends.
      const asked = new Set<PlaceId>();
      for (;;) {
        await idle();
        if (closed()) return;
        const all = wanted().filter((p) => !asked.has(p.id));
        if (all.length === 0 || halted()) {
          finish();
          return;
        }
        if (!d.current.services.isOnline()) {
          offline();
          return;
        }
        setPhase({ kind: "looking", whileOff, ...(only && { only }) });
        for (const p of all) asked.add(p.id);
        for (let i = 0; i < all.length; i += PLACES_PER_ASK) {
          // Whatever was named meanwhile is not asked about.
          const stillOwed = new Set(owed().map((p) => p.id));
          const places = all.slice(i, i + PLACES_PER_ASK).filter((p) => stillOwed.has(p.id));
          if (places.length === 0) continue;
          if (halted()) {
            finish();
            return;
          }
          let answers: PoiCandidate[][];
          try {
            answers = await d.current.services.pointsOfInterest.nearEach(places.map((p) => ({ lat: p.lat, lng: p.lng })), { names: d.current.services.names }, signal);
          } catch (error) {
            if (closed()) return;
            // A network lost while the ask was out is no failure of the service: wait for it to come back.
            if (!d.current.services.isOnline()) {
              if (halted()) finish();
              else offline();
              return;
            }
            const stopped = whyStopped(error);
            if ("busy" in stopped) {
              failed(stopped.busy);
              return;
            }
            // Said once for the schedule, in plain words, with the service's own words a click away.
            if (!said) {
              said = true;
              d.current.onError(errorReport(currentWords().errors.lookUpNames, error, currentWords().errors.sentence(currentWords().errors.lookUpNames, lookupTrouble(error))));
            }
            failed("failed");
            return;
          }
          await idle();
          if (closed()) return;
          try {
            found += await apply(places, answers);
          } catch (error) {
            d.current.onError(errorReport(currentWords().errors.saveNames, error));
            said = true;
            failed("failed");
            return;
          }
        }
      }
    };

    const run = async (what: Run) => {
      if (running || closed()) return;
      running = true;
      try {
        await attempt(what);
      } finally {
        running = false;
      }
    };

    /** A schedule from the start: nothing counted yet, the first wait 1 minute. */
    const begin = (what: Run) => {
      // "Look up again" is not offered while a lookup is on its way, so nothing the user asks is dropped here.
      if (running || closed()) return;
      clearTimeout(timer);
      failures = 0;
      found = 0;
      said = false;
      void run(what);
    };
    const start = () => {
      if (automatic()) begin({ whileOff: false });
    };

    controls.current = {
      // While Off the places are fixed as it begins, so one owed since, as by an Undo, is not asked about.
      lookAgain: (only) => {
        const whileOff = !automatic();
        const scope = only ?? (whileOff ? new Set(owed().map((p) => p.id)) : undefined);
        begin({ whileOff, ...(scope && { only: scope }) });
      },
      // A wait to look again is given up, and a line about the setting as it was goes.
      settingChanged: () => {
        clearTimeout(timer);
        setPhase((now) => (now.kind === "looking" ? now : { kind: "idle" }));
      },
      afterNaming: (naming, contents) => {
        if (!automatic() || running || closed() || placesOwedLookup(contents).length === 0) return;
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

    const stopListening = d.current.services.onOnline(() => {
      // Nothing starts by itself while Off, but "No network" is no longer true.
      setPhase((now) => (now.kind === "no-network" ? { kind: "idle" } : now));
      start();
    });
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

  // Read for the subscription, so turning it On or Off in Settings is acted on at once.
  useNameLookupChoice();
  const automatic = deps.lookUpAutomatically();
  useEffect(() => { controls.current?.settingChanged(); }, [automatic]);

  const only = phase.kind === "looking" ? phase.only : undefined;
  const owedNow = placesOwedLookup(contents);
  const left = owedNow.filter((p) => only?.has(p.id) ?? true).length;
  // Nothing owed is nothing to say, whatever the schedule last said: the user may have named the rest.
  // While looking, the bar counts the places owed now, the rows that say "Looking up": one dismissed or
  // named meanwhile leaves the count, and one put back joins it. An automatic lookup finishing its ask
  // after being turned Off says nothing.
  const status: LookupStatus = left === 0 || phase.kind === "idle" || (phase.kind === "looking" && !phase.whileOff && !automatic) ? { kind: "idle" }
    : phase.kind === "waiting" ? { ...phase, left }
    : phase.kind === "looking" ? { kind: "looking", places: left, ...(only && { only }) }
    : phase;
  return {
    status,
    foundNote,
    // "Look up again" is offered unless a lookup of the places owed one is running or due by itself.
    offersLookUp: owedNow.length === 0 || phase.kind === "idle" || phase.kind === "stopped" || phase.kind === "no-network",
    lookAgain: (places) => { controls.current?.lookAgain(places); },
    afterNaming: (naming, owedContents) => { controls.current?.afterNaming(naming, owedContents); },
  };
}
