/**
 * Naming the places an import made from nearby points of interest (spec/features/photo-import.md,
 * "Placing photos", "Dealing with the to-do list", "Name places"; spec/features/map.md, "Editing a
 * place"). Asking the service is a provider's job; this decides what its answer means.
 */
import { arrayIn, isObject, nonEmpty, parse } from "./assistant-answer";
import { groupsWithStops } from "./groups";
import type { TripContents } from "./import";
import type { Group, Log, LogId, Photo, Place, PlaceId, PoiCandidate } from "./model";
import { localDate, wallClockAt, type LocalTime } from "./time";

/**
 * A first rule, to tune on real trips (spec/open-questions.md, "When one nearby candidate is
 * clearly the likely one"): exactly one candidate this close is the likely one.
 */
const CLEAR_METERS = 30;
/**
 * How a lookup's answer may name a place: "offer" only ever offers candidates, for the user to
 * choose on "Name places"; "name-one-close" also names a place whose one candidate within 30 m is
 * clearly the likely one.
 */
export type NamingRule = "offer" | "name-one-close";
/**
 * The rule every lookup follows (spec/features/photo-import.md, "Placing photos"). The app names
 * no place on its own until the rule is tuned (the user's decision, December 2026, after names
 * landed on the wrong places of a trip to Kyoto and Nara); "name-one-close" turns naming back on.
 */
export const NAMING_RULE: NamingRule = "offer";
/** Whether a candidate is close enough to name a place if it is the only one that close. */
export const isCloseEnough = (c: PoiCandidate) => c.distanceMeters <= CLEAR_METERS;
/** How many candidates an unnamed place keeps to choose from. */
const KEPT = 5;

type NameChoice = { kind: "named"; candidate: PoiCandidate } | { kind: "choose"; candidates: PoiCandidate[] } | { kind: "none" };

/**
 * What to do with a new place given what was found near it, by `rule`. The app does not guess
 * between several close candidates: photo coordinates are often tens of meters off.
 */
export function chooseName(candidates: readonly PoiCandidate[], rule: NamingRule = NAMING_RULE): NameChoice {
  if (candidates.length === 0) return { kind: "none" };
  const close = candidates.filter(isCloseEnough);
  const [only] = close;
  if (rule === "name-one-close" && only && close.length === 1) return { kind: "named", candidate: only };
  return { kind: "choose", candidates: nearestCandidates(candidates) };
}

/** The candidates offered to choose from: the nearest few, nearest first, a tie by name. */
export function nearestCandidates(candidates: readonly PoiCandidate[]): PoiCandidate[] {
  return [...candidates].sort((a, b) => a.distanceMeters - b.distanceMeters || compare(a.name, b.name)).slice(0, KEPT);
}

/** An empty name is no name (spec/trip-format.md, "trip.json"). */
const unnamed = (place: Place) => !place.name;

/**
 * Whether a place waits for a name: it has none, however it came to have none, with candidates to
 * choose from or without.
 */
export const awaitsName = unnamed;

type Listed = Pick<TripContents, "places" | "logs"> & { photos: readonly Pick<Photo, "logId">[] };

/**
 * Whether a place is owed a name on the to-do list: it has none and the user has not said it needs
 * none (spec/features/photo-import.md, "Name places", "No name needed").
 */
export const toBeNamed = (place: Place): boolean => unnamed(place) && place.noNameNeeded !== true;

/**
 * Whether a log counts for a place to name: it holds photos and has no title of its own, since a
 * log the user titled already says what it was (spec/features/photo-import.md, "Name places").
 * Marks, counts, rows and first visits all ask this, so they agree.
 */
export const countsForNaming = (log: Pick<Log, "title">, hasPhotos: boolean): boolean => hasPhotos && !log.title;

/**
 * The places to name, in the order of their first visits. Worked out from the place, never recorded
 * on its logs: only logs holding photos and without a title of their own count, so a place with none at it is not listed, and once a
 * place has a name its candidates are ignored, whatever left them there.
 */
export function placesToName(contents: Listed): Place[] {
  const withPhotos = new Set(contents.photos.map((p) => p.logId));
  const firstVisit = new Map<PlaceId, Log>();
  for (const log of contents.logs) {
    if (log.placeId === undefined || !countsForNaming(log, withPhotos.has(log.id))) continue;
    const seen = firstVisit.get(log.placeId);
    if (!seen || byTime(log, seen) < 0) firstVisit.set(log.placeId, log);
  }
  return contents.places
    .flatMap((place) => {
      const first = toBeNamed(place) ? firstVisit.get(place.id) : undefined;
      return first ? [{ place, first }] : [];
    })
    .sort((a, b) => byTime(a.first, b.first) || compare(a.place.id, b.place.id))
    .map(({ place }) => place);
}

