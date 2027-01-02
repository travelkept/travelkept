/**
 * Places without a point (spec/features/map.md, "Places without a point"): writing one down,
 * the rows of the to-do list's group, the text an assistant is asked to answer, reading the
 * answer, and applying the points the user accepted.
 */
import { arrayIn, isObject, nonEmpty, parse } from "./assistant-answer";
import { distanceMeters } from "./distance";
import { placeLog, type PlaceChoice } from "./edit";
import type { TripContents } from "./import";
import type { Log, LogId, Place, PlaceId, PlaceToFind } from "./model";
import { instantFromWallClock, localDate, wallClockAt, type LocalTime, type Zone } from "./time";

/** One row of the to-do list's "Places to find": logs of the same name and area, together. */
export interface ToFindRow {
  /** Its first log's identifier, which is what an answer names the row by. */
  id: LogId;
  name: string;
  area?: string;
  /** In time order. */
  logs: Log[];
}

export interface FoundPoint {
  row: LogId;
  lat: number;
  lng: number;
  /** The name the answer gives the place it found; absent when it gave none. */
  name?: string;
  source?: string;
  /** Absent for a point that carries no such tag (Google Takeout's). */
  sure?: boolean;
}

export type FoundReading = { kind: "none" } | { kind: "read"; points: FoundPoint[]; notFound: number; unmatched: number };

/** Adds a hand-written log with a place to find: no place, no to-do mark and no photos. */
export function addLogToFind(
  contents: TripContents,
  add: { toFind: PlaceToFind; time: LocalTime },
  logId: LogId,
  now: number,
): { contents: TripContents; log: Log } {
  const { name, area } = add.toFind;
  const log: Log = { id: logId, tripId: contents.trip.id, time: add.time, createdAt: now, toFind: { name, ...(area !== undefined && { area }) } };
  return { contents: { ...contents, logs: [...contents.logs, log] }, log };
}

const norm = (text: string) => text.trim().toLowerCase();
const byTime = (a: Log, b: Log) => a.time.instant - b.time.instant || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The places to find, one row per name and area (ignoring case and spaces at their ends), so a
 * place visited twice is found once; rows run in the order of their first logs.
 */
export function placesToFind(contents: Pick<TripContents, "logs">): ToFindRow[] {
  const rows = new Map<string, ToFindRow>();
  for (const log of contents.logs.filter((l) => l.toFind && l.placeId === undefined).sort(byTime)) {
    const { toFind } = log;
    if (!toFind) continue;
    const key = `${norm(toFind.name)}\u0000${norm(toFind.area ?? "")}`;
    const row = rows.get(key);
    if (row) {
      row.logs.push(log);
      continue;
    }
    const area = toFind.area?.trim();
    rows.set(key, { id: log.id, name: toFind.name.trim(), ...(area && { area }), logs: [log] });
  }
  return [...rows.values()];
}

/** A cell of the list: one line, and no separator inside it. */
const cell = (text: string | undefined) => (text ?? "").replace(/[\s|]+/g, " ").trim();

/**
 * The list's prose, which follows the interface language (spec/platform.md, "The interface
 * language"). What the answer is read by (the JSON keys, true, false and null, the data lines) is
 * passed in rather than written here, so no language can change it. The screen supplies the words,
 * since the domain holds no catalogue.
 */
export interface FindListWording {
  ask: string;
  columns: (id: string) => string;
  answer: (json: string) => string;
  /** Inside the example object's angle brackets, as are the two below. */
  theId: (id: string) => string;
  foundName: string;
  page: string;
  rules: (id: string, lat: string, lng: string, found: string, sure: string, nul: string, no: string) => string;
}

export const englishFindListWording: FindListWording = {
  ask: "Please find the location of each place below, using web search. I only want points you found on a real page, so do not guess or invent any.",
  columns: (id) => `Each line is: ${id} | name | area | date. The area, when given, is the town or district to look in; the date is when I visited.`,
  answer: (json) => `Answer with a ${json} array and nothing else, one object per line, one for each place, in this form:`,
  theId: (id) => `the ${id}`,
  foundName: "the name of the place you found",
  page: "the page the point came from",
  rules: (id, lat, lng, found, sure, nul, no) =>
    `Use the ${id} from the line. If you cannot find the place, answer with "${lat}" and "${lng}" ${nul} and "${found}" ${no}. Set "${sure}" to ${no} when you are not sure it is the right place.`,
};

