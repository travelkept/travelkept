import type { PlaceId } from "../domain";
import { plural } from "./format";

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

const WHY = { busy: "The place-lookup service is busy", timeout: "The place-lookup service didn't answer", failed: "Couldn't look up names" } as const;

/** The status line's words at `now`; undefined when there is no line. */
export function statusText(status: LookupStatus, now: number): string | undefined {
  switch (status.kind) {
    case "idle":
      return undefined;
    case "looking":
      return `Looking up names for ${String(status.places)} ${plural(status.places, "place", "places")}…`;
    case "offline":
      return "No network, will look again when connected";
    case "no-network":
      return "No network";
    case "stopped":
      return WHY[status.why];
    case "waiting": {
      const again = `looking again in ${countdown(status.at - now)}`;
      return status.found > 0 ? `Found ${String(status.found)} ${plural(status.found, "name", "names")}, ${String(status.left)} left · ${again}` : `${WHY[status.why]}, ${again}`;
    }
  }
}

/** What a row owed a lookup says while the status is this one; undefined when it says nothing of looking up. */
export function rowWords(status: LookupStatus): string | undefined {
  switch (status.kind) {
    case "idle":
    case "stopped":
    case "no-network":
      return undefined;
    case "looking":
      return "Looking up";
    case "waiting":
      return "Waiting";
    case "offline":
      return "Waiting for network";
  }
}
