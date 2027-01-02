/**
 * Reading a location history file (spec/features/location-history.md, "Files read"). The file is
 * untrusted: nothing is assumed of its shape, and what cannot be read is left out. It is kept on
 * its own so a real export that differs from the public descriptions can correct it here and
 * nowhere else. Parsing is by hand and not with the browser's XML parser, so it runs the same in
 * the page, a worker and the tests.
 */
import type { HistoryPoint, HistoryStay, LocationHistory } from "../domain";

/** A file that is not a location history in a shape this app reads; the message is shown as it is. */
/** What is wrong with a file, for the screen to word in the interface's language. */
export type HistoryFault = "empty" | "neither" | "bad-gpx" | "cut-gpx" | "not-gpx" | "cut" | "not-segments" | "not-list" | "no-lists";

/** The same in English, as the error's own message. */
const FAULTS: Record<HistoryFault, string> = {
  empty: "it is empty",
  neither: "it is neither GPX nor JSON",
  "bad-gpx": "it is not valid GPX",
  "cut-gpx": "it is not valid GPX, or is cut short",
  "not-gpx": "it is not GPX",
  cut: "it is cut short",
  "not-segments": "it is a list, but not of the segments of a Timeline export",
  "not-list": "it is neither a list nor an object",
  "no-lists": "it holds none of the lists a location history has",
};

export class HistoryRefusal extends Error {
  constructor(readonly fault: HistoryFault) {
    super(`This file is not a location history this app can read: ${FAULTS[fault]}`);
  }
}

const refusal = (fault: HistoryFault) => new HistoryRefusal(fault);

/**
 * The positions and stays a file holds. Throws an Error with a plain message when the file is
 * none of the shapes read; a history with nothing in it is an empty one, not an error.
 */
export function readLocationHistory(text: string): LocationHistory {
  // A byte order mark is the first thing some editors and loggers write.
  const body = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).trim();
  if (body === "") throw refusal("empty");
  if (body.startsWith("<")) return readGpx(body);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw refusal("neither");
  }
  return readJson(json);
}

// ---- Times and points ----

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/;

/** An ISO 8601 time as an instant; one written without a zone is UTC, as GPX defines it. */
function isoInstant(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = ISO.exec(value.trim());
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return undefined;
  const millis = m[7] ? Math.round(Number(`0.${m[7]}`) * 1000) : 0;
  let offset = 0;
  const zone = m[8];
  if (zone && zone !== "Z") {
    const digits = zone.replace(":", "");
    const sign = digits.startsWith("-") ? -1 : 1;
    offset = sign * (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5) || "0"));
  }
  const instant = Date.UTC(year, month - 1, day, hour, minute, second, millis) - offset * 60_000;
  return Number.isFinite(instant) ? instant : undefined;
}

/** Epoch milliseconds, written as a number or as digits. */
function epochMillis(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : undefined;
  return n !== undefined && Number.isFinite(n) ? n : undefined;
}

/** A time written either way a Takeout file writes them: ISO text, or epoch milliseconds. */
const anyInstant = (iso: unknown, millis: unknown): number | undefined => isoInstant(iso) ?? epochMillis(millis);

