/**
 * Naming the places an import made from nearby points of interest (spec/features/photo-import.md,
 * "Placing photos", "Dealing with the to-do list", "Name places"; spec/features/map.md, "Editing a
 * place"). Asking the service is a provider's job; this decides what its answer means.
 */
import type { TripContents } from "./import";
import type { Log, Place, PlaceId, PoiCandidate } from "./model";

/**
 * A first rule, to tune on real trips (spec/open-questions.md, "When one nearby candidate is
 * clearly the likely one"): exactly one candidate this close names the place.
 */
const CLEAR_METERS = 30;
/** Whether a candidate is close enough to name a place if it is the only one that close. */
export const isCloseEnough = (c: PoiCandidate) => c.distanceMeters <= CLEAR_METERS;
/** How many candidates an unnamed place keeps to choose from. */
const KEPT = 5;

type NameChoice = { kind: "named"; candidate: PoiCandidate } | { kind: "choose"; candidates: PoiCandidate[] } | { kind: "none" };

/**
 * What to do with a new place given what was found near it. The app does not guess between
 * several close candidates: photo coordinates are often tens of meters off.
 */
export function chooseName(candidates: readonly PoiCandidate[]): NameChoice {
  if (candidates.length === 0) return { kind: "none" };
  const close = candidates.filter(isCloseEnough);
  const [only] = close;
  if (only && close.length === 1) return { kind: "named", candidate: only };
  const nearest = [...candidates].sort((a, b) => a.distanceMeters - b.distanceMeters || compare(a.name, b.name));
  return { kind: "choose", candidates: nearest.slice(0, KEPT) };
}

/** An empty name is no name (spec/trip-format.md, "trip.json"). */
const unnamed = (place: Place) => !place.name;

/** Whether a place waits for a name: it has none and candidates to choose from. */
export const awaitsName = (place: Place) => unnamed(place) && (place.candidates?.length ?? 0) > 0;

/**
 * The places to name, in the order of their first visits. Worked out from the place, never recorded
 * on its logs: only logs holding photos count, so a place with none at it is not listed, and once a
 * place has a name its candidates are ignored, whatever left them there.
 */
export function placesToName(contents: TripContents): Place[] {
  const withPhotos = new Set(contents.photos.map((p) => p.logId));
  const firstVisit = new Map<PlaceId, Log>();
  for (const log of contents.logs) {
    if (log.placeId === undefined || !withPhotos.has(log.id)) continue;
    const seen = firstVisit.get(log.placeId);
    if (!seen || byTime(log, seen) < 0) firstVisit.set(log.placeId, log);
  }
  return contents.places
    .flatMap((place) => {
      const first = awaitsName(place) ? firstVisit.get(place.id) : undefined;
      return first ? [{ place, first }] : [];
    })
    .sort((a, b) => byTime(a.first, b.first) || compare(a.place.id, b.place.id))
    .map(({ place }) => place);
}

/** The new inferred places an import made, in the time order of their first logs. */
export function placesMadeBy(before: TripContents, after: TripContents): Place[] {
  const known = new Set(before.places.map((p) => p.id));
  const first = new Map<PlaceId, Log>();
  for (const log of after.logs) {
    if (log.placeId === undefined) continue;
    const seen = first.get(log.placeId);
    if (!seen || byTime(log, seen) < 0) first.set(log.placeId, log);
  }
  return after.places
    .filter((p) => !known.has(p.id) && p.source === "inferred")
    .sort((a, b) => {
      const [x, y] = [first.get(a.id), first.get(b.id)];
      return (x && y ? byTime(x, y) : 0) || compare(a.id, b.id);
    });
}

/**
 * Applies what the service found near places an import made. A place that already has a name is
 * never touched, so a name the user gave is never overwritten; one with a single clear candidate
 * takes its name and identifier; one with several keeps the nearest, unnamed; the point and the
 * source stay as the photos gave them.
 */
export function nameImportedPlaces(contents: TripContents, found: ReadonlyMap<PlaceId, readonly PoiCandidate[]>): TripContents {
  const places = contents.places.map((place) => {
    const candidates = found.get(place.id);
    if (!candidates || !unnamed(place)) return place;
    const choice = chooseName(candidates);
    switch (choice.kind) {
      case "none":
        return place;
      case "named":
        return { ...withoutCandidates(place), name: choice.candidate.name, providerId: choice.candidate.providerId };
      case "choose":
        return { ...place, candidates: choice.candidates };
    }
  });
  return { ...contents, places };
}

/**
 * Choosing a candidate on the to-do list: the place takes its name and the provider's identifier,
 * keeping its point and source, and its candidates go. Throws for what the list never offers.
 */
export function nameFromCandidate(contents: TripContents, placeId: PlaceId, providerId: string): TripContents {
  const place = contents.places.find((p) => p.id === placeId);
  if (!place) throw new Error(`no place ${placeId}`);
  const chosen = place.candidates?.find((c) => c.providerId === providerId);
  if (!chosen) throw new Error(`place ${placeId} does not offer ${providerId}`);
  const named = { ...withoutCandidates(place), name: chosen.name, providerId: chosen.providerId };
  return { ...contents, places: contents.places.map((p) => (p.id === placeId ? named : p)) };
}

/** The place without its candidates, which is how they are made absent rather than undefined. */
function withoutCandidates(place: Place): Omit<Place, "candidates"> {
  return Object.fromEntries(Object.entries(place).filter(([k]) => k !== "candidates")) as Omit<Place, "candidates">;
}

/** Orders logs by instant, then by creation, then by id, as the timeline does. */
function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || compare(a.id, b.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
