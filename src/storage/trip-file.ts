/**
 * trip.json (spec/trip-format.md): writing a trip out, and reading one back with every field
 * checked, since the file may come from Drive, a share link or another app version.
 */
import {
  parseExifOffset,
  changeTime,
  type CameraClock,
  onCameraClock,
  type ChangeTime,
  type Deleted,
  type Removal,
  keepGroups,
  type EstimateKind,
  type Group,
  type GroupId,
  type KeptHistory,
  type TodoReason,
  type Log,
  type LogId,
  type Photo,
  type PhotoCoords,
  type PhotoId,
  type PlaceToFind,
  type Place,
  type PlaceId,
  type PlaceSource,
  type PoiCandidate,
  type LocalTime,
  type TripContents,
  type TripId,
  type Zone,
  type ZoneSource,
} from "../domain";

/** 2 since a point may be approximate; 1 holds nothing that is, so it reads as it is (spec/trip-format.md, "Changing the format"). */
const SCHEMA_VERSION = 2;
const READ_VERSIONS: readonly unknown[] = [1, SCHEMA_VERSION];
/** The most characters of "Your name (optional)" (spec/trip-format.md, "trip.json"). */
export const SHARED_BY_LIMIT = 100;
/** The version of deleted.json, which changes apart from trip.json's. */
const DELETED_VERSION = 1;
/** Where `TripFile.unknown` keeps a removal record of a kind this app does not know. */
export const UNKNOWN_REMOVAL = "removed.unknown:";

type Json = Record<string, unknown>;

/**
 * A trip as read from its file, plus the fields this app did not recognise, keyed by where they
 * were ("trip", "log:<id>", "log:<id>.time", ...). They are written back unchanged, so a newer
 * app's additions survive this one's save (spec/trip-format.md, "Changing the format"). Every
 * object the format defines has a key, so unknown fields are kept at any depth.
 *
 * A field whose values can grow keeps a value it does not know under "log:<id>.values" or
 * "photo:<id>.values": the contents hold the generic "other", and each "other" is written back as
 * the value it stood for, even when the app has changed the field's known values around it.
 */
export interface TripFile {
  contents: TripContents;
  unknown: Map<string, Json>;
  /**
   * Only in a share export (spec/trip-format.md, "trip.json"). Read to preview the file, and never
   * written to the device, Drive or a later export.
   */
  shared?: { sharedBy?: string; partial: boolean };
}

export type ReadResult = { ok: true; file: TripFile } | { ok: false; reason: "newer-version" | "invalid"; detail: string };

// ---- writing ----

