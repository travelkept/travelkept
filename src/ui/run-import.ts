/**
 * Importing selected photos into a trip, from reading to saving (spec/features/photo-import.md):
 * read each file, place the photos, write their reduced copies, then `trip.json` last.
 */
import { applyLookups, awaitsName, chooseName, importPhotos, knownNearest, placeFromHistory, placesMadeBy, splitApart, type ImportResult, type LogId, type NameLanguage, type Photo, type Place, type PhotoId, type PhotoReading, type PlaceId, type PoiCandidate, type TripContents } from "../domain";
import type { KeptPointsOfInterest, PointsOfInterest, ReadPhoto } from "../providers";
import type { KeptRead, TripFile, TripStore } from "../storage";

/**
 * What looking up names for the new places came to (spec/features/photo-import.md, "Placing
 * photos", "After import"): how many were named from a point of interest and how many were left
 * with candidates to choose from. `offline` says nothing was asked for being offline, and `error`
 * what the lookup failed with, beside what it had named before that.
 */
export interface NamingOutcome {
  named: number;
  toName: number;
  /** How many places were kept apart from a place a short walk away, on "Places to check"; absent is none. */
  toCheck?: number;
  /** How many photos are at the places left to name; written only when there are places to name. */
  toNamePhotos?: number;
  offline?: true;
  /**
   * An ask was busy or did not answer (a BusyError or a TimeoutError). That is a line of the
   * summary and no error, since the app looks again by itself (spec/features/photo-import.md, "After import").
   */
  busy?: "busy" | "timeout";
  /** What another failure of the lookup was, beside what it had named before that. */
  error?: unknown;
  /**
   * Saving the names failed, though the lookup did not: the import stays as first saved, its places
   * unnamed (spec/features/photo-import.md, "Saving the names that fails").
   */
  saveError?: unknown;
  /** Names were not looked up, or not all of them, because looking them up automatically is Off. */
  off?: true;
}

/** A selected file that did not become a photo of the trip, and why. */
export type NotImported =
  | { name: string; reason: "unsupported"; format: string }
  | { name: string; reason: "unreadable"; error: unknown };

export interface ImportOutcome {
  summary: ImportResult["summary"] & {
    /** New photos placed from the location history kept for the trip. */
    fromHistory?: number;
    /** Earlier imports' photos placed from it. */
    fromHistoryEarlier?: number;
  };
  /** Why the kept location history cannot be read; nothing was placed from it. */
  keptError?: unknown;
  notImported: NotImported[];
  /** Folders or files of a drop that could not be read; what could be read was imported. */
  readErrors: unknown[];
  /** Files that are not photos, which the import skipped (spec/features/photo-import.md, "Choosing photos"). */
  skipped: number;
  /** New photos whose coordinates the device removed (spec/platform.md). */
  strippedCount: number;
  naming: NamingOutcome;
  /** The trip as saved. */
  contents: TripContents;
  /** The stored copy of each new photo. */
  copies: Map<PhotoId, Blob>;
  /** The photos the import added, as opposed to ones it moved or found already in the trip. */
  newPhotoIds: PhotoId[];
  /** Why the background photo reader could not start, so this import ran on the page (spec/platform.md). */
  startError?: unknown;
}

/** What naming the places an import made needs: the same for a photo import and a location history import. */
export interface NamingDeps {
  /** Said once, when names start being looked up for the new places; not said when none is asked. */
  onNaming?: () => void;
  /**
   * Asked, for each new place, for points of interest near it. One that keeps its answers on the
   * device can first `preload` them all.
   */
  pointsOfInterest: PointsOfInterest & Partial<Pick<KeptPointsOfInterest, "preload">>;
  /** Whether the device says it has a network: offline, nothing is asked. */
  isOnline: () => boolean;
  /** Which names places are looked up in. */
  names: NameLanguage;
  /**
   * The trip menu's "Look up names automatically", read before naming starts and before each ask,
   * so turning it Off stops an import's naming before its next ask; absent is On.
   */
  lookUpAutomatically?: () => boolean;
}