function valid(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** "35.0116°, 135.7681°" (Android) or "geo:35.0116,135.7681" (iPhone). */
const LAT_LNG = /^(?:geo:)?\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?$/;
function latLng(value: unknown): { lat: number; lng: number } | undefined {
  if (typeof value !== "string") return undefined;
  const m = LAT_LNG.exec(value.trim());
  if (!m) return undefined;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return valid(lat, lng) ? { lat, lng } : undefined;
}

/** A Takeout location: degrees times ten million. */
function e7(value: unknown): { lat: number; lng: number } | undefined {
  const o = record(value);
  if (!o || typeof o.latitudeE7 !== "number" || typeof o.longitudeE7 !== "number") return undefined;
  const [lat, lng] = [o.latitudeE7 / 1e7, o.longitudeE7 / 1e7];
  return valid(lat, lng) ? { lat, lng } : undefined;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** What is read so far, built up entry by entry; an entry that cannot be read is skipped. */
class Collector {
  readonly stays: HistoryStay[] = [];
  readonly points: HistoryPoint[] = [];

  point(instant: number | undefined, at: { lat: number; lng: number } | undefined): void {
    if (instant !== undefined && at) this.points.push({ instant, lat: at.lat, lng: at.lng });
  }

  stay(start: number | undefined, end: number | undefined, at: { lat: number; lng: number } | undefined): void {
    if (start !== undefined && end !== undefined && end >= start && at) this.stays.push({ start, end, lat: at.lat, lng: at.lng });
  }

  result(): LocationHistory {
    return { stays: this.stays, points: this.points };
  }
}

// ---- GPX ----

/**
 * Every track point, route point and waypoint with a time. A small scanner rather than a parser:
 * it checks that tags open and close in order, which is enough to refuse a file cut short, and it
 * reads only what the history needs.
 */
function readGpx(xml: string): LocationHistory {
  const out = new Collector();
  const tag = /<(\/?)([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[^\s=<>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
  // Parts that carry nothing of ours: comments, CDATA, processing instructions and declarations.
  const skipped = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>/y;
  const open: { name: string; lat?: number | undefined; lng?: number | undefined; time?: string | undefined }[] = [];
  let root: string | undefined;
  let at = 0;
  while (at < xml.length) {
    const next = xml.indexOf("<", at);
    if (next === -1) {
      if (xml.slice(at).trim() !== "") throw refusal("bad-gpx");
      break;
    }
    const text = xml.slice(at, next);
    skipped.lastIndex = next;
    if (skipped.test(xml)) {
      at = skipped.lastIndex;
      continue;
    }
    tag.lastIndex = next;
    const m = tag.exec(xml);
    if (!m) throw refusal("cut-gpx");
    at = tag.lastIndex;
    const [, closing, qualified, attributes, selfClosing] = m;
    const name = (qualified ?? "").replace(/^.*:/, "");
    if (closing) {
      const top = open.pop();
      if (!top || top.name !== name) throw refusal("bad-gpx");
      if (name === "time") {
        const parent = open.at(-1);
        if (parent && POINTS.has(parent.name)) parent.time = text;
      } else if (POINTS.has(name)) {
        const lat = top.lat;
        const lng = top.lng;
        out.point(isoInstant(top.time), lat !== undefined && lng !== undefined && valid(lat, lng) ? { lat, lng } : undefined);
      }
      continue;
    }
    if (root === undefined) {
      root = name;
      if (name !== "gpx") throw refusal("not-gpx");
    }
    const frame = { name, ...(POINTS.has(name) && pointAttributes(attributes ?? "")) };
    if (selfClosing) continue;
    open.push(frame);
  }
  if (root === undefined) throw refusal("not-gpx");
  if (open.length > 0) throw refusal("cut");
  return out.result();
}

const POINTS = new Set(["trkpt", "rtept", "wpt"]);

function pointAttributes(attributes: string): { lat?: number; lng?: number } {
  const read = (name: string) => {
    const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
    const value = m?.[1] ?? m?.[2];
    return value !== undefined && value.trim() !== "" ? Number(value) : undefined;
  };
  const [lat, lng] = [read("lat"), read("lon")];
  return { ...(lat !== undefined && { lat }), ...(lng !== undefined && { lng }) };
}

// ---- JSON ----

function readJson(json: unknown): LocationHistory {
  const out = new Collector();
  if (Array.isArray(json)) {
    // The iPhone's export: a list of segments.
    const segments = json as unknown[];
    if (segments.length > 0 && !segments.some(isSegment)) throw refusal("not-segments");
    segments.forEach((s) => { readSegment(out, s); });
    return out.result();
  }
  const o = record(json);
  if (!o) throw refusal("not-list");
  const known = ["semanticSegments", "rawSignals", "locations", "timelineObjects"].filter((k) => Array.isArray(o[k]));
  if (known.length === 0) throw refusal("no-lists");

  for (const s of list(o.semanticSegments)) readSegment(out, s);
  for (const signal of list(o.rawSignals)) {
    const position = record(record(signal)?.position);
    out.point(isoInstant(position?.timestamp), latLng(position?.LatLng));
  }
  for (const l of list(o.locations)) {
    const at = record(l);
    out.point(anyInstant(at?.timestamp, at?.timestampMs), e7(at));
  }
  for (const t of list(o.timelineObjects)) readTimelineObject(out, t);
  return out.result();
}

const isSegment = (s: unknown) => typeof record(s)?.startTime === "string" && typeof record(s)?.endTime === "string";

/** A Timeline segment, Android's or iPhone's: they differ in how a position is written, not in what they mean. */
function readSegment(out: Collector, value: unknown): void {
  const s = record(value);
  if (!s) return;
  const start = isoInstant(s.startTime);
  const end = isoInstant(s.endTime);

  const visit = record(s.visit);
  if (visit) {
    const place = record(visit.topCandidate)?.placeLocation;
    out.stay(start, end, latLng(typeof place === "string" ? place : record(place)?.latLng));
  }

  const activity = record(s.activity);
  if (activity) {
    const position = (v: unknown) => latLng(typeof v === "string" ? v : record(v)?.latLng);
    out.point(start, position(activity.start));
    out.point(end, position(activity.end));
  }

  for (const entry of list(s.timelinePath)) {
    const p = record(entry);
    if (!p) continue;
    // Android gives each point a time; the iPhone, minutes after the segment's start.
    const offset = typeof p.durationMinutesOffsetFromStartTime === "number" ? p.durationMinutesOffsetFromStartTime : Number(p.durationMinutesOffsetFromStartTime);
    const instant = p.time !== undefined ? isoInstant(p.time) : start !== undefined && Number.isFinite(offset) ? start + offset * 60_000 : undefined;
    out.point(instant, latLng(p.point));
  }
}

/** An entry of Takeout's older `timelineObjects`: a place visit is a stay, an activity segment two positions. */
function readTimelineObject(out: Collector, value: unknown): void {
  const o = record(value);
  const duration = (d: unknown) => {
    const r = record(d);
    return { start: anyInstant(r?.startTimestamp, r?.startTimestampMs), end: anyInstant(r?.endTimestamp, r?.endTimestampMs) };
  };
  const visit = record(o?.placeVisit);
  if (visit) {
    const { start, end } = duration(visit.duration);
    out.stay(start, end, e7(visit.location));
  }
  const activity = record(o?.activitySegment);
  if (activity) {
    const { start, end } = duration(activity.duration);
    out.point(start, e7(activity.startLocation));
    out.point(end, e7(activity.endLocation));
  }
}
