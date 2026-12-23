import type { LayerSpecification, Map as MapLibre, StyleSpecification } from "maplibre-gl";
import type { LogId, NameLanguage, PlaceId, RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { dayColor } from "./format";

/** Where a place is drawn: its longitude, unwrapped with the trip's others, and its latitude. */
export type Spot = [lng: number, lat: number];

/** The route as GeoJSON lines, the shape MapLibre's GeoJSON source takes. */
export interface RouteData {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { color: string; current: boolean }; geometry: { type: "LineString"; coordinates: Spot[] } }[];
}

/**
 * The lines between places (spec/features/map.md, "Lines between places"), each in the color of
 * the day it leads to, the one leading to the current log marked current.
 */
export function routeData(segments: readonly RouteSegment[], spots: ReadonlyMap<PlaceId, Spot>, currentLog: LogId | undefined): RouteData {
  return {
    type: "FeatureCollection",
    features: segments.flatMap((s) => {
      const [from, to] = [spots.get(s.from), spots.get(s.to)];
      if (!from || !to) return [];
      return [{ type: "Feature", properties: { color: dayColor(s.day), current: s.logId === currentLog }, geometry: { type: "LineString", coordinates: [from, to] } }];
    }),
  };
}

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
export async function loadBaseMap(map: BaseMapHost, { base, plain, names, isOnline, onError, route, arrow, onDrawn }: {
  base: BaseMap;
  plain: BaseMap;
  names: NameLanguage;
  isOnline: () => boolean;
  onError: (report: ErrorReport) => void;
  /** The route as it is now, read each time a style loads. */
  route: () => RouteData;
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
    map.addSource("route", { type: "geojson", data: route() });
    for (const layer of routeLayers) map.addLayer(layer);
    onDrawn?.(fellBack ? "plain" : "base");
  });
  map.on("error", (e) => {
    // Before the style has loaded, the style itself failed. After, it is the tile list, a tile or
    // a font, which leaves that part of the map plain.
    if (styleLoaded || fellBack) {
      report("Couldn't load the map's data", e.error);
      return;
    }
    fellBack = true;
    report("Couldn't load the map", e.error);
    void plain.style().then((style) => { map.setStyle(style, { diff: false }); });
  });
  const transformStyle = (_: StyleSpecification | undefined, next: StyleSpecification) => base.withLabels(next, names);
  map.setStyle(await base.style(), { transformStyle });
}