/**
 * The place whose naming a log's "Estimated place" row offers besides its "Name places" row: the
 * log's place when it is on that list and the log counts for it, so a titled log shows none even
 * where another log at its place does (spec/features/photo-import.md, "Estimated place", "Naming
 * from the row").
 */
export function estimateRowPlaceToName(contents: Listed, logId: LogId): Place | undefined {
  const log = contents.logs.find((l) => l.id === logId);
  if (!log || !countsForNaming(log, contents.photos.some((p) => p.logId === logId))) return undefined;
  return placesToName(contents).find((p) => p.id === log.placeId);
}

/**
 * The places on the to-do list that are owed a lookup of points of interest (spec/features/
 * photo-import.md, "Looking up names"): those `placesToName` lists that carry the mark, in the
 * same order. An owed place with no photos at it is not on the list, so it is neither looked up
 * nor counted, and keeps its mark until photos are at it.
 */
export function placesOwedLookup(contents: Listed): Place[] {
  return placesToName(contents).filter((p) => p.lookUp === true);
}

/**
 * The places on the to-do list that have no candidates, in the same order: the ones a lookup can
 * still help, since those with candidates already have choices (spec/features/photo-import.md,
 * "Name places", "Look up again").
 */
export function placesToLookUpAgain(contents: Listed): Place[] {
  return placesToName(contents).filter((p) => (p.candidates?.length ?? 0) === 0);
}

/**
 * Marks the places `placesToLookUpAgain` lists as owed a lookup, or only those of them in `only`
 * (a log's edit form asks about its one place). Returns `contents` itself when there are none.
 */