export interface ImportDeps extends NamingDeps {
  contents: TripContents;
  /** Fields of trip.json this app does not know, kept as they are when it is saved. */
  unknown?: TripFile["unknown"];
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
  /** Asked once the files are read: why the background photo reader did not start, if it did not. */
  startError?: () => unknown;
  now: number;
  /** The location history the device keeps for the trip, as `TripStore.keptHistory` gave it. */
  keptHistory?: KeptRead | undefined;
  /** What could not be read of a drop before the import, to show with its summary. */
  readErrors?: unknown[];
  /** Says how many files are finished, of all chosen, each time one finishes. */
  onProgress?: (done: number, total: number) => void;
  /** Said once, after the last file is read and before the photos are placed and saved. */
  onPlacing?: () => void;
}

/** How many files are read at once. */
const READ_AT_ONCE = 3;

type Answer = { read: ReadPhoto } | { error: unknown };

/**
 * A file that cannot be read is named in the outcome and the rest import. A failed write throws:
 * the copies go first and `trip.json` last, so the trip as saved stays as it was, and copies
 * already written are reused when the same photos are imported again, their names coming from
 * their content (spec/features/photo-import.md, "When something fails").
 */
export async function runImport(files: File[], deps: ImportDeps): Promise<ImportOutcome> {
  const { contents, store, now } = deps;
  const readings: PhotoReading[] = [];
  const pixels = new Map<string, Blob>();
  const notImported: NotImported[] = [];
  let skipped = 0;

  // A few at once, which bounds the photos decoded in memory; each answer is kept at its file's
  // place so the outcome is as if the files had been read one by one, whatever order they finish in.
  const answers: Answer[] = new Array<Answer>(files.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (let i = next++; i < files.length; i = next++) {
      const file = files[i];
      if (!file) continue;
      try {
        answers[i] = { read: await deps.readPhoto(file) };
      } catch (error) {
        answers[i] = { error };
      }
      done += 1;
      deps.onProgress?.(done, files.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, files.length) }, worker));
  // An import that read nothing, such as an empty folder's, was not slowed, so it says nothing.
  const startError = files.length > 0 ? deps.startError?.() : undefined;
  deps.onPlacing?.();

  for (const [i, file] of files.entries()) {
    const answer = answers[i];
    if (!answer) continue;
    if ("error" in answer) {
      notImported.push({ name: file.name, reason: "unreadable", error: answer.error });
      continue;
    }
    const read = answer.read;
    switch (read.kind) {
      case "not-a-photo":
        skipped += 1;
        break;
      case "unsupported":
        notImported.push({ name: file.name, reason: "unsupported", format: read.format });
        break;
      case "read":
        readings.push(read.reading);
        pixels.set(read.reading.contentHash, read.pixels);
        break;
    }
  }

  const result = importPhotos(contents, readings, now);
  const placement = placeFromKept(contents, result, deps);
  const isNew = new Set(result.newPhotoIds);
  const added = placement.contents.photos.filter((p) => isNew.has(p.id));
  const copies = new Map<PhotoId, Blob>();
  // Only new photos need copies: photos the import moved between logs keep the copy they have,
  // its name coming from their content (spec/trip-format.md, "Layout").
  // Written a few at once, like the reads, but saved one by one in order, so a failure leaves the
  // copies before it saved and none after. A copy started ahead is marked handled, since it may
  // fail after the import has stopped.
  const copyOf = async (photo: Photo) => {
    const source = pixels.get(photo.contentHash);
    if (!source) throw new Error(`no pixels read for photo ${photo.id}`);
    return deps.writeCopy(source, photo);
  };
  const started: Promise<Blob>[] = [];
  const startCopy = (i: number) => {
    const photo = added[i];
    if (!photo) return;
    const copy = copyOf(photo);
    copy.catch(() => undefined);
    started[i] = copy;
  };
  for (let i = 0; i < READ_AT_ONCE; i++) startCopy(i);
  for (const [i, photo] of added.entries()) {
    const copy = await started[i];
    if (!copy) throw new Error(`no copy written for photo ${photo.id}`);
    await store.savePhoto(photo, copy);
    copies.set(photo.id, copy);
    startCopy(i + READ_AT_ONCE);
  }

  const unknown = deps.unknown ?? new Map<string, never>();
  // The places it will ask about are saved owed a lookup, so they stay owed if their names are
  // never saved; the naming save clears the marks of the places answered.
  const marked = markOwed(contents, placement.contents, deps);
  const first = await store.save({ contents: marked, unknown }, contents);

  const outcome = (namingOutcome: NamingOutcome, saved: TripContents): ImportOutcome => {
    return {
      summary: placement.summary,
      ...(deps.keptHistory && !deps.keptHistory.ok && { keptError: deps.keptHistory.error }),
      notImported,
      skipped,
      readErrors: deps.readErrors ?? [],
      strippedCount: added.filter((p) => p.coords.kind === "stripped").length,
      naming: namingOutcome,
      contents: saved,
      copies,
      newPhotoIds: result.newPhotoIds,
      ...(startError !== undefined && { startError }),
    };
  };

  // Names are what the app learns afterwards and saves as a second change, so an import cut short
  // while they are looked up is kept, its places unnamed.
  const { contents: named, naming } = await nameAndSave(contents, first, deps, unknown, result.joins);
  return outcome(naming, named);
}

