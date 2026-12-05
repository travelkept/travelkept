import { AttributionControl, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { unwrapLongitudes, type Log, type PlaceId, type RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import type { ErrorReport } from "./ErrorNotice";
import { loadBaseMap, routeData, type Spot } from "./map-drawing";
import { PinButton, readInsets, type Insets, type MapPin } from "./map-parts";
import { PlainMap } from "./PlainMap";

// MapLibre looks for its worker beside its own module, where neither the development server nor
// the build puts it, so it is told the address the build gave the file.
setWorkerUrl(workerUrl);

/** What drawing the map needs; the composition root chooses it. */
export interface MapSetup {
  /** The streets and labels under the markers. */
  base: BaseMap;
  /** What the map falls back to when the base map cannot load. */
  plain: BaseMap;
  /** The name fields to label places with, the device's language first. */
  labels: readonly string[];
  /** Whether this browser can draw the map at all. */
  canDraw: boolean;
  isOnline: () => boolean;
}

/** The map's setup, and where a map that fails to load reports it. */
type MapEnv = MapSetup & { onError: (report: ErrorReport) => void };

export const MapContext = createContext<MapEnv | undefined>(undefined);

interface MapProps {
  pins: MapPin[];
  segments: RouteSegment[];
  /** The current log, whose place the map shows (spec/features/timeline.md, "Following the map"). */
  current: Log | undefined;
  /** The current log was made current from the timeline, so the map flies to it; from a pin, it stays. */
  follow: boolean;
  /** A log is open, so the map is smaller. */
  compact: boolean;
  onSelect: (id: PlaceId) => void;
}

/** The trip's map: drawn with MapLibre, or the plain drawing where the browser cannot. */
export function TripMap({ pins, segments, current, follow, compact, onSelect }: MapProps) {
  const setup = useContext(MapContext);
  if (!setup) throw new Error("TripMap is used outside a MapContext");
  // A log whose place is not among the pins, such as one pointing at a deleted place, has none.
  const currentPlace = pins.find((p) => p.place.id === current?.placeId)?.place.id;
  return setup.canDraw
    ? <LibreMap pins={pins} segments={segments} current={current} follow={follow} currentPlace={currentPlace} compact={compact} onSelect={onSelect} setup={setup} />
    : <PlainMap pins={pins} segments={segments} currentPlace={currentPlace} compact={compact} onSelect={onSelect} />;
}

/** Street level, where a place's surroundings can be read (spec/features/map.md, "Map and timeline together"). */
const STREET_ZOOM = 15;

/** The shift from the map's centre to the centre of the part clear of what overlaps it. */
const offsetFor = (i: Insets): [number, number] => [(i.left - i.right) / 2, (i.top - i.bottom) / 2];

/** Fits every place in view inside `padding`, at street level at most. */
function fitPlaces(map: MapLibre, spots: Iterable<Spot>, padding: Insets) {
  const all = [...spots];
  if (all.length === 0) return;
  const lngs = all.map(([lng]) => lng), lats = all.map(([, lat]) => lat);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding, maxZoom: STREET_ZOOM, animate: false });
}

