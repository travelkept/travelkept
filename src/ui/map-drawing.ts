import type { LayerSpecification, Map as MapLibre, StyleSpecification } from "maplibre-gl";
import { routeThroughGroups, type GroupId, type GroupRouteSegment, type LogId, type NameLanguage, type PlaceId, type RouteEnd, type RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { dayColor } from "./format";
import { currentWords } from "./current-words";

/** Where a place is drawn: its longitude, unwrapped with the trip's others, and its latitude. */
export type Spot = [lng: number, lat: number];

/** The route as GeoJSON lines, the shape MapLibre's GeoJSON source takes. */
export interface RouteData {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { color: string; current: boolean }; geometry: { type: "LineString"; coordinates: Spot[] } }[];
}

/** The groups showing as one marker, as the route is drawn through them. */
export interface ClosedGroups {
  /** The places hidden in a group's marker, to that group. */
  hidden: ReadonlyMap<PlaceId, GroupId>;
  /** Where each group's marker stands. */
  middles: ReadonlyMap<GroupId, Spot>;
  /** The group whose marker is current, whose line in is highlighted also for a stop without a place. */
  current: GroupId | undefined;
}

const NONE_CLOSED: ClosedGroups = { hidden: new Map(), middles: new Map(), current: undefined };

/**
 * The lines between places (spec/features/map.md, "Lines between places"), each in the color of
 * the day it leads to, the one leading to the current log marked current.
 */
export function routeData(segments: readonly RouteSegment[], spots: ReadonlyMap<PlaceId, Spot>, currentLog: LogId | undefined, closed: ClosedGroups = NONE_CLOSED): RouteData {
  const at = (end: RouteEnd) => (end.kind === "place" ? spots.get(end.id) : closed.middles.get(end.id));
  const lines: readonly GroupRouteSegment[] = routeThroughGroups(segments, closed.hidden);
  // A current log without a place is led to by no line, so the line into its group stands for it.
  const led = currentLog !== undefined && lines.some((l) => l.logIds.includes(currentLog));
  return {
    type: "FeatureCollection",
    features: lines.flatMap((s) => {
      const [from, to] = [at(s.from), at(s.to)];
      if (!from || !to) return [];
      const current = (currentLog !== undefined && s.logIds.includes(currentLog)) || (!led && s.to.kind === "group" && s.to.id === closed.current);
      return [{ type: "Feature", properties: { color: dayColor(s.day), current }, geometry: { type: "LineString", coordinates: [from, to] } }];
    }),
  };
}

/** The groups' shaded outlines as GeoJSON, the shape MapLibre's GeoJSON source takes. */
export interface OutlineData {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { color: string }; geometry: { type: "Polygon"; coordinates: Spot[][] } }[];
}

export function outlineData(outlines: readonly { color: string; ring: Spot[] }[]): OutlineData {
  return {
    type: "FeatureCollection",
    features: outlines.map((o) => ({ type: "Feature", properties: { color: o.color }, geometry: { type: "Polygon", coordinates: [o.ring] } })),
  };
}

const outlineLayers: LayerSpecification[] = [
  { id: "groups", type: "fill", source: "groups", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.2 } },
  { id: "groups-edge", type: "line", source: "groups", paint: { "line-color": ["get", "color"], "line-opacity": 0.45, "line-width": 1.5 } },
];

/** The image the direction arrows are drawn with. */
export const ROUTE_ARROW = "route-arrow";

/** How the route is drawn: a dotted line, wider toward the current log, with arrows along it. */
export const routeLayers: LayerSpecification[] = [
  {
    id: "route",
    type: "line",
    source: "route",
    layout: { "line-cap": "round" },
    paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "current"], 5, 3], "line-dasharray": [0.1, 2] },
  },
  {
    id: "route-direction",
    type: "symbol",
    source: "route",
    layout: { "symbol-placement": "line", "symbol-spacing": 90, "icon-image": ROUTE_ARROW, "icon-size": 0.7, "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true },
    paint: { "icon-color": ["get", "color"] },
  },
];

/** The parts of a MapLibre map that loading the base map and drawing the route use. */
export type BaseMapHost = Pick<MapLibre, "on" | "setStyle" | "addSource" | "addLayer" | "addImage" | "hasImage">;

/**
 * Draws `base` on the map, with the route on top of it (spec/features/map.md, "Map provider").
 * Markers and lines come from the trip, so whatever happens to the base map they stay: a style
 * that cannot load falls back to `plain`, and the route is drawn again on whichever style loads.
 * Offline a failure is expected and said nowhere; online, a failure of the style or of the map's
 * data is shown as an error, once.
 */
export async function loadBaseMap(map: BaseMapHost, { base, plain, names, isOnline, onError, route, arrow, onDrawn, outlines }: {
  base: BaseMap;
  plain: BaseMap;
  names: NameLanguage;
  isOnline: () => boolean;
  onError: (report: ErrorReport) => void;
  /** The route as it is now, read each time a style loads. */
  route: () => RouteData;
  /** The groups' outlines as they are now, drawn under the route; a map without groups has none. */
  outlines?: () => OutlineData;
  /** The arrow image; drawn by the caller, which has a canvas. */
  arrow: ImageData | undefined;
  /**
   * Called each time a style has loaded: "base" for the base map, "plain" for the fallback, on
   * which a point cannot be picked (spec/features/map.md, "Adding a place on the map").
   */
  onDrawn?: (style: "base" | "plain") => void;
}): Promise<void> {
  let styleLoaded = false, fellBack = false, reported = false;
  const report = (what: string, error: unknown) => {
    if (reported || !isOnline()) return;
    reported = true;
    onError(errorReport(what, error));
  };
  map.on("style.load", () => {
    styleLoaded = true;
    // A signed-distance image, so each day's arrows take that day's color.
    if (arrow && !map.hasImage(ROUTE_ARROW)) map.addImage(ROUTE_ARROW, arrow, { sdf: true });
    // Added first, so they lie under the route.
    if (outlines) {
      map.addSource("groups", { type: "geojson", data: outlines() });
      for (const layer of outlineLayers) map.addLayer(layer);
    }
    map.addSource("route", { type: "geojson", data: route() });
    for (const layer of routeLayers) map.addLayer(layer);
    onDrawn?.(fellBack ? "plain" : "base");
  });
  map.on("error", (e) => {
    // Before the style has loaded, the style itself failed. After, it is the tile list, a tile or
    // a font, which leaves that part of the map plain.
    if (styleLoaded || fellBack) {
      report(currentWords().errors.loadMapData, e.error);
      return;
    }
    fellBack = true;
    report(currentWords().errors.loadMap, e.error);
    void plain.style().then((style) => { map.setStyle(style, { diff: false }); });
  });
  const transformStyle = (_: StyleSpecification | undefined, next: StyleSpecification) => base.withLabels(next, names);
  map.setStyle(await base.style(), { transformStyle });
}