/**
 * After the import has placed what it can from coordinates and neighbours, places what is still
 * without a place from the kept location history (spec/features/location-history.md, "What is
 * kept"). Every new place it makes is named as the import's own are.
 */
function placeFromKept(before: TripContents, result: ImportResult, { keptHistory, now }: ImportDeps): { contents: TripContents; summary: ImportOutcome["summary"] } {
  const unused = { contents: result.contents, summary: { ...result.summary, fromHistory: 0, fromHistoryEarlier: 0 } };
  if (!keptHistory?.ok) return unused;
  const placement = placeFromHistory(result.contents, keptHistory.kept.history, now);
  if (placement.summary.fromHistory + placement.summary.estimated === 0) return unused;

  const { contents } = placement;
  const isNew = new Set(result.newPhotoIds);
  const estimateBefore = new Map(result.contents.photos.map((p) => [p.id, p.estimated]));
  const placedNow = contents.photos.filter((p) => p.estimated !== undefined && estimateBefore.get(p.id) === undefined);
  const fromHistory = placedNow.filter((p) => p.estimated === "history");
  const newFromHistory = fromHistory.filter((p) => isNew.has(p.id)).length;
  const newEstimated = placedNow.filter((p) => p.estimated !== "history" && isNew.has(p.id)).length;
  return {
    contents,
    summary: {
      ...result.summary,
      estimated: result.summary.estimated + newEstimated,
      estimatedEarlier: result.summary.estimatedEarlier + placedNow.length - fromHistory.length - newEstimated,
      toPlace: result.summary.toPlace - newFromHistory - newEstimated,
      fromHistory: newFromHistory,
      fromHistoryEarlier: fromHistory.length - newFromHistory,
    },
  };
}

/**
 * Names the places made since `before` and saves the names as a second change, after the places
 * themselves were saved. When saving the names fails the trip stays as first saved, its places
 * unnamed, and the outcome says so (spec/features/photo-import.md, "Saving the names that fails").
 */
export async function nameAndSave(
  before: TripContents,
  saved: TripContents,
  deps: NamingDeps & { store: TripStore },
  unknown: TripFile["unknown"],
  joins: ImportResult["joins"] = [],
): Promise<{ contents: TripContents; naming: NamingOutcome }> {
  const { contents: named, naming } = await nameNewPlaces(before, saved, joins, deps);
  if (named === saved) return { contents: saved, naming };
  try {
    return { contents: await deps.store.save({ contents: named, unknown }, saved), naming };
  } catch (error) {
    const made = placesMadeBy(before, saved);
    return { contents: saved, naming: { named: 0, toCheck: 0, ...leftToName(saved, made), saveError: error } };
  }
}

/** How many places one ask of the service carries (spec/features/map.md, "Asking for many places at once"). */
export const PLACES_PER_ASK = 5;

/** Why a lookup stopped, as the summary tells it: busy and not answering are no error. */
export function whyStopped(error: unknown): { busy: "busy" | "timeout" } | { error: unknown } {
  const name = error instanceof Error ? error.name : "";
  if (name === "BusyError") return { busy: "busy" };
  if (name === "TimeoutError") return { busy: "timeout" };
  return { error };
}