/**
 * The text copied to an assistant: instructions, and one line per row. It holds nothing else from
 * the trip, which the sheet says in so many words, so every field added here is a privacy change.
 */
export function findListText(rows: readonly ToFindRow[], wording: FindListWording = englishFindListWording): string {
  const lines = rows.map((r) => `${r.id} | ${cell(r.name)} | ${cell(r.area)} | ${r.logs[0] ? localDate(r.logs[0].time) : ""}`);
  return [
    wording.ask,
    "",
    wording.columns("id"),
    "",
    wording.answer("JSON"),
    `{"id": "<${wording.theId("id")}>", "name": "<${wording.foundName}>", "lat": 35.0, "lng": 135.0, "found": true, "source": "<${wording.page}>", "sure": true}`,
    wording.rules("id", "lat", "lng", "found", "sure", "null", "false"),
    "",
    ...lines,
  ].join("\n");
}

const onEarth = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
/** An object the app reads as an answer: one that names a place by id or by name. */
function isAnswer(v: unknown): v is Record<string, unknown> {
  return isObject(v) && (typeof v.id === "string" || typeof v.name === "string");
}

/**
 * Reads what the user pasted or chose: an assistant's answer, tolerant of prose and fences around
 * its array, or the GeoJSON of Google Takeout's saved places.
 */
export function readFoundPoints(text: string, rows: readonly ToFindRow[]): FoundReading {
  const whole = parse(text.trim());
  if (isObject(whole) && Array.isArray(whole.features)) return readTakeout(whole.features, rows);
  const answers = Array.isArray(whole) ? whole : arrayIn(text, isAnswer);
  if (!answers || !answers.some(isAnswer)) return { kind: "none" };
  return readAnswers(answers.filter(isAnswer), rows);
}

function readAnswers(answers: Record<string, unknown>[], rows: readonly ToFindRow[]): FoundReading {
  const points: FoundPoint[] = [];
  const seen = new Set<LogId>();
  let notFound = 0;
  let unmatched = 0;
  for (const answer of answers) {
    const row = rowOf(answer, rows);
    if (!row) {
      unmatched++;
      continue;
    }
    // Of two answers for one row, the first counts.
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const { lat, lng } = answer;
    if (answer.found === false || typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || !onEarth(lat, lng)) {
      notFound++;
      continue;
    }
    const name = nonEmpty(answer.name);
    const source = nonEmpty(answer.source);
    // A missing "sure" counts as sure: an assistant that does not say is not saying it doubts.
    points.push({ row: row.id, lat, lng, ...(name && { name }), ...(source && { source }), sure: answer.sure !== false });
  }
  return { kind: "read", points, notFound, unmatched };
}

/** By id, else by name when exactly one row has that name. */
function rowOf(answer: Record<string, unknown>, rows: readonly ToFindRow[]): ToFindRow | undefined {
  const byId = typeof answer.id === "string" ? rows.find((r) => r.id === answer.id) : undefined;
  if (byId) return byId;
  const name = nonEmpty(answer.name);
  const named = name === undefined ? [] : rows.filter((r) => norm(r.name) === norm(name));
  return named.length === 1 ? named[0] : undefined;
}

/** The source of a point read from a Takeout file, which the screen words in the interface's language. */
export const TAKEOUT_SOURCE = "Google Maps saved places";

