/**
 * Reading what the user types or pastes into "Add a place" (spec/features/map.md, "What a map
 * app shares, and coordinates"): a name to search for, what a map app shares (a link, or a name
 * and address with a link), or a pair of coordinates. All of it is read on the device. A link is
 * never part of the text searched for.
 */
import { gcj02ToWgs84 } from "./gcj02";

export type PlaceInput =
  /** A point read from a link or a pair of coordinates, in WGS-84 (GCJ-02 already converted). */
  | { kind: "point"; lat: number; lng: number; name?: string | undefined; address?: string | undefined; source: "link" | "coordinates" }
  /** Text to search for. `address` was shared beside a link: shown on the confirm step, never searched. */
  | { kind: "search"; text: string; address?: string | undefined }
  /** A bare short link, which holds no point until opened. */
  | { kind: "short-link" }
  /** A link with no point of a place in it; `name` and `address` are what was shared beside it, if anything. */
  | { kind: "no-position"; name?: string; address?: string }
  /** A pair that cannot be a point on Earth. */
  | { kind: "not-coordinates" }
  /** A link the app does not read, with no name beside it to search for. */
  | { kind: "unknown-link" };

/** What a link says, before the text around it is taken into account. */
type LinkReading =
  | { kind: "point"; lat: number; lng: number; name?: string | undefined; address?: string | undefined }
  | { kind: "short-link" }
  | { kind: "no-position" }
  | { kind: "unknown-link" };

const NUMBER = String.raw`[-+]?\d+(?:\.\d+)?`;
const COORDINATES = new RegExp(String.raw`^(${NUMBER})\s*[,;\s]\s*(${NUMBER})$`);

/** A latitude and longitude that are a point on Earth, or undefined. */
function onEarth(lat: number, lng: number): { lat: number; lng: number } | undefined {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}

/** "35.0147, 135.678", latitude first, separated by a comma, a space or a semicolon. */
function coordinates(text: string): PlaceInput | undefined {
  const m = COORDINATES.exec(text);
  if (!m) return undefined;
  const point = onEarth(Number(m[1]), Number(m[2]));
  return point ? { kind: "point", ...point, source: "coordinates" } : { kind: "not-coordinates" };
}

