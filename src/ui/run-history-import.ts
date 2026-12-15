/**
 * Importing a location history into a trip, from reading the file to saving (spec/features/
 * location-history.md): the photos still without a place are placed, then the new places made from
 * stays are named as an import names its own. Nothing of the file is kept.
 */
import { placeFromHistory, type HistoryPlacement, type TripContents } from "../domain";
import { readLocationHistory } from "../providers";
import type { TripFile, TripStore } from "../storage";
import { markOwed, nameAndSave, type NamingDeps, type NamingOutcome } from "./run-import";

export interface HistoryOutcome {
  summary: HistoryPlacement["summary"];
  /** The trip's span as dates are told, without the margin; absent for a trip with nothing in it. */
  span: HistoryPlacement["span"];
  naming: NamingOutcome;
  /** The trip as saved. */
  contents: TripContents;
}

export interface HistoryDeps extends NamingDeps {
  contents: TripContents;
  /** Fields of trip.json this app does not know, kept as they are when it is saved. */
  unknown?: TripFile["unknown"];
  store: TripStore;
  now: number;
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
  if (summary.fromHistory + summary.estimated === 0) return { summary, span, naming: { named: 0, toName: 0 }, contents };

  const unknown = deps.unknown ?? new Map<string, never>();
  // Only the places made from a stay are asked about, so only they are saved owed a lookup.
  const stays = new Set(placement.fromStay);
  const marked = markOwed(contents, placement.contents, stays);
  await store.save({ contents: marked, unknown });
  const { contents: saved, naming } = await nameAndSave(contents, marked, { ...deps, store }, unknown, stays);
  return { summary, span, naming, contents: saved };
}