export function markToLookUpAgain(contents: TripContents, only?: ReadonlySet<PlaceId>): TripContents {
  const ids = new Set(placesToLookUpAgain(contents).filter((p) => only === undefined || only.has(p.id)).map((p) => p.id));
  if (ids.size === 0) return contents;
  return { ...contents, places: contents.places.map((p) => (ids.has(p.id) ? { ...p, lookUp: true as const } : p)) };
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
 * Applies what the service found near places: those an import made, or one the user asked to look
 * up again. A place that already has a name is never touched, so a name the user gave is never
 * overwritten; an unnamed one keeps the nearest candidates, unnamed, unless `rule` names it after a
 * single clear one; one with none found stays as it was; the point and the source stay as they were.
 */
export function applyLookups(contents: TripContents, found: ReadonlyMap<PlaceId, readonly PoiCandidate[]>, rule: NamingRule = NAMING_RULE): TripContents {
  const places = contents.places.map((place) => {
    const candidates = found.get(place.id);
    // A place the user said needs no name is left alone, so a lookup that answers late applies nothing.
    if (!candidates || !toBeNamed(place)) return place;
    const choice = chooseName(candidates, rule);
    // Any answer, nothing found included, settles what the place was owed.
    const answered = withoutLookUp(place);
    switch (choice.kind) {
      case "none":
        return answered;
      case "named":
        return { ...withoutCandidates(answered), name: choice.candidate.name, providerId: choice.candidate.providerId };
      case "choose":
        return { ...answered, candidates: choice.candidates };
    }
  });
  return { ...contents, places };
}

/**
 * Marks the places `after` has and `before` had not, hand-placed with no name, as owed a lookup
 * (spec/features/photo-import.md, "Looking up names"): a point picked on the map and saved without
 * a name. Places that came with a name, or from a search, are left as they are.
 */
export function markPickedPoints(before: TripContents, after: TripContents): TripContents {
  const known = new Set(before.places.map((p) => p.id));
  if (!after.places.some((p) => !known.has(p.id) && p.source === "manual" && unnamed(p) && p.lookUp !== true)) return after;
  return { ...after, places: after.places.map((p) => (!known.has(p.id) && p.source === "manual" && unnamed(p) ? { ...p, lookUp: true as const } : p)) };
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
  const named = { ...withoutCandidates(withoutLookUp(withoutNoNameNeeded(place))), name: chosen.name, providerId: chosen.providerId };
  return { ...contents, places: contents.places.map((p) => (p.id === placeId ? named : p)) };
}

/**
 * "No name needed": the place leaves the to-do list and is never looked up. Drops any lookup it was
 * owed and keeps its candidates, so putting it back shows them again. Throws for what the list
 * never offers: an unknown or a named place.
 */
export function markNoNameNeeded(contents: TripContents, placeId: PlaceId): TripContents {
  const place = contents.places.find((p) => p.id === placeId);
  if (!place) throw new Error(`no place ${placeId}`);
  if (!unnamed(place)) throw new Error(`place ${placeId} has a name`);
  const marked = { ...withoutLookUp(place), noNameNeeded: true as const };
  return { ...contents, places: contents.places.map((p) => (p.id === placeId ? marked : p)) };
}

/**
 * Puts a place back on the list. `restore.lookUp` owes the lookup it had when it was dismissed (the
 * note's Undo); without it the place is owed none (the edit form's Undo). Returns `contents`
 * itself when the place is not marked or has a name by now.
 */
export function clearNoNameNeeded(contents: TripContents, placeId: PlaceId, restore?: { lookUp?: true }): TripContents {
  const place = contents.places.find((p) => p.id === placeId);
  if (!place || place.noNameNeeded !== true || !unnamed(place)) return contents;
  const back = { ...withoutNoNameNeeded(place), ...(restore?.lookUp === true && { lookUp: true as const }) };
  return { ...contents, places: contents.places.map((p) => (p.id === placeId ? back : p)) };
}

/** The place without its "no name needed" choice, absent rather than undefined. */
function withoutNoNameNeeded(place: Place): Omit<Place, "noNameNeeded"> {
  return Object.fromEntries(Object.entries(place).filter(([k]) => k !== "noNameNeeded")) as Omit<Place, "noNameNeeded">;
}

/** The place without its mark of being owed a lookup, absent rather than undefined. */
function withoutLookUp(place: Place): Omit<Place, "lookUp"> {
  return Object.fromEntries(Object.entries(place).filter(([k]) => k !== "lookUp")) as Omit<Place, "lookUp">;
}

/** The place without its candidates, which is how they are made absent rather than undefined. */
function withoutCandidates(place: Place): Omit<Place, "candidates"> {
  return Object.fromEntries(Object.entries(place).filter(([k]) => k !== "candidates")) as Omit<Place, "candidates">;
}

/** A place to name, as the sheet for an assistant lists it. */
export interface NameRow {
  id: PlaceId;
  lat: number;
  lng: number;
  /** The first visit holding photos, which is what the assistant is told about when. */
  first: LocalTime;
}

/** The places to name with the point and first visit each is described by, in the order of `placesToName`. */
export function nameRows(contents: TripContents): NameRow[] {
  const withPhotos = new Set(contents.photos.map((p) => p.logId));
  return placesToName(contents).flatMap((place) => {
    const first = contents.logs.filter((l) => l.placeId === place.id && countsForNaming(l, withPhotos.has(l.id))).sort(byTime)[0];
    return first ? [{ id: place.id, lat: place.lat, lng: place.lng, first: first.time }] : [];
  });
}

/** One line of "Name places": a place's row, or the rows of one group's places collapsed into one. */
export type NameItem =
  | { kind: "place"; row: NameRow }
  /** `logs` are the logs counting for `rows`, in time order. */
  | { kind: "group"; group: Group; logs: Log[]; rows: NameRow[] };

/**
 * The rows of `nameRows`, those whose place's counting logs are all stops of one group shown as one
 * where the first of them would be, when there are two or more (spec/features/photo-import.md,
 * "Name places", "Stops of a group").
 */
export function nameRowsByGroup(contents: TripContents): NameItem[] {
  const withPhotos = new Set(contents.photos.map((p) => p.logId));
  const shown = groupsWithStops(contents.groups ?? [], contents.logs);
  const stopOf = new Map(shown.flatMap(({ group, stops }) => stops.map((s) => [s.id, group] as const)));
  const rows = nameRows(contents).map((row) => {
    const logs = contents.logs.filter((l) => l.placeId === row.id && countsForNaming(l, withPhotos.has(l.id)));
    const groups = new Set(logs.map((l) => stopOf.get(l.id)));
    const [group] = groups;
    return { row, logs, group: groups.size === 1 ? group : undefined };
  });
  const done = new Set<Group>();
  return rows.flatMap(({ row, group }): NameItem[] => {
    const together = group ? rows.filter((r) => r.group === group) : [];
    if (!group || together.length < 2) return [{ kind: "place", row }];
    if (done.has(group)) return [];
    done.add(group);
    return [{ kind: "group", group, logs: together.flatMap((r) => r.logs).sort(byTime), rows: together.map((r) => r.row) }];
  });
}

/** "Fine as is" on a group's row: no name needed for any of its places. */
export function markGroupNoNameNeeded(contents: TripContents, placeIds: readonly PlaceId[]): TripContents {
  return placeIds.reduce(markNoNameNeeded, contents);
}

/** Four decimal places are about 10 metres: finer than photo coordinates can be trusted. */
const rounded = (degrees: number) => degrees.toFixed(4);

const two = (n: number) => String(n).padStart(2, "0");

/** `2026-12-03 14:20`, in the visit's own zone. */
function dateAndTime(time: LocalTime): string {
  const w = wallClockAt(time.instant, time.zone);
  return `${localDate(time)} ${two(w.hour)}:${two(w.minute)}`;
}

/**
 * The list's prose, which follows the interface language; what the answer is read by is passed in,
 * as for the list of places to find (`FindListWording`).
 */
export interface NameListWording {
  ask: string;
  columns: (id: string) => string;
  answer: (json: string) => string;
  /** Inside the example object's angle brackets, as are the three below. */
  theId: (id: string) => string;
  placeName: string;
  kind: string;
  page: string;
  rules: (id: string, name: string, found: string, sure: string, nul: string, no: string) => string;
}

export const englishNameListWording: NameListWording = {
  ask: "Please say what place is at each point below, searching the web and maps. I only want names you found on a real page or map, so do not guess or invent any.",
  columns: (id) => `Each line is: ${id} | latitude, longitude | date and time. The point is rounded to about 10 metres, and the time is when I was there, so name the shop, restaurant, sight or station that would have been there then.`,
  answer: (json) => `Answer with a ${json} array and nothing else, one object per line, one for each place, in this form:`,
  theId: (id) => `the ${id}`,
  placeName: "the name of the place",
  kind: "what kind of place it is, in a few words",
  page: "the page or map the name came from",
  rules: (id, name, found, sure, nul, no) =>
    `Use the ${id} from the line. If you cannot find the place, answer with "${name}" ${nul} and "${found}" ${no}: not found is a good answer, a guess is not. Set "${sure}" to ${no} when you are not sure it is the right place.`,
};

/**
 * The text copied to an assistant: instructions, and one line per row. Unlike the list for finding
 * points it holds coordinates and times, which the sheet says first; it holds nothing else from the
 * trip, so every field added here is a privacy change.
 */
export function nameListText(rows: readonly NameRow[], wording: NameListWording = englishNameListWording): string {
  const lines = rows.map((r) => `${r.id} | ${rounded(r.lat)}, ${rounded(r.lng)} | ${dateAndTime(r.first)}`);
  return [
    wording.ask,
    "",
    wording.columns("id"),
    "",
    wording.answer("JSON"),
    `{"id": "<${wording.theId("id")}>", "name": "<${wording.placeName}>", "kind": "<${wording.kind}>", "found": true, "source": "<${wording.page}>", "sure": true}`,
    wording.rules("id", "name", "found", "sure", "null", "false"),
    "",
    ...lines,
  ].join("\n");
}

export interface FoundName {
  place: PlaceId;
  name: string;
  /** What kind of place the answer says it is; absent when it gave none. */
  kind?: string;
  source?: string;
  sure: boolean;
}

export type NamesReading = { kind: "none" } | { kind: "read"; names: FoundName[]; notFound: number; unmatched: number };

/** An object the app reads as an answer: names a place by id; rows have no names to match by. */
const isAnswer = (v: unknown): v is Record<string, unknown> => isObject(v) && typeof v.id === "string";

/**
 * Reads what the user pasted or chose: an assistant's answer, tolerant of prose and fences around
 * its array. An answer matches a row by its id only.
 */
export function readNames(text: string, rows: readonly NameRow[]): NamesReading {
  const whole = parse(text.trim());
  const answers = Array.isArray(whole) ? (whole as unknown[]) : arrayIn(text, isAnswer);
  if (!answers || !answers.some(isAnswer)) return { kind: "none" };
  const names: FoundName[] = [];
  const seen = new Set<PlaceId>();
  let notFound = 0;
  let unmatched = 0;
  for (const answer of answers.filter(isAnswer)) {
    const row = rows.find((r) => r.id === answer.id);
    if (!row) {
      unmatched++;
      continue;
    }
    // Of two answers for one row, the first counts.
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const name = nonEmpty(answer.name);
    if (answer.found === false || name === undefined) {
      notFound++;
      continue;
    }
    const kind = nonEmpty(answer.kind);
    const source = nonEmpty(answer.source);
    // A missing "sure" counts as sure: an assistant that does not say is not saying it doubts.
    names.push({ place: row.id, name, ...(kind && { kind }), ...(source && { source }), sure: answer.sure !== false });
  }
  return { kind: "read", names, notFound, unmatched };
}

/**
 * Names the places the user accepted, as a rename does: the point and source stay, the candidates
 * and any provider identifier go, since the name is the user's own. A place that has a name by now
 * is left alone, as the app never renames one.
 */
export function applyNames(contents: TripContents, accepted: readonly { place: PlaceId; name: string }[]): TripContents {
  const names = new Map(accepted.map((a) => [a.place, a.name]));
  const places = contents.places.map((place) => {
    const name = names.get(place.id);
    if (name === undefined || !unnamed(place)) return place;
    const kept = Object.fromEntries(Object.entries(withoutCandidates(withoutLookUp(withoutNoNameNeeded(place)))).filter(([k]) => k !== "providerId"));
    return { ...(kept as Omit<Place, "candidates" | "providerId" | "lookUp">), name };
  });
  return { ...contents, places };
}

/** Orders logs by instant, then by creation, then by id, as the timeline does. */
function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || compare(a.id, b.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
