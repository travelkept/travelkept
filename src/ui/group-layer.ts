/**
 * What the drawn map shows of each group at its zoom (spec/features/map.md, "Groups on the map"):
 * which show as one marker, and the outline around the stops of the others. Zoom is all it depends
 * on, since panning moves every point alike.
 */
import type { Map as MapLibre } from "maplibre-gl";
import { hull, showsAsOne, type GroupId, type GroupMark, type Log, type PlaceId, type ScreenPoint } from "../domain";
import { dayColor } from "./format";
import type { Spot } from "./map-drawing";
import type { ShownPhoto } from "./shown-photos";

/** A group as the screens give it to the map: what it draws, and the stops that are current with it. */
export type MapGroup = GroupMark<ShownPhoto & { logId: Log["id"]; contentHash: string }> & { logs: readonly Log[] };

/** The width of a group's marker, in pixels (app.css). */
export const MARKER_WIDTH = 44;
/** How far the outline runs outside its places: room for a pin and the current one's halo. */
const PADDING = 28;
/** How many sides each rounded corner of an outline is cut into, for a full circle. */
const CIRCLE_STEPS = 32;

export interface Outline {
  id: GroupId;
  name: string;
  color: string;
  /** Closed: the first point again at the end, as GeoJSON has it. */
  ring: Spot[];
  /** The middle of its top edge, where its name is written. */
  top: Spot;
}

export interface GroupLayout {
  /** The groups showing as one. */
  closed: GroupId[];
  outlines: Outline[];
}

/**
 * `opened` is the group opened from its marker, which shows its stops however close they are. While
 * a point is being picked every group does, so each of its places can be tapped.
 */
export function layoutGroups(map: MapLibre, groups: readonly MapGroup[], spots: ReadonlyMap<PlaceId, Spot>, { opened, picking }: { opened: GroupId | undefined; picking: boolean }): GroupLayout {
  const layout: GroupLayout = { closed: [], outlines: [] };
  for (const g of groups) {
    const places = g.stopPlaceIds.map((id) => spots.get(id)).filter((spot) => spot !== undefined);
    const [first] = places;
    if (!first) continue;
    // All shifted by the same turn, to where the map draws them, so a group across the date line
    // stays in one piece.
    const shift = 360 * Math.round((map.getCenter().lng - first[0]) / 360);
    const points = places.map(([lng, lat]) => map.project([lng + shift, lat]));
    if (!picking && g.group.id !== opened && showsAsOne(points, MARKER_WIDTH, map.getZoom())) {
      layout.closed.push(g.group.id);
      continue;
    }
    const around = padded(hull(points));
    const top = Math.min(...around.map((p) => p.y));
    const along = around.filter((p) => p.y - top < 0.5).map((p) => p.x);
    const spot = (p: ScreenPoint): Spot => {
      const at = map.unproject([p.x, p.y]);
      return [at.lng, at.lat];
    };
    const ring = [...around, ...around.slice(0, 1)].map(spot);
    layout.outlines.push({ id: g.group.id, name: g.group.name, color: dayColor(g.day), ring, top: spot({ x: (Math.min(...along) + Math.max(...along)) / 2, y: top }) });
  }
  return layout;
}

/** The shape with room around it: round at its corners, and a circle around a single point. */
function padded(corners: readonly ScreenPoint[]): ScreenPoint[] {
  return hull(corners.flatMap((c) => Array.from({ length: CIRCLE_STEPS }, (_, i) => {
    const angle = (2 * Math.PI * i) / CIRCLE_STEPS;
    return { x: c.x + PADDING * Math.cos(angle), y: c.y + PADDING * Math.sin(angle) };
  })));
}