export function writeTripFile({ contents, unknown, shared }: TripFile): string {
  const extra = (key: string) => unknown.get(key) ?? {};
  // Empty text is no text (spec/trip-format.md, "trip.json").
  const text = (key: string, value: string | undefined) => (value ? { [key]: value } : {});
  const time = (key: string, t: LocalTime) => ({ ...extra(key), instant: instantText(t.instant), zone: zoneText(t.zone), zoneSource: t.zoneSource });
  const stamp = (at: ChangeTime | undefined) => (at === undefined ? {} : { changedAt: instantText(at) });
  const removed = [
    ...(contents.removed ?? []).map((r) => ({ ...extra(`removed:${r.kind}:${r.id}`), kind: r.kind, id: r.id, at: instantText(r.at) })),
    // Records of kinds a newer app added, kept whole.
    ...[...unknown].filter(([key]) => key.startsWith(UNKNOWN_REMOVAL)).map(([, record]) => record),
  ];
  const { trip } = contents;
  // A save drops what is left of groups that no longer hold together (spec/trip-format.md, "A group is read from its stops").
  const groups = keepGroups(contents, contents);
  const file = {
    ...extra("file"),
    schemaVersion: SCHEMA_VERSION,
    ...(shared && { ...text("sharedBy", shared.sharedBy), partial: shared.partial }),
    trip: {
      ...extra("trip"),
      id: trip.id,
      ...stamp(trip.changedAt),
      name: trip.name,
      homeZone: zoneText(trip.homeZone),
      ...(trip.unplacedGapMinutes !== undefined && { unplacedGapMinutes: trip.unplacedGapMinutes }),
      // Unknown fields of a clock are kept by its camera, since corrections are replaced and added, never reordered by us.
      ...(trip.cameraClocks && trip.cameraClocks.length > 0 && { cameraClocks: trip.cameraClocks.map((c) => ({ ...extra(`trip.cameraClock:${c.camera}`), camera: c.camera, offsetMinutes: c.offsetMinutes, ...stamp(c.changedAt) })) }),
      ...(trip.importedFrom && { importedFrom: { ...extra("trip.importedFrom"), ...text("sharedBy", trip.importedFrom.sharedBy), at: instantText(trip.importedFrom.at) } }),
    },
    places: contents.places.map((p) => ({
      ...extra(`place:${p.id}`),
      id: p.id,
      ...stamp(p.changedAt),
      lat: p.lat,
      lng: p.lng,
      ...text("name", p.name),
      ...text("providerId", p.providerId),
      source: p.source,
      ...(p.lookUp === true && { lookUp: true }),
      ...(p.noNameNeeded === true && { noNameNeeded: true }),
      ...(p.approximate && { approximate: true }),
      // Unknown fields of a candidate are kept by its position; candidates are only ever dropped
      // all at once (when the place is named), never reordered, so a position keeps its meaning.
      ...(p.candidates && p.candidates.length > 0 && {
        candidates: p.candidates.map((c, i) => ({ ...extra(`place:${p.id}.candidate:${String(i)}`), name: c.name, tag: c.tag, distanceMeters: c.distanceMeters, providerId: c.providerId })),
      }),
    })),
    logs: contents.logs.map((l) => ({
      ...extra(`log:${l.id}`),
      id: l.id,
      ...stamp(l.changedAt),
      time: time(`log:${l.id}.time`, l.time),
      createdAt: instantText(l.createdAt),
      ...(l.placeId !== undefined && { placeId: l.placeId }),
      // A log has a place or a place to find, never both (spec/concepts.md, "Invariants").
      ...(l.placeId === undefined && l.toFind && { toFind: { ...extra(`log:${l.id}.toFind`), name: l.toFind.name, ...text("area", l.toFind.area) } }),
      ...text("title", l.title?.trim() ? l.title : undefined),
      ...text("description", l.description),
      ...(l.timeSetByUser && { timeSetByUser: true }),
      ...(l.placeSetByUser && { placeSetByUser: true }),
      ...(l.photosSetByUser && { photosSetByUser: true }),
      ...(l.private && { private: true }),
      ...grownTodo(unknown.get(`log:${l.id}.values`), l),
    })),
    photos: contents.photos.map((p) => ({
      ...extra(`photo:${p.id}`),
      id: p.id,
      ...stamp(p.changedAt),
      logId: p.logId,
      contentHash: p.contentHash,
      time: time(`photo:${p.id}.time`, p.time),
      timeSource: p.timeSource,
      coords: { ...extra(`photo:${p.id}.coords`), ...p.coords },
      ...text("camera", p.camera),
      ...grownEstimate(unknown.get(`photo:${p.id}.values`), p),
      ...(p.private && { private: true }),
    })),
    ...(groups && { groups: groups.map((g) => ({ ...extra(`group:${g.id}`), id: g.id, ...stamp(g.changedAt), name: g.name, logs: g.logIds })) }),
    ...(removed.length > 0 && { removed }),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A photo's estimate, with "other" put back to the value a newer app wrote. */
function grownEstimate(raw: Json | undefined, p: Photo): Json {
  if (p.estimated === undefined) return {};
  return { estimated: p.estimated === "other" && typeof raw?.estimated === "string" ? raw.estimated : p.estimated };
}

/** A log's to-do reasons, with each "other" put back to the value a newer app wrote. */
function grownTodo(raw: Json | undefined, l: Log): Json {
  if (l.todo === undefined) return {};
  // The app adds and removes only reasons it knows, keeping each "other" in order, so the n-th
  // "other" still stands for the n-th unknown value read.
  const before: unknown[] = Array.isArray(raw?.todo) ? raw.todo : [];
  const unknownValues = before.filter((v) => todoReason(v) === "other");
  let next = 0;
  return { todo: l.todo.map((r) => (r === "other" && next < unknownValues.length ? unknownValues[next++] : r)) };
}

/** "2026-10-22T04:21:19Z": milliseconds only when there are any. */
function instantText(ms: number): string {
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

function zoneText(zone: Zone): string {
  if (zone.kind === "iana") return zone.name;
  const sign = zone.minutes < 0 ? "-" : "+";
  const m = Math.abs(zone.minutes);
  return `${sign}${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// ---- reading ----

class Invalid extends Error {}

export function readTripFile(text: string): ReadResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid", detail: "not JSON" };
  }
  try {
    const file = object(json, "file");
    const version = file.schemaVersion;
    if (typeof version === "number" && version > SCHEMA_VERSION) {
      return { ok: false, reason: "newer-version", detail: `schemaVersion ${String(version)}, but this app reads ${String(SCHEMA_VERSION)}` };
    }
    if (!READ_VERSIONS.includes(version)) throw new Invalid(`schemaVersion: expected ${READ_VERSIONS.join(" or ")}`);
    return { ok: true, file: new Reader().trip(file) };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, reason: "invalid", detail: e.message };
    throw e;
  }
}

/**
 * Reads a trip.json kept in the folder `folderName`, on the device or in an archive. A file naming
 * another folder is refused, since saving would write to that folder and leave the photos behind.
 */
export function readTripIn(folderName: string, text: string): ReadResult {
  const result = readTripFile(text);
  if (result.ok && result.file.contents.trip.id !== folderName) {
    return { ok: false, reason: "invalid", detail: `trip.id: "${result.file.contents.trip.id}" does not match its folder "${folderName}"` };
  }
  return result;
}

/**
 * A trip's kept location history (spec/trip-format.md, "Kept location history"), checked as
 * trip.json is. Throws saying what is wrong: a file that fails is never read as nothing kept.
 */
export function readKeptHistory(text: string): KeptHistory {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Invalid("not JSON");
  }
  const file = object(json, "file");
  const history = object(file.history, "history");
  const items = <T>(v: unknown, at: string, read: (o: Json, at: string) => T): T[] => {
    if (!Array.isArray(v)) throw new Invalid(`${at}: expected a list`);
    return (v as unknown[]).map((item, i) => read(object(item, `${at}[${String(i)}]`), `${at}[${String(i)}]`));
  };
  const days = items(file.days, "days", (o, at) => ({ first: date(o, "first", at), last: date(o, "last", at) }));
  if (days.length === 0) throw new Invalid("days: expected at least one range");
  const time = (o: Json, key: string, at: string) => number(o, key, at, Number.MAX_SAFE_INTEGER);
  return {
    days,
    history: {
      stays: items(history.stays, "history.stays", (o, at) => ({ start: time(o, "start", at), end: time(o, "end", at), lat: number(o, "lat", at, 90), lng: number(o, "lng", at, 180) })),
      points: items(history.points, "history.points", (o, at) => ({ instant: time(o, "instant", at), lat: number(o, "lat", at, 90), lng: number(o, "lng", at, 180) })),
    },
  };
}

/** deleted.json as read: `raw` is the whole object, so unknown fields are written back. */
export type DeletedRead = { ok: true; deleted: Deleted; raw: Json } | { ok: false; reason: "newer-version" | "invalid"; detail: string };

/** A trip folder's deleted.json (spec/trip-format.md, "deleted.json"), checked as trip.json is. */
export function readDeletedFile(text: string): DeletedRead {
  const refused = (reason: "newer-version" | "invalid", detail: string): DeletedRead => ({ ok: false, reason, detail: `deleted.json: ${detail}` });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("invalid", "not JSON");
  }
  try {
    const file = object(json, "file");
    const version = file.schemaVersion;
    if (typeof version === "number" && version > DELETED_VERSION) return refused("newer-version", `schemaVersion ${String(version)}, but this app reads ${String(DELETED_VERSION)}`);
    if (version !== DELETED_VERSION) throw new Invalid(`schemaVersion: expected ${String(DELETED_VERSION)}`);
    const deletedAt = changeTime(instant(file.deletedAt, "deletedAt"));
    const restoredAt = file.restoredAt === undefined ? undefined : changeTime(instant(file.restoredAt, "restoredAt"));
    return { ok: true, raw: file, deleted: { deletedAt, ...(restoredAt !== undefined && { restoredAt }) } };
  } catch (e) {
    if (e instanceof Invalid) return refused("invalid", e.message);
    throw e;
  }
}

export function writeDeletedFile({ deletedAt, restoredAt }: Deleted, raw: Json = {}): string {
  const file = {
    ...raw,
    schemaVersion: DELETED_VERSION,
    deletedAt: instantText(deletedAt),
    ...(restoredAt !== undefined && { restoredAt: instantText(restoredAt) }),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** A calendar date, "YYYY-MM-DD". */
function date(o: Json, key: string, at: string): string {
  const v = o[key];
  const ms = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v) : Number.NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v) throw new Invalid(`${at}.${key}: expected a date like 2026-10-22`);
  return v;
}

/** Reads one file, collecting the unknown fields it meets on the way. */
class Reader {
  readonly unknown = new Map<string, Json>();

  private keep(key: string, o: Json, known: string[]): void {
    const rest = Object.fromEntries(Object.entries(o).filter(([k]) => !known.includes(k)));
    if (Object.keys(rest).length > 0) this.unknown.set(key, rest);
  }

  trip(file: Json): TripFile {
    this.keep("file", file, ["schemaVersion", "sharedBy", "partial", "trip", "places", "logs", "photos", "groups", "removed"]);

    const t = object(file.trip, "trip");
    this.keep("trip", t, ["id", "changedAt", "name", "homeZone", "unplacedGapMinutes", "cameraClocks", "importedFrom"]);
    const tripId = id(t, "trip") as TripId;
    const gap = t.unplacedGapMinutes;
    // Any whole number of minutes is kept, since a newer app may offer other gaps.
    if (gap !== undefined && (typeof gap !== "number" || !Number.isInteger(gap) || gap < 0)) throw new Invalid("trip.unplacedGapMinutes: expected a whole number of minutes, 0 or more");
    const cameraClocks = this.cameraClocks(t.cameraClocks);
    const importedFrom = this.importedFrom(t.importedFrom);
    const trip = {
      id: tripId,
      ...changedAt(t, "trip"),
      name: text(t, "name", "trip") ?? "",
      homeZone: zone(t.homeZone, "trip.homeZone"),
      ...(gap !== undefined && { unplacedGapMinutes: gap }),
      ...(cameraClocks.length > 0 && { cameraClocks }),
      ...(importedFrom && { importedFrom }),
    };

    const places = list(file.places, "places", (o, at): Place => {
      const placeId = id(o, at);
      this.keep(`place:${placeId}`, o, ["id", "changedAt", "lat", "lng", "name", "providerId", "source", "candidates", "lookUp", "noNameNeeded", "approximate"]);
      const name = text(o, "name", at);
      const providerId = text(o, "providerId", at);
      const candidates = this.candidates(o.candidates, `${at}.candidates`, `place:${placeId}`);
      const lookUp = setByUser(o, "lookUp", at);
      const noNameNeeded = setByUser(o, "noNameNeeded", at);
      const approximate = setByUser(o, "approximate", at);
      return {
        id: placeId as PlaceId,
        tripId,
        ...changedAt(o, at),
        lat: number(o, "lat", at, 90),
        lng: number(o, "lng", at, 180),
        ...(name !== undefined && { name }),
        ...(providerId !== undefined && { providerId }),
        source: oneOf<PlaceSource>(o, "source", at, ["search", "manual", "inferred"]),
        ...(candidates.length > 0 && { candidates }),
        ...(lookUp && { lookUp }),
        ...(noNameNeeded && { noNameNeeded }),
        ...(approximate && { approximate }),
      };
    });
    const placeIds = new Set<string>(places.map((p) => p.id));

    const logs = list(file.logs, "logs", (o, at): Log => {
      const logId = id(o, at);
      this.keep(`log:${logId}`, o, ["id", "changedAt", "time", "createdAt", "placeId", "toFind", "title", "description", "todo", "timeSetByUser", "placeSetByUser", "photosSetByUser", "private"]);
      const placeId = o.placeId === undefined ? undefined : id(o, at, "placeId");
      if (placeId !== undefined && !placeIds.has(placeId)) throw new Invalid(`${at}.placeId: no place "${placeId}"`);
      const toFind = this.toFind(o.toFind, `${at}.toFind`, `log:${logId}.toFind`, placeId !== undefined);
      const rawTitle = text(o, "title", at);
      // A title of spaces only is no title (spec/trip-format.md, "Empty text is no text").
      const title = rawTitle?.trim() ? rawTitle : undefined;
      const description = text(o, "description", at);
      const todo = this.todo(o, at, `log:${logId}.values`);
      const [timeSetByUser, placeSetByUser, photosSetByUser] = ["timeSetByUser", "placeSetByUser", "photosSetByUser"].map((k) => setByUser(o, k, at));
      const hidden = setByUser(o, "private", at);
      return {
        id: logId as LogId,
        tripId,
        ...changedAt(o, at),
        time: this.time(o.time, `${at}.time`, `log:${logId}.time`),
        createdAt: instant(o.createdAt, `${at}.createdAt`),
        ...(placeId !== undefined && { placeId: placeId as PlaceId }),
        ...(toFind !== undefined && { toFind }),
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(todo !== undefined && { todo }),
        ...(timeSetByUser && { timeSetByUser }),
        ...(placeSetByUser && { placeSetByUser }),
        ...(photosSetByUser && { photosSetByUser }),
        ...(hidden && { private: hidden }),
      };
    });
    const logIds = new Set<string>(logs.map((l) => l.id));

    const hashes = new Set<string>();
    const photos = list(file.photos, "photos", (o, at): Photo => {
      const photoId = id(o, at);
      // `clockApplied` is listed so that one found in a file is dropped, not kept: it could be stale.
      this.keep(`photo:${photoId}`, o, ["id", "changedAt", "logId", "contentHash", "time", "timeSource", "coords", "estimated", "camera", "clockApplied", "private"]);
      const logId = id(o, at, "logId");
      if (!logIds.has(logId)) throw new Invalid(`${at}.logId: no log "${logId}"`);
      const contentHash = o.contentHash;
      if (typeof contentHash !== "string" || !/^[0-9a-f]{64}$/.test(contentHash)) {
        throw new Invalid(`${at}.contentHash: expected a SHA-256 as 64 lowercase hex characters`);
      }
      if (hashes.has(contentHash)) throw new Invalid(`${at}.contentHash: another photo has the same content`);
      hashes.add(contentHash);
      const estimated = this.estimated(o, at, `photo:${photoId}.values`);
      const camera = text(o, "camera", at);
      const hidden = setByUser(o, "private", at);
      const timeSource = oneOf(o, "timeSource", at, ["metadata", "file"]);
      // Every photo on a camera's clock has the file's own correction of that camera: worked out,
      // never stored, so that an app that does not know of it cannot leave it stale.
      const clockApplied = onCameraClock({ ...(camera !== undefined && { camera }), timeSource }) ? (cameraClocks.find((c) => c.camera === camera)?.offsetMinutes ?? 0) : undefined;
      return {
        id: photoId as PhotoId,
        tripId,
        ...changedAt(o, at),
        logId: logId as LogId,
        contentHash,
        time: this.time(o.time, `${at}.time`, `photo:${photoId}.time`),
        timeSource,
        coords: this.coords(o.coords, `${at}.coords`, `photo:${photoId}.coords`),
        ...(estimated !== undefined && { estimated }),
        ...(camera !== undefined && { camera }),
        ...(clockApplied !== undefined && { clockApplied }),
        ...(hidden && { private: hidden }),
      };
    });

    const groups = file.groups === undefined ? [] : list(file.groups, "groups", (o, at): Group => {
      const groupId = id(o, at);
      this.keep(`group:${groupId}`, o, ["id", "changedAt", "name", "logs"]);
      if (!Array.isArray(o.logs) || !o.logs.every((l) => typeof l === "string")) throw new Invalid(`${at}.logs: expected a list of log identifiers`);
      // A listed log the trip no longer has is ignored.
      const listed = o.logs.filter((l) => logIds.has(l)) as LogId[];
      return { id: groupId as GroupId, tripId, ...changedAt(o, at), name: text(o, "name", at) ?? "", logIds: listed };
    });

    const removed = this.removals(file.removed);
    const shared = sharedFields(file);
    return { contents: { trip, places, logs, photos, ...(groups.length > 0 && { groups }), ...(removed.length > 0 && { removed }) }, unknown: this.unknown, ...(shared && { shared }) };
  }

  private importedFrom(v: unknown): { sharedBy?: string; at: number } | undefined {
    if (v === undefined) return undefined;
    const at = "trip.importedFrom";
    const o = object(v, at);
    this.keep(at, o, ["sharedBy", "at"]);
    const sharedBy = text(o, "sharedBy", at);
    return { ...(sharedBy !== undefined && { sharedBy }), at: instant(o.at, `${at}.at`) };
  }

  /** The removal records of the kinds this app knows; the others are kept to be written back. */
  private removals(v: unknown): Removal[] {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new Invalid("removed: expected a list");
    return (v as unknown[]).flatMap((item, i): Removal[] => {
      const at = `removed[${String(i)}]`;
      const o = object(item, at);
      const kind = required(o, "kind", at);
      const removedId = id(o, at);
      const when = changeTime(instant(o.at, `${at}.at`));
      if (kind !== "place" && kind !== "log" && kind !== "photo" && kind !== "group") {
        this.unknown.set(`${UNKNOWN_REMOVAL}${kind}:${removedId}`, o);
        return [];
      }
      this.keep(`removed:${kind}:${removedId}`, o, ["kind", "id", "at"]);
      return [{ kind, id: removedId, at: when }];
    });
  }

  /**
   * A log's place to find. Checked even when it is then dropped, since a wrong type is a broken
   * file; one beside a place is dropped, as is an empty name (spec/trip-format.md, "trip.json").
   */
  private toFind(v: unknown, at: string, key: string, hasPlace: boolean): PlaceToFind | undefined {
    if (v === undefined) return undefined;
    const o = object(v, at);
    const name = text(o, "name", at);
    const area = text(o, "area", at);
    if (name === undefined || hasPlace) return undefined;
    this.keep(key, o, ["name", "area"]);
    return { name, ...(area !== undefined && { area }) };
  }

  /** Any whole number of minutes is kept as written, since only the app's own screens limit it to 48 hours. */
  private cameraClocks(v: unknown): CameraClock[] {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new Invalid("trip.cameraClocks: expected a list");
    const seen = new Set<string>();
    return (v as unknown[]).map((item, i): CameraClock => {
      const at = `trip.cameraClocks[${String(i)}]`;
      const o = object(item, at);
      const camera = required(o, "camera", at);
      const offsetMinutes = wholeMinutes(o.offsetMinutes, `${at}.offsetMinutes`);
      if (seen.has(camera)) throw new Invalid(`${at}.camera: "${camera}" is corrected twice`);
      seen.add(camera);
      this.keep(`trip.cameraClock:${camera}`, o, ["camera", "offsetMinutes", "changedAt"]);
      return { camera, offsetMinutes, ...changedAt(o, at) };
    });
  }

  private candidates(v: unknown, at: string, key: string): PoiCandidate[] {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new Invalid(`${at}: expected a list`);
    return (v as unknown[]).map((item, i): PoiCandidate => {
      const itemAt = `${at}[${String(i)}]`;
      const o = object(item, itemAt);
      this.keep(`${key}.candidate:${String(i)}`, o, ["name", "tag", "distanceMeters", "providerId"]);
      const distance = o.distanceMeters;
      if (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0) throw new Invalid(`${itemAt}.distanceMeters: expected a number of metres, 0 or more`);
      return { name: required(o, "name", itemAt), tag: required(o, "tag", itemAt), distanceMeters: distance, providerId: required(o, "providerId", itemAt) };
    });
  }

  /** Keeps a value this app does not know, to write back as it was. */
  private keepValue(key: string, field: string, value: unknown): void {
    this.unknown.set(key, { ...this.unknown.get(key), [field]: value });
  }

  private estimated(o: Json, at: string, key: string): EstimateKind | undefined {
    const v = o.estimated;
    if (v === undefined) return undefined;
    if (typeof v !== "string") throw new Invalid(`${at}.estimated: expected text`);
    if (v === "neighbours" || v === "history" || v === "set-time") return v;
    this.keepValue(key, "estimated", v);
    return "other";
  }

  private todo(o: Json, at: string, key: string): TodoReason[] | undefined {
    const v = o.todo;
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || !v.every((r) => typeof r === "string")) throw new Invalid(`${at}.todo: expected a list of reasons as text`);
    const reasons = v.map((r) => todoReason(r));
    if (reasons.includes("other")) this.keepValue(key, "todo", v);
    return reasons;
  }

  private time(v: unknown, at: string, key: string): LocalTime {
    const o = object(v, at);
    this.keep(key, o, ["instant", "zone", "zoneSource"]);
    return {
      instant: instant(o.instant, `${at}.instant`),
      zone: zone(o.zone, `${at}.zone`),
      zoneSource: oneOf<ZoneSource>(o, "zoneSource", at, ["metadata", "coordinates", "trip", "user"]),
    };
  }

  private coords(v: unknown, at: string, key: string): PhotoCoords {
    const o = object(v, at);
    this.keep(key, o, ["kind", "lat", "lng", "approximate"]);
    const kind = oneOf(o, "kind", at, ["present", "absent", "stripped"]);
    switch (kind) {
      case "present": {
        const approximate = setByUser(o, "approximate", at);
        return { kind, lat: number(o, "lat", at, 90), lng: number(o, "lng", at, 180), ...(approximate && { approximate }) };
      }
      case "absent":
      case "stripped":
        return { kind };
    }
  }
}

/** A share export's own two fields; either one marks the file as shared (spec/trip-format.md, "trip.json"). */
function sharedFields({ sharedBy, partial }: Json): TripFile["shared"] {
  if (sharedBy !== undefined && (typeof sharedBy !== "string" || sharedBy === "" || sharedBy.length > SHARED_BY_LIMIT)) {
    throw new Invalid(`sharedBy: expected a name of 1 to ${String(SHARED_BY_LIMIT)} characters`);
  }
  if (partial !== undefined && typeof partial !== "boolean") throw new Invalid("partial: expected true or false");
  if (sharedBy === undefined && partial === undefined) return undefined;
  return { ...(sharedBy !== undefined && { sharedBy }), partial: partial === true };
}

/** A clock correction, of either sign. */
function wholeMinutes(v: unknown, at: string): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new Invalid(`${at}: expected a whole number of minutes`);
  return v;
}

/** An item's change time; absent in files from before change times. */
function changedAt(o: Json, at: string): { changedAt?: ChangeTime } {
  return o.changedAt === undefined ? {} : { changedAt: changeTime(instant(o.changedAt, `${at}.changedAt`)) };
}

/** A mark the user's edits leave on a log: written only when true, so false is not a valid value. */
function setByUser(o: Json, key: string, at: string): true | undefined {
  const v = o[key];
  if (v === undefined) return undefined;
  if (v !== true) throw new Invalid(`${at}.${key}: expected true, or leave it out`);
  return true;
}

function todoReason(v: unknown): TodoReason {
  return v === "no-place" || v === "time-from-file" ? v : "other";
}

function object(v: unknown, at: string): Json {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Invalid(`${at}: expected an object`);
  return v as Json;
}

/** A list of objects with unique identifiers. */
function list<T extends { id: string }>(v: unknown, at: string, read: (o: Json, at: string) => T): T[] {
  if (!Array.isArray(v)) throw new Invalid(`${at}: expected a list`);
  const seen = new Set<string>();
  return (v as unknown[]).map((item, i) => {
    const itemAt = `${at}[${String(i)}]`;
    const value = read(object(item, itemAt), itemAt);
    if (seen.has(value.id)) throw new Invalid(`${itemAt}.id: "${value.id}" is used twice`);
    seen.add(value.id);
    return value;
  });
}

/** Whether `text` is shaped as an identifier; a dot is not allowed, so `.history` is no trip's. */
export function isId(text: string): boolean {
  return /^[A-Za-z0-9_-]{1,100}$/.test(text);
}

/** An identifier: safe as a folder name (spec/trip-format.md, "trip.json"). */
function id(o: Json, at: string, key = "id"): string {
  const v = o[key];
  if (typeof v !== "string" || !isId(v)) {
    throw new Invalid(`${at}.${key}: expected an identifier of letters, digits, - and _`);
  }
  return v;
}

/** Optional text; empty text reads as absent. */
function text(o: Json, key: string, at: string): string | undefined {
  const v = o[key];
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string") throw new Invalid(`${at}.${key}: expected text`);
  return v;
}

/** Text that must be there. */
function required(o: Json, key: string, at: string): string {
  const v = text(o, key, at);
  if (v === undefined) throw new Invalid(`${at}.${key}: expected text`);
  return v;
}

function number(o: Json, key: string, at: string, limit: number): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit) throw new Invalid(`${at}.${key}: expected a number within ±${String(limit)}`);
  return v;
}

function oneOf<T extends string>(o: Json, key: string, at: string, values: readonly T[]): T {
  const v = o[key];
  if (!values.includes(v as T)) throw new Invalid(`${at}.${key}: expected one of ${values.join(", ")}`);
  return v as T;
}

function instant(v: unknown, at: string): number {
  // UTC only, as written; a local time here would be ambiguous.
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v)) {
    throw new Invalid(`${at}: expected a UTC time like 2026-10-22T04:21:19Z`);
  }
  const ms = Date.parse(v);
  if (Number.isNaN(ms)) throw new Invalid(`${at}: not a real date`);
  return ms;
}

function zone(v: unknown, at: string): Zone {
  if (typeof v !== "string") throw new Invalid(`${at}: expected a zone like +09:00 or Asia/Tokyo`);
  if (/^[+-]/.test(v)) {
    const offset = parseExifOffset(v);
    if (!offset) throw new Invalid(`${at}: "${v}" is not an offset between -12:00 and +14:00`);
    return offset;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v });
  } catch {
    throw new Invalid(`${at}: "${v}" is not a known time zone`);
  }
  return { kind: "iana", name: v };
}