/**
 * Asks for points of interest near the places the import made, and near the points that tell
 * whether a visit it put at an existing place is to be kept apart, up to 5 to an ask, in time
 * order, and stops at the first ask that fails, since the next would most likely fail too. Offline
 * nothing is asked. Only places the import made take a name from the answers, so a place the user
 * named is never renamed. A new place that was not asked about is saved as owed a lookup, which the
 * open trip makes later ("Looking up names").
 */
async function nameNewPlaces(before: TripContents, after: TripContents, joins: ImportResult["joins"], deps: NamingDeps): Promise<{ contents: TripContents; naming: NamingOutcome }> {
  const made = placesMadeBy(before, after);
  const naming: NamingOutcome = { named: 0, toName: 0, toCheck: 0 };
  const asks = pointsToAsk(after, made, joins);
  if (asks.length === 0) return { contents: after, naming };
  // With no new place there is nothing the summary's lines about names could be about.
  const about = made.length > 0;
  // Before the network: with it Off nothing would be asked back online either, and no place is owed.
  if (!looksUp(deps)) return { contents: after, naming: { ...naming, ...leftToName(after, made), ...(about && { off: true }) } };
  if (!deps.isOnline()) {
    const owed = withOwed(after, made.map((p) => p.id));
    return { contents: owed, naming: { ...naming, ...leftToName(owed, made), ...(about && { offline: true }) } };
  }
  deps.onNaming?.();
  const nearPlaces = new Map<PlaceId, PoiCandidate[]>();
  const nearJoins = new Map<number, PoiCandidate[]>();
  const signal = new AbortController().signal;
  await deps.pointsOfInterest.preload?.(asks.map((a) => ({ lat: a.lat, lng: a.lng })), { names: deps.names, waiting: true }, signal, () => looksUp(deps));
  for (let i = 0; i < asks.length; i += PLACES_PER_ASK) {
    const chunk = asks.slice(i, i + PLACES_PER_ASK);
    // The places not yet asked about keep the mark they were saved with, for when it is On again.
    if (!looksUp(deps)) {
      if (about) naming.off = true;
      break;
    }
    try {
      const answers = await deps.pointsOfInterest.nearEach(chunk.map((a) => ({ lat: a.lat, lng: a.lng })), { names: deps.names, waiting: true }, signal);
      chunk.forEach((ask, k) => {
        for (const id of ask.places) nearPlaces.set(id, answers[k] ?? []);
        for (const join of ask.joins) nearJoins.set(join, answers[k] ?? []);
      });
    } catch (error) {
      // A network lost while the ask was out is no failure of the service, whatever the provider
      // made of it (spec/features/photo-import.md, "Placing photos").
      const stopped = whyStopped(error);
      // Turned Off while the ask was out: the app will not look again, so it must not say it will.
      if (!looksUp(deps)) {
        if (about) naming.off = true;
        // A network lost meanwhile is still no error.
        if ("error" in stopped && deps.isOnline()) naming.error = stopped.error;
      } else if (!deps.isOnline()) {
        if (about) naming.offline = true;
      } else if ("error" in stopped || about) Object.assign(naming, stopped);
      break;
    }
  }
  const forMade = new Map(made.flatMap((p) => {
    const found = nearPlaces.get(p.id);
    return found ? [[p.id, found] as const] : [];
  }));
  const looked = applyLookups(after, forMade);
  const newId = apartIds(after, joins);
  const apart = splitApart(looked, joins, { joins: nearJoins, places: nearPlaces }, () => newId("place") as PlaceId, () => newId("log") as LogId);
  const contents = withOwed(apart, made.filter((p) => !forMade.has(p.id)).map((p) => p.id));
  const changed = contents.places.length !== after.places.length || contents.places.some((p, i) => p !== after.places[i]);
  const saved = changed ? contents : after;
  for (const candidates of forMade.values()) if (chooseName(candidates).kind === "named") naming.named += 1;
  return { contents: saved, naming: { ...naming, ...leftToName(saved, made), toCheck: apart.places.length - looked.places.length } };
}

/** One point to ask about, and what its answer is for: places at it, and visits by their index. */
interface PointToAsk {
  lat: number;
  lng: number;
  places: PlaceId[];
  joins: number[];
}

