import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { countdown, retryDelayMs, rowWords, statusText, type LookupStatus } from "./lookup-schedule";

// Looking up names on the to-do list (spec/features/photo-import.md, "Dealing with the to-do
// list", "Name places": "When it looks" and "One status line"). The rules with many cases are
// here; what a user sees of them is in tests/e2e/both-lookup-names.spec.ts.
//
// Signatures, from src/ui/lookup-schedule.ts (pure: no clock of its own, `now` is given):
//
//   // How long to wait before looking again after `failures` lookups in a row that were busy,
//   // did not answer or failed (1 for the first): 1 minute, then 3, then 10, then every 10.
//   function retryDelayMs(failures: number): number
//   // A wait as the status line counts it down: "m:ss" ("0:59", "2:59", "10:00"); "0:00" once due.
//   function countdown(ms: number): string
//   // Where looking up stands:
//   type LookupStatus =
//     | { kind: "idle" }                                  // nothing to look up, or nothing to say
//     | { kind: "looking"; places: number }               // an ask is out for `places` places
//     | { kind: "waiting"; why: "busy" | "timeout" | "failed"; found: number; left: number; at: number }
//                                                         // `at`: when it looks again, in ms since the epoch
//     | { kind: "offline" }
//   // The status line's words at `now`, undefined when there is no line.
//   function statusText(language: Language, status: LookupStatus, now: number): string | undefined
//   // What a row owed a lookup says in that status, undefined when it says nothing of looking up.
//   function rowWords(language: Language, status: LookupStatus): string | undefined

const MINUTE = 60_000;
const now = Date.UTC(2026, 11, 15, 9, 0, 0);
const waiting = (why: "busy" | "timeout" | "failed", found: number, left: number, inMs: number): LookupStatus => ({ kind: "waiting", why, found, left, at: now + inMs });

describe("retryDelayMs", () => {
  // "again after 1 minute, then 3, then 10, then every 10 minutes".
  it("waits 1 minute after the first lookup that did not answer, then 3, then 10, then every 10", () => {
    expect([1, 2, 3, 4, 5, 6].map(retryDelayMs)).toEqual([1, 3, 10, 10, 10, 10].map((m) => m * MINUTE));
  });

  it("never waits less after more failures, nor more than 10 minutes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000 }), (n) => {
        expect(retryDelayMs(n + 1)).toBeGreaterThanOrEqual(retryDelayMs(n));
        expect(retryDelayMs(n)).toBeLessThanOrEqual(10 * MINUTE);
        expect(retryDelayMs(n)).toBeGreaterThanOrEqual(MINUTE);
      }),
    );
  });
});

describe("countdown", () => {
  it.each([
    [59_000, "0:59"],
    [60_000, "1:00"],
    [61_000, "1:01"],
    [179_000, "2:59"],
    [180_000, "3:00"],
    [9_000, "0:09"],
    [600_000, "10:00"],
    [0, "0:00"],
  ])("shows %i ms as %s", (ms, text) => {
    expect(countdown(ms)).toBe(text);
  });

  it("shows a wait already over as 0:00, never a negative time", () => {
    expect(countdown(-1)).toBe("0:00");
    expect(countdown(-90_000)).toBe("0:00");
  });

  it("always reads as minutes and two-digit seconds, and only counts down as time passes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10 * MINUTE }), fc.integer({ min: 0, max: 10 * MINUTE }), (a, b) => {
        expect(countdown(a)).toMatch(/^\d{1,2}:[0-5]\d$/);
        const seconds = (t: string) => {
          const [m = "0", s = "0"] = t.split(":");
          return Number(m) * 60 + Number(s);
        };
        if (a <= b) expect(seconds(countdown(a))).toBeLessThanOrEqual(seconds(countdown(b)));
        // Within a second of the wait itself.
        expect(Math.abs(seconds(countdown(a)) * 1000 - a)).toBeLessThan(1000);
      }),
    );
  });
});