function readTakeout(features: unknown[], rows: readonly ToFindRow[]): FoundReading {
  const points: FoundPoint[] = [];
  const titles = new Set<string>();
  let notFound = 0;
  let unmatched = 0;
  let read = 0;
  for (const feature of features) {
    if (!isObject(feature)) continue;
    const properties = isObject(feature.properties) ? feature.properties : {};
    const location = isObject(properties.location) ? properties.location : {};
    const title = nonEmpty(properties.Title) ?? nonEmpty(location.name);
    const geometry = isObject(feature.geometry) ? feature.geometry : {};
    const coordinates = Array.isArray(geometry.coordinates) ? (geometry.coordinates as unknown[]) : [];
    if (title === undefined || coordinates.length < 2) continue;
    read++;
    // The first feature of a title counts.
    if (titles.has(norm(title))) continue;
    titles.add(norm(title));
    const matching = rows.filter((r) => norm(r.name) === norm(title));
    if (matching.length === 0) {
      unmatched++;
      continue;
    }
    const [lng, lat] = coordinates;
    // Takeout writes 0, 0 for a place it keeps no point for.
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || !onEarth(lat, lng) || (lat === 0 && lng === 0)) {
      notFound += matching.length;
      continue;
    }
    for (const row of matching) points.push({ row: row.id, lat, lng, name: title, source: TAKEOUT_SOURCE });
  }
  return read === 0 ? { kind: "none" } : { kind: "read", points, notFound, unmatched };
}

/**
 * Applies the accepted points in one go: each accepted row becomes a new place named for it, made
 * by hand since the user confirmed that exact point, and every log of the row moves there. A time
 * typed in the trip's home zone keeps its clock, now read in the zone at the new point.
 */
export function applyFoundPoints(
  contents: TripContents,
  accepted: readonly { row: LogId; lat: number; lng: number; zone?: Zone }[],
  newPlaceId: (i: number) => PlaceId,
): TripContents {
  const rows = placesToFind(contents);
  const places: Place[] = [];
  const logs = new Map<LogId, Log>();
  accepted.forEach((point, i) => {
    const row = rows.find((r) => r.id === point.row);
    if (!row) return;
    const place: Place = { id: newPlaceId(i), tripId: contents.trip.id, lat: point.lat, lng: point.lng, name: row.name, source: "manual" };
    places.push(place);
    for (const log of row.logs) logs.set(log.id, placed(log, place.id, point.zone));
  });
  return places.length === 0 ? contents : { ...contents, places: [...contents.places, ...places], logs: contents.logs.map((l) => logs.get(l.id) ?? l) };
}

function placed(log: Log, placeId: PlaceId, zone: Zone | undefined): Log {
  // Built field by field so the place to find and the "no place" reason are left behind.
  const { id, tripId, createdAt, title, description, timeSetByUser, photosSetByUser } = log;
  const left = log.todo?.filter((r) => r !== "no-place");
  const time: LocalTime =
    zone && log.time.zoneSource === "trip"
      ? { instant: instantFromWallClock(wallClockAt(log.time.instant, log.time.zone), zone), zone, zoneSource: "coordinates" }
      : log.time;
  return {
    id,
    tripId,
    time,
    createdAt,
    placeId,
    ...(title !== undefined && { title }),
    ...(description !== undefined && { description }),
    ...(left && left.length > 0 && { todo: left }),
    ...(timeSetByUser && { timeSetByUser }),
    placeSetByUser: true,
    ...(photosSetByUser && { photosSetByUser }),
  };
}

/**
 * "Give it a place" on a row of places to find: the choice applies to every log of the row, and
 * drops their place to find. A point picked on the map makes one new place for all of them.
 */
export function placeRow(contents: TripContents, rowId: LogId, choice: PlaceChoice, newPlaceId: PlaceId): TripContents {
  const row = placesToFind(contents).find((r) => r.id === rowId);
  if (!row) throw new Error(`no place to find ${rowId}`);
  return row.logs.reduce((c, l) => placeLog(c, l.id, choice, newPlaceId), contents);
}

/** The trip's place nearest a point and how far it is, or undefined for a trip with no places. */
export function nearestPlace(places: readonly Place[], point: { lat: number; lng: number }): { place: Place; meters: number } | undefined {
  let nearest: { place: Place; meters: number } | undefined;
  for (const place of places) {
    const meters = distanceMeters(point.lat, point.lng, place.lat, place.lng);
    if (!nearest || meters < nearest.meters) nearest = { place, meters };
  }
  return nearest;
}