/** Decodes a part of a link: + as a space and %-escapes as text, or the part as it is if malformed. */
function decode(part: string): string {
  const spaced = part.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

/** A name that is only the pin's coordinates, as a dropped pin's "35°00'53.0"N 135°46'42.0"E". */
const onlyCoordinates = (name: string) => name.includes("°") || COORDINATES.test(name.trim());

/**
 * Google Maps: short links, then a full link's point, the place's own (!3d!4d) before the view's
 * centre (@), or the point it is asked to show (`maps?q=<lat>,<lng>`). A search or directions link
 * has no point of a place, whatever @ it carries.
 */
function googleLink(url: URL): LinkReading | undefined {
  const host = url.hostname.toLowerCase();
  if (host === "maps.app.goo.gl" || (host === "goo.gl" && url.pathname.startsWith("/maps"))) return { kind: "short-link" };
  const isGoogle = /(^|\.)google\.[a-z.]+$/.test(host);
  if (!isGoogle || !(url.pathname.startsWith("/maps") || host.startsWith("maps."))) return undefined;
  if (/^\/maps\/(search|dir)(\/|$)/.test(url.pathname)) return { kind: "no-position" };

  const whole = decode(url.pathname) + url.search;
  const own = new RegExp(String.raw`!3d(${NUMBER})!4d(${NUMBER})`).exec(whole);
  const view = new RegExp(String.raw`@(${NUMBER}),(${NUMBER})`).exec(whole);
  const asked = new RegExp(String.raw`^(${NUMBER}),\s*(${NUMBER})$`).exec(url.searchParams.get("q")?.trim() ?? "");
  const found = own ?? view ?? asked;
  const point = found && onEarth(Number(found[1]), Number(found[2]));
  if (!point) return { kind: "no-position" };

  const placed = /^\/maps\/place\/([^/]+)/.exec(url.pathname);
  const name = placed?.[1] === undefined ? undefined : decode(placed[1]).trim();
  return { kind: "point", ...point, name: name && !onlyCoordinates(name) ? name : undefined };
}

/**
 * Amap (高德地图): its short link, and the longer links that carry a point, in GCJ-02:
 * `wb.amap.com/?p=<id>,<lat>,<lng>,<name>,<address>` and `uri.amap.com/marker?position=<lng>,<lat>&name=…`.
 * A place page that is only an identifier has no point.
 */
function amapLink(url: URL): LinkReading | undefined {
  const host = url.hostname.toLowerCase();
  if (!/(^|\.)amap\.com$/.test(host)) return undefined;
  if (host === "surl.amap.com") return { kind: "short-link" };

  const p = url.searchParams.get("p");
  if (p !== null) {
    const [, lat, lng, ...rest] = p.split(",");
    // The name may hold commas; the address is the last field.
    const address = rest.length > 1 ? rest.at(-1) : undefined;
    const name = (rest.length > 1 ? rest.slice(0, -1) : rest).join(",").trim();
    const point = onEarth(Number(lat), Number(lng));
    if (point) return { kind: "point", ...gcj02ToWgs84(point.lat, point.lng), name: name || undefined, address: address?.trim() || undefined };
  }

  const lngLat = url.searchParams.get("position") ?? url.searchParams.get("lnglat") ?? url.searchParams.get("dest");
  if (lngLat !== null) {
    const [lng, lat] = lngLat.split(",");
    const point = onEarth(Number(lat), Number(lng));
    const name = (url.searchParams.get("name") ?? url.searchParams.get("destName"))?.trim();
    if (point) return { kind: "point", ...gcj02ToWgs84(point.lat, point.lng), name: name || undefined };
  }
  return { kind: "no-position" };
}

/** One reader per source; a new one (Apple Maps) is one more function here. */
const linkReaders = [googleLink, amapLink];

function readLink(text: string): LinkReading {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: "unknown-link" };
  }
  for (const reader of linkReaders) {
    const read = reader(url);
    if (read) return read;
  }
  // A link from a source the app does not read is not guessed at.
  return { kind: "unknown-link" };
}

const LINK = /https?:\/\/\S+/g;

export function readPlaceInput(text: string): PlaceInput {
  const trimmed = text.trim();
  const links = trimmed.match(LINK) ?? [];
  if (links.length === 0) return coordinates(trimmed) ?? { kind: "search", text: trimmed };

  // What a map app shares: a name on the first line, then perhaps a kind, then an address.
  const lines = trimmed.replace(LINK, "").split("\n").map((l) => l.trim()).filter((l) => l !== "");
  // A dropped pin's name is only its coordinates, which the link holds better.
  const name = lines[0] !== undefined && !onlyCoordinates(lines[0]) ? lines[0] : undefined;
  const address = lines.length > 1 ? lines.at(-1) : undefined;

  const readings = links.map(readLink);
  const point = readings.find((r) => r.kind === "point");
  if (point) return { ...point, name: point.name ?? name, address: point.address ?? address, source: "link" };
  // The name shared beside it is kept: it can still be written down as a place to find.
  if (readings.some((r) => r.kind === "no-position")) {
    return { kind: "no-position", ...(name !== undefined && { name }), ...(address !== undefined && { address }) };
  }
  // Short links, or links the app does not read: the name shared beside them is searched for, as
  // if typed, and an address alone when there is no name.
  if (name !== undefined) return { kind: "search", text: name, ...(address !== undefined && { address }) };
  if (address !== undefined) return { kind: "search", text: address };
  return readings.some((r) => r.kind === "short-link") ? { kind: "short-link" } : { kind: "unknown-link" };
}