/** A small chevron, pointing along the line, drawn here so the direction needs nothing fetched. */
function arrowImage(): ImageData | undefined {
  const size = 24;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return undefined;
  g.lineWidth = 4;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.moveTo(9, 6);
  g.lineTo(15, 12);
  g.lineTo(9, 18);
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

/**
 * The map drawn with MapLibre from the base map (spec/features/map.md). Pins are the same buttons
 * as the plain drawing, placed as MapLibre markers; the lines are a layer of the map's own.
 */
function LibreMap({ pins, segments, current, follow, currentPlace, compact, onSelect, setup }: MapProps & {
  currentPlace: PlaceId | undefined;
  setup: MapEnv;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();

  // Where each place is drawn, longitudes unwrapped so a trip across the date line is one piece
  // and its lines take the short way. Keyed on the places alone, so a cover loading later never
  // moves the map.
  const placesKey = pins.map((p) => `${p.place.id}@${String(p.place.lat)},${String(p.place.lng)}`).join("|");
  const spots = useMemo(() => {
    const lngs = unwrapLongitudes(pins.map((p) => p.place));
    return new Map(pins.map((p, i): [PlaceId, Spot] => [p.place.id, [lngs[i] ?? p.place.lng, p.place.lat]]));
  }, [placesKey]);
  const route = useMemo(() => routeData(segments, spots, current?.id), [segments, spots, current?.id]);

  // What the map's own event handlers read, kept current on every render.
  const latest = useRef({ spots, route, currentPlace });
  useLayoutEffect(() => { latest.current = { spots, route, currentPlace }; });
  // Whether the map still shows every place, as on opening, or has been flown to the current
  // place or moved by hand since.
  const framing = useRef<"all" | "moved">("all");

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const m = new MapLibre({
      container: el,
      attributionControl: false,
      // MapLibre names its canvas "Map", which would make two; the region around it is the map.
      locale: { "Map.Title": "Streets and places" },
    });
    // Credited as the base map's terms ask, readable at every size: MapLibre folds it behind a
    // button on a narrow map.
    m.addControl(new AttributionControl({ customAttribution: setup.base.attribution }));

    const insets = () => readInsets(el);
    // When the map's space changes (spec/features/map.md, "Map and timeline together"), a map
    // still showing every place is refitted. Otherwise it stays where it is, so the zoom and a pan
    // by hand are kept, and moves only to bring the current place back once it has left the view.
    const keepInView = () => {
      const { currentPlace: id, spots: all } = latest.current;
      const i = insets();
      if (framing.current === "all") {
        fitPlaces(m, all.values(), i);
        return;
      }
      const spot = id && all.get(id);
      if (!spot) return;
      // The copy of the place nearest the map's centre, the one its pin is drawn at.
      const lng = spot[0] + 360 * Math.round((m.getCenter().lng - spot[0]) / 360);
      const p = m.project([lng, spot[1]]);
      const inside = p.x >= i.left && p.x <= el.clientWidth - i.right && p.y >= i.top && p.y <= el.clientHeight - i.bottom;
      if (!inside) m.easeTo({ center: [lng, spot[1]], offset: offsetFor(i), duration: 0 });
    };
    m.on("movestart", (e) => { if (e.originalEvent) framing.current = "moved"; });
    // A flight under way ends on the current place anyway; whether it is still in view is checked
    // once it lands.
    let resizedInFlight = false;
    m.on("resize", () => {
      if (m.isMoving()) resizedInFlight = true;
      else keepInView();
    });
    m.on("moveend", () => {
      if (!resizedInFlight) return;
      resizedInFlight = false;
      keepInView();
    });

    void loadBaseMap(m, { ...setup, route: () => latest.current.route, arrow: arrowImage() });
    setMap(m);
    return () => { m.remove(); };
  }, [setup]);

  // Each place's pin, rendered by React into an element MapLibre moves with the map.
  const [anchors, setAnchors] = useState<[PlaceId, HTMLElement][]>([]);
  useEffect(() => {
    if (!map) return;
    const markers = [...spots].map(([id, spot]): [PlaceId, Marker] => {
      const el = document.createElement("div");
      el.className = "marker";
      return [id, new Marker({ element: el }).setLngLat(spot).addTo(map)];
    });
    setAnchors(markers.map(([id, marker]) => [id, marker.getElement()]));
    return () => { for (const [, marker] of markers) marker.remove(); };
  }, [map, spots]);
  // The current pin sits above the others.
  useEffect(() => {
    for (const [id, el] of anchors) el.classList.toggle("current", id === currentPlace);
  }, [anchors, currentPlace]);

  // Opening a trip fits every place in view, clear of what overlaps the map.
  useEffect(() => {
    if (!map || !area.current) return;
    fitPlaces(map, spots.values(), readInsets(area.current));
    framing.current = "all";
  }, [map, spots]);

  useEffect(() => {
    void map?.getSource<GeoJSONSource>("route")?.setData(route);
  }, [map, route]);

  // A log made current from the timeline flies the map to its place, at street level or the
  // user's closer zoom. One chosen from its pin leaves the map where it is: the pin was in view
  // where it was tapped. The log the trip opens on is not one either: opening shows every place.
  // Until the current log changes, the map stays wherever the user moved it, and a log without a
  // place leaves it there too.
  const shownLog = useRef(current?.id);
  useEffect(() => {
    if (!map || !area.current || current?.id === shownLog.current) return;
    shownLog.current = current?.id;
    const spot = currentPlace && spots.get(currentPlace);
    if (!spot || !follow) return;
    framing.current = "moved";
    map.flyTo({ center: spot, zoom: Math.max(map.getZoom(), STREET_ZOOM), offset: offsetFor(readInsets(area.current)), maxDuration: 2000 });
  }, [map, current?.id, currentPlace, spots, follow]);

  const pinById = new Map(pins.map((p) => [p.place.id, p]));
  return (
    <div className={compact ? "map compact" : "map"} aria-label="Map">
      <div ref={area} className="map-canvas" />
      {anchors.map(([id, el]) => {
        const pin = pinById.get(id);
        return pin && createPortal(
          <PinButton pin={pin} current={id === currentPlace} dim={currentPlace !== undefined && id !== currentPlace} onSelect={onSelect} />,
          el,
          id,
        );
      })}
    </div>
  );
}
