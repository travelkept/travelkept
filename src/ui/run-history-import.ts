/**
 * Importing a location history into a trip, from reading the file to saving (spec/features/
 * location-history.md): the photos still without a place are placed, then the new places made from
 * stays are named as an import names its own. The file's part covering the trip's days is then kept
 * on the device for later photo imports.
 */
import { keepHistory, placeFromHistory, type HistoryPlacement, type KeptHistory, type LocationHistory, type TripContents } from "../domain";
import { readLocationHistory } from "../providers";
import type { KeptRead, TripFile, TripStore } from "../storage";
import { markOwed, nameAndSave, type NamingDeps, type NamingOutcome } from "./run-import";

export interface HistoryOutcome {
  summary: HistoryPlacement["summary"];
  /** The trip's span as dates are told, without the margin; absent for a trip with nothing in it. */
  span: HistoryPlacement["span"];
  naming: NamingOutcome;
  /** The trip as saved. */
  contents: TripContents;
  /** The days a history is kept for, from this import or an earlier one. */
  kept?: { days: KeptHistory["days"] };
  /** Why what was kept before cannot be read; it is left as it is. */
  keptError?: unknown;
  /** Why this file's part could not be kept. */
  keepError?: unknown;
}

export interface HistoryDeps extends NamingDeps {
  contents: TripContents;
  /** Fields of trip.json this app does not know, kept as they are when it is saved. */
  unknown?: TripFile["unknown"];
  store: TripStore;
  now: number;
  /** What the device keeps for the trip, as `TripStore.keptHistory` gave it. */
  keptHistory?: KeptRead | undefined;
}

/**
 * A file that cannot be read throws before anything is saved, so the trip stays as it was. Only
 * places made from a stay are looked up: a point on a railway would take the name of whatever is
 * beside it (spec/features/location-history.md, "What the app does").
 */
export async function runHistoryImport(file: File, deps: HistoryDeps): Promise<HistoryOutcome> {
  const { contents, store } = deps;
  const history = readLocationHistory(await file.text());
  const placement = placeFromHistory(contents, history, deps.now);
  const { summary, span } = placement;
  let saved = contents;
  let naming: NamingOutcome = { named: 0, toName: 0 };
  if (summary.fromHistory + summary.estimated > 0) {
    const unknown = deps.unknown ?? new Map<string, never>();
    // Only the places made from a stay are asked about, so only they are saved owed a lookup.
    const stays = new Set(placement.fromStay);
    const marked = markOwed(contents, placement.contents, stays);
    await store.save({ contents: marked, unknown });
    ({ contents: saved, naming } = await nameAndSave(contents, marked, { ...deps, store }, unknown, stays));
  }
  // Last, after the trip and its names, so a failure to keep costs nothing that was placed.
  return { summary, span, naming, contents: saved, ...(await keep(saved, history, deps)) };
}

async function keep(contents: TripContents, history: LocationHistory, { store, keptHistory }: HistoryDeps): Promise<Pick<HistoryOutcome, "kept" | "keptError" | "keepError">> {
  if (keptHistory && !keptHistory.ok) return { keptError: keptHistory.error };
  const earlier = keptHistory?.kept;
  const next = keepHistory(contents, history, earlier);
  if (!next) return {};
  if (next !== earlier) {
    try {
      await store.keepHistory(contents.trip.id, next);
    } catch (keepError) {
      // What was kept before stays as it was, and is still shown beside the error.
      return { keepError, ...(earlier && { kept: { days: earlier.days } }) };
    }
  }
  return { kept: { days: next.days } };
}
