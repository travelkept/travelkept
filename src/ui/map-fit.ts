/**
 * Places points on a map area the way a real web map does: Web Mercator, one scale in both
 * directions, zoomed so every point fits inside the area. When the area changes size the points
 * are refitted, never stretched (spec/features/map.md).
 */
import { unwrapLongitudes } from "../domain";

export interface Box {
  width: number;
  height: number;
  /** Space kept clear inside each edge, in pixels. */
  inset: { top: number; right: number; bottom: number; left: number };
}

/**
 * Whether any of the area is left inside the insets. A map passing through a height that leaves
 * none, as it grows back from the strip above a sheet, has nothing to fit into.
 */
export function hasRoom({ width, height, inset }: Box): boolean {
  return width > inset.left + inset.right && height > inset.top + inset.bottom;
}

export interface Point {
  x: number;
  y: number;
}

const RAD = Math.PI / 180;

function mercator(lat: number, lng: number): Point {
  return { x: lng * RAD, y: -Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) };
}

/** Pixel positions for each coordinate, in the same order. */
export function fitToBox(coords: readonly { lat: number; lng: number }[], box: Box): Point[] {
  if (coords.length === 0) return [];
  // Unwrapped, so a trip across the date line or the 0° meridian stays in one piece.
  const lngs = unwrapLongitudes(coords);
  const projected = coords.map((c, i) => mercator(c.lat, lngs[i] ?? c.lng));
  const xs = projected.map((p) => p.x), ys = projected.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);

  const { top, right, bottom, left } = box.inset;
  const room = { width: Math.max(1, box.width - left - right), height: Math.max(1, box.height - top - bottom) };
  const spanX = maxX - minX, spanY = maxY - minY;
  // One scale for both directions: the tighter of the two fits. Points too close for the scale
  // to be a number (a span of a few hundred-thousandths of a nanometre overflows it) are one place.
  const fit = Math.min(spanX ? room.width / spanX : Infinity, spanY ? room.height / spanY : Infinity);
  const scale = Number.isFinite(fit) ? fit : 1;

  // Center the points in the room left over by the tighter direction.
  const offsetX = left + (room.width - spanX * scale) / 2;
  const offsetY = top + (room.height - spanY * scale) / 2;
  return projected.map((p) => ({ x: offsetX + (p.x - minX) * scale, y: offsetY + (p.y - minY) * scale }));
}