/**
 * The points an import asks about, in time order, each once: its new places, the visits it put at an
 * existing place, and those existing places whose nearest point of interest is not yet known. A
 * place known to have no clear one keeps its visits whatever is near them, so their points are not
 * sent.
 */
function pointsToAsk(contents: TripContents, made: readonly Place[], joins: ImportResult["joins"]): PointToAsk[] {
  const logTime = (id: PlaceId) => Math.min(...contents.logs.filter((l) => l.placeId === id).map((l) => l.time.instant));
  const photoTime = new Map(contents.photos.map((p) => [p.id, p.time.instant]));
  const wanted: { at: number; lat: number; lng: number; place?: PlaceId; join?: number }[] = made.map((p) => ({ at: logTime(p.id), lat: p.lat, lng: p.lng, place: p.id }));
  const covered = new Set(made.map((p) => p.id));
  joins.forEach((join, i) => {
    const at = Math.min(...join.photoIds.map((id) => photoTime.get(id) ?? Infinity));
    const existing = contents.places.find((p) => p.id === join.placeId);
    if (!existing) return;
    const known = covered.has(existing.id) ? undefined : knownNearest(existing).kind;
    if (known === "none") return;
    if (known === "ask") {
      covered.add(existing.id);
      wanted.push({ at, lat: existing.lat, lng: existing.lng, place: existing.id });
    }
    wanted.push({ at, lat: join.lat, lng: join.lng, join: i });
  });
  const points = new Map<string, PointToAsk>();
  for (const w of wanted.sort((a, b) => a.at - b.at)) {
    const key = `${String(w.lat)},${String(w.lng)}`;
    const point = points.get(key) ?? { lat: w.lat, lng: w.lng, places: [], joins: [] };
    points.set(key, point);
    if (w.place !== undefined) point.places.push(w.place);
    if (w.join !== undefined) point.joins.push(w.join);
  }
  return [...points.values()];
}

/**
 * Identifiers for the places and logs a split makes, from the photos that caused it, so that the
 * same import gives the same trip, as the import's own identifiers do.
 */
function apartIds(contents: TripContents, joins: ImportResult["joins"]): (kind: "place" | "log") => string {
  const taken = new Set<string>([...contents.places, ...contents.logs].map((x) => x.id));
  let n = 0;
  return (kind) => {
    let id: string;
    do id = `${kind}-apart-${joins[0]?.photoIds[0] ?? ""}-${String(++n)}`;
    while (taken.has(id));
    return id;
  };
}

const looksUp = (deps: NamingDeps): boolean => deps.lookUpAutomatically?.() ?? true;

/**
 * `after` with the places made since `before` marked as owed a lookup: the places the import is
 * about to ask about, so none while looking up names automatically is Off.
 */
export function markOwed(before: TripContents, after: TripContents, deps: NamingDeps): TripContents {
  return looksUp(deps) ? withOwed(after, placesMadeBy(before, after).map((p) => p.id)) : after;
}

/** The trip with the places `ids` that still have no name marked as owed a lookup. */
function withOwed(contents: TripContents, ids: readonly PlaceId[]): TripContents {
  if (ids.length === 0) return contents;
  const owed = new Set(ids);
  return { ...contents, places: contents.places.map((p) => (owed.has(p.id) && awaitsName(p) && p.lookUp !== true ? { ...p, lookUp: true as const } : p)) };
}

const stillUnnamed = (contents: TripContents, id: PlaceId) => contents.places.some((p) => p.id === id && awaitsName(p));

/**
 * What the summary says is left to name: every place the import made that has no name, however it
 * came to have none, with the photos at them ("After import").
 */
function leftToName(contents: TripContents, made: readonly Place[]): { toName: number; toNamePhotos?: number } {
  const unnamed = new Set(made.filter((m) => stillUnnamed(contents, m.id)).map((m) => m.id));
  if (unnamed.size === 0) return { toName: 0 };
  const logPlace = new Map(contents.logs.map((l) => [l.id, l.placeId]));
  const photos = contents.photos.filter((ph) => {
    const placeId = logPlace.get(ph.logId);
    return placeId !== undefined && unnamed.has(placeId);
  }).length;
  return { toName: unnamed.size, toNamePhotos: photos };
}