describe("statusText", () => {
  it("has no line when there is nothing to say", () => {
    expect(statusText("en", { kind: "idle" }, now)).toBeUndefined();
  });

  // "looking: ... "Looking up names for 3 places…"".
  it("says how many places it is looking up names for", () => {
    expect(statusText("en", { kind: "looking", places: 3 }, now)).toBe("Looking up names for 3 places…");
    expect(statusText("en", { kind: "looking", places: 1 }, now)).toBe("Looking up names for 1 place…");
  });

  // "busy, before anything was found: ... "The place-lookup service is busy, looking again in 0:59"".
  it("says the service is busy and counts down to the next look, before anything was found", () => {
    expect(statusText("en", waiting("busy", 0, 3, 59_000), now)).toBe("The place-lookup service is busy, looking again in 0:59");
    expect(statusText("en", waiting("busy", 0, 3, MINUTE), now)).toBe("The place-lookup service is busy, looking again in 1:00");
    expect(statusText("en", waiting("busy", 0, 3, 10 * MINUTE), now)).toBe("The place-lookup service is busy, looking again in 10:00");
  });

  it("counts down as time passes, by the clock it is given", () => {
    const status = waiting("busy", 0, 3, MINUTE);
    expect(statusText("en", status, now + 1000)).toBe("The place-lookup service is busy, looking again in 0:59");
    expect(statusText("en", status, now + 50_000)).toBe("The place-lookup service is busy, looking again in 0:10");
    expect(statusText("en", status, now + MINUTE)).toBe("The place-lookup service is busy, looking again in 0:00");
  });

  // "not answering, before anything was found: the same bar, "The place-lookup service didn't answer, looking again in 0:59"".
  it("says the service didn't answer", () => {
    expect(statusText("en", waiting("timeout", 0, 2, 59_000), now)).toBe("The place-lookup service didn't answer, looking again in 0:59");
  });

  // "failed for another reason, before anything was found: the same bar, "Couldn't look up names, looking again in 0:59"".
  it("says it couldn't look up names after another failure", () => {
    expect(statusText("en", waiting("failed", 0, 2, 59_000), now)).toBe("Couldn't look up names, looking again in 0:59");
  });

  // "after some places were named and others are left, whatever stopped the rest: "Found 2 names,
  // 3 left · looking again in 2:59"".
  it.each(["busy", "timeout", "failed"] as const)("says how many were found and are left once some were named, whatever stopped the rest (%s)", (why) => {
    expect(statusText("en", waiting(why, 2, 3, 179_000), now)).toBe("Found 2 names, 3 left · looking again in 2:59");
  });

  it("says one name in the singular", () => {
    expect(statusText("en", waiting("busy", 1, 1, 59_000), now)).toBe("Found 1 name, 1 left · looking again in 0:59");
  });

  // "offline: "No network, will look again when connected"".
  it("says it will look again when connected, offline", () => {
    expect(statusText("en", { kind: "offline" }, now)).toBe("No network, will look again when connected");
  });

  // "A busy service, or one that does not answer, is never shown as an error": the line is all,
  // in the app's own words, whatever the counts and the wait.
  it("over any counts and waits: says found and left once something was found, else why, and the countdown", () => {
    const why = { busy: "The place-lookup service is busy", timeout: "The place-lookup service didn't answer", failed: "Couldn't look up names" };
    fc.assert(
      fc.property(fc.constantFrom("busy" as const, "timeout" as const, "failed" as const), fc.nat(20), fc.integer({ min: 1, max: 20 }), fc.integer({ min: 0, max: 10 * MINUTE }), (kind, found, left, inMs) => {
        const text = statusText("en", waiting(kind, found, left, inMs), now);
        const wait = `looking again in ${countdown(inMs)}`;
        expect(text).toBe(found > 0 ? `Found ${String(found)} ${found === 1 ? "name" : "names"}, ${String(left)} left · ${wait}` : `${why[kind]}, ${wait}`);
      }),
    );
  });
});

describe("rowWords", () => {
  // "those rows say "Looking up""; "the rows say "Waiting""; "the rows say "Waiting for network"".
  it("says what looking up is doing about a row owed a lookup", () => {
    expect(rowWords("en", { kind: "looking", places: 3 })).toBe("Looking up");
    expect(rowWords("en", waiting("busy", 0, 3, MINUTE))).toBe("Waiting");
    expect(rowWords("en", waiting("timeout", 0, 3, MINUTE))).toBe("Waiting");
    expect(rowWords("en", waiting("failed", 2, 3, MINUTE))).toBe("Waiting");
    expect(rowWords("en", { kind: "offline" })).toBe("Waiting for network");
  });

  it("says nothing of looking up when nothing is going on", () => {
    expect(rowWords("en", { kind: "idle" })).toBeUndefined();
  });
});

// photo-import.md, "One status line", while "Look up names automatically" is Off: what happened,
// with no countdown and nothing of looking again.
describe("statusText for a lookup that will not be tried again by itself", () => {
  it.each([
    ["busy", "The place-lookup service is busy"],
    ["timeout", "The place-lookup service didn't answer"],
    ["failed", "Couldn't look up names"],
  ] as const)("says only what happened when %s", (why, words) => {
    expect(statusText("en", { kind: "stopped", why }, 0)).toBe(words);
  });

  it("says only that there is no network", () => {
    expect(statusText("en", { kind: "no-network" }, 0)).toBe("No network");
  });
});
