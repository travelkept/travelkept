import type { PlaceId } from "../domain";
import type { Language } from "./language";
import { wordsFor } from "./words";

/**
 * Looking up names on the to-do list (spec/features/photo-import.md, "Dealing with the to-do list",
 * "Name places": "When it looks" and "One status line"). Pure: the clock is given, never read, so
 * the countdown is the same however often it is asked.
 */

const MINUTE = 60_000;
/** How long to wait after the first, second and third lookup in a row that did not get an answer. */
const DELAYS_MS = [1 * MINUTE, 3 * MINUTE, 10 * MINUTE];

/**
 * How long to wait before looking again after `failures` lookups in a row that were busy, did not
 * answer or failed: 1 minute, then 3, then 10, then every 10 minutes.
 */
export function retryDelayMs(failures: number): number {
  return DELAYS_MS[Math.min(Math.max(failures, 1), DELAYS_MS.length) - 1] ?? 10 * MINUTE;
}

/** A wait as the status line counts it down, "m:ss"; "0:00" once it is over. */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Where looking up names stands. */
export type LookupStatus =
  /** Nothing to look up, or nothing to say. */
  | { kind: "idle" }
  /** An ask is out for `places` places; `only` names them when they are not every place owed one. */
  | { kind: "looking"; places: number; only?: ReadonlySet<PlaceId> }
  /** `found` names were found since the schedule began, `left` places are still to look up, and the next look is at `at` (ms since the epoch). */
  | { kind: "waiting"; why: "busy" | "timeout" | "failed"; found: number; left: number; at: number }
  | { kind: "offline" }
  /** The user's own lookup, made while automatic lookups are Off, got no answer; nothing looks again by itself. */
  | { kind: "stopped"; why: "busy" | "timeout" | "failed" }
  /** The same, for want of a network. */
  | { kind: "no-network" };

/** The status line's words at `now`; undefined when there is no line. */
export function statusText(language: Language, status: LookupStatus, now: number): string | undefined {
  const words = wordsFor(language).lookup;
  switch (status.kind) {
    case "idle":
      return undefined;
    case "looking":
      return words.looking(status.places);
    case "offline":
      return words.offline;
    case "no-network":
      return words.noNetwork;
    case "stopped":
      return words[status.why];
    case "waiting": {
      const again = countdown(status.at - now);
      return status.found > 0 ? words.foundSoFar(status.found, status.left, again) : words.againAfter(words[status.why], again);
    }
  }
}

/** What a row owed a lookup says while the status is this one; undefined when it says nothing of looking up. */
export function rowWords(language: Language, status: LookupStatus): string | undefined {
  const words = wordsFor(language).lookup;
  switch (status.kind) {
    case "idle":
    case "stopped":
    case "no-network":
      return undefined;
    case "looking":
      return words.rowLooking;
    case "waiting":
      return words.rowWaiting;
    case "offline":
      return words.rowOffline;
  }
}
