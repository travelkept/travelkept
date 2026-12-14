/**
 * Where a place search is biased (spec/features/map.md, "By name"): around the places of the
 * current log's day, else the trip's places, else the map's view. A bias only ranks results, and
 * a middle of two cities is countryside that ranks worse than no bias, so places or a view that
 * reach further than BIAS_RADIUS_METERS from their middle give none, with no fallback.
 */
import { distanceMeters } from "./distance";
import { unwrapLongitudes } from "./longitudes";

interface Point {
  lat: number;
  lng: number;
}

/** A map's view, west to east and south to north, in degrees. */
export interface MapView {
  west: number;
  south: number;
  east: number;
  north: number;
}

const BIAS_RADIUS_METERS = 60_000;

/** A longitude in -180 to 180, whatever turns it was unwrapped by. */
const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

/** The middle of the points, longitudes taken the short way round, and how far the furthest lies from it. */
function middleOf(points: readonly Point[]): { middle: Point; reach: number } {
  const lngs = unwrapLongitudes(points);
  const lat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const lng = lngs.reduce((sum, l) => sum + l, 0) / lngs.length;
  const reach = Math.max(...points.map((p, i) => distanceMeters(lat, lng, p.lat, lngs[i] ?? p.lng)));
  return { middle: { lat, lng: wrap(lng) }, reach };
}

export function searchBias(from: { day: readonly Point[]; trip: readonly Point[]; view?: MapView | undefined }): Point | undefined {
  let chosen: { middle: Point; reach: number } | undefined;
  if (from.day.length > 0) chosen = middleOf(from.day);
  else if (from.trip.length > 0) chosen = middleOf(from.trip);
  else if (from.view) {
    const { west, south, east, north } = from.view;
    const lng = (west + east) / 2, lat = (south + north) / 2;
    chosen = { middle: { lat, lng: wrap(lng) }, reach: Math.max(distanceMeters(lat, lng, north, east), distanceMeters(lat, lng, south, east)) };
  }
  return chosen && chosen.reach <= BIAS_RADIUS_METERS ? chosen.middle : undefined;
}

/**
 * Whether a result lies around the bias, within the same distance a bias may reach: such results
 * are shown before the rest (spec/features/map.md, "By name", "A near match comes first").
 */
export function nearBias(bias: Point, point: Point): boolean {
  return distanceMeters(bias.lat, bias.lng, point.lat, point.lng) <= BIAS_RADIUS_METERS;
}
