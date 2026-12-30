/**
 * The address names the open trip as `?trip=<id>` (spec/features/trips.md, "Several trips"), beside
 * whatever else it holds, such as development's switches.
 */

/** The trip the address's query names, if any. */
export function tripInAddress(search: string): string | undefined {
  return new URLSearchParams(search).get("trip") ?? undefined;
}

/**
 * `search` naming `id` as the open trip, or no trip, with every other part kept as it was written.
 * Built by hand rather than with URLSearchParams, which would rewrite a bare switch such as
 * "?update-ready" as "update-ready=".
 */
export function withTrip(search: string, id: string | undefined): string {
  const others = search
    .replace(/^\?/, "")
    .split("&")
    .filter((part) => part !== "" && part.split("=")[0] !== "trip");
  const parts = id === undefined ? others : [...others, `trip=${encodeURIComponent(id)}`];
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** Why the trip an address named was not opened. */
export type Unopened = "absent" | "binned";

export const unopenedWords: Record<Unopened, string> = {
  absent: "That trip isn't on this device",
  binned: "That trip is in Recently deleted",
};
