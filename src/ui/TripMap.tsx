import { AttributionControl, LngLat, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { awaitsName, unwrapLongitudes, type Log, type LogId, type MapView, type PlaceId, type RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import type { ErrorReport } from "./ErrorNotice";
import { loadBaseMap, routeData, type Spot } from "./map-drawing";
import { moveDuration } from "./map-motion";
import { insetsClearOf, PinButton, PreviewMark, readInsets, visitText, type Insets, type LatLng, type MapPin, type Picked, type Preview } from "./map-parts";
import { MapMenu } from "./MapMenu";
import { OpenInMaps } from "./OpenInMaps";
import { PlainMap } from "./PlainMap";
import { MapEmpty } from "./MapEmpty";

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
  /** A visit was chosen from a pin's card, which only the drawn map shows. */
  onChooseVisit: (id: LogId) => void;
  /** A place being added, shown until its confirm step closes. */
  preview?: Preview | undefined;
  /** Told where the map is each time it stops moving; the plain drawing has no view to tell. */
  onView?: ((view: MapView) => void) | undefined;
  /**
   * Offers the map's menu, "Add a place here", which tells it the point (spec/features/map.md,
   * "Adding a place on the map"). Only on the drawn base map, once it has loaded.
   */
  onAddHere?: ((at: LatLng) => void) | undefined;
  /** While set, the next tap on the map or a marker picks that point or place instead of anything else. */
  picking?: ((picked: Picked) => void) | undefined;
  /** The trip has no logs, so the map says where its places will appear. */
  empty?: boolean | undefined;
  /** Told each time a style has loaded: the base map, on which a point can be picked, or the plain background standing in for it. */
  onDrawn?: ((style: "base" | "plain") => void) | undefined;
  /**
   * The places an import has just left, to fit in view; one array per import, which the map
   * applies once (spec/features/photo-import.md, "After import"). The plain drawing shows every
   * place already.
   */
  frame?: readonly PlaceId[] | undefined;
  /** Told when a finger or the mouse starts moving the map (true) and when that move ends (false). */
  onHandMove?: ((moving: boolean) => void) | undefined;
  /** Offers "Rename" on a pin's card (spec/features/map.md, "Editing a place"); `waiting` while work runs on the trip. */
  rename?: { onRename: (id: PlaceId) => void; waiting: boolean } | undefined;
}

/** The trip's map: drawn with MapLibre, or the plain drawing where the browser cannot. */
export function TripMap({ pins, segments, current, follow, compact, onSelect, onChooseVisit, preview, onView, onAddHere, picking, onDrawn, empty, onHandMove, rename, frame }: MapProps) {
  const setup = useContext(MapContext);
  if (!setup) throw new Error("TripMap is used outside a MapContext");
  // A log whose place is not among the pins, such as one pointing at a deleted place, has none.
  const currentPlace = pins.find((p) => p.place.id === current?.placeId)?.place.id;
  return setup.canDraw
    ? (
      <LibreMap
        pins={pins}
        segments={segments}
        current={current}
        follow={follow}
        currentPlace={currentPlace}
        compact={compact}
        onSelect={onSelect}
        onChooseVisit={onChooseVisit}
        preview={preview}
        onView={onView}
        onAddHere={onAddHere}
        picking={picking}
        onDrawn={onDrawn}
        empty={empty}
        onHandMove={onHandMove}
        rename={rename}
        frame={frame}
        setup={setup}
      />
    )
    : <PlainMap pins={pins} segments={segments} currentPlace={currentPlace} compact={compact} onSelect={onSelect} preview={preview} empty={empty} />;
}

/** The closest the map fits places on opening, a few streets around a place. */
const FIT_MAX_ZOOM = 15;

/** The shift from the map's centre to the centre of the part clear of what overlaps it. */
const offsetFor = (i: Insets): [number, number] => [(i.left - i.right) / 2, (i.top - i.bottom) / 2];

/** The copy of a longitude nearest the map's centre, the one a pin is drawn at. */
const nearCentre = (map: MapLibre, lng: number) => lng + 360 * Math.round((map.getCenter().lng - lng) / 360);

/**
 * Whether `spot` is on screen, clear of the insets, which already leave room for its pin. A pixel
 * of slack, since fitting places puts the outermost right on the insets' edge.
 */
function inView(map: MapLibre, el: HTMLElement, spot: Spot, i: Insets): boolean {
  const p = map.project([nearCentre(map, spot[0]), spot[1]]);
  return p.x >= i.left - 1 && p.x <= el.clientWidth - i.right + 1 && p.y >= i.top - 1 && p.y <= el.clientHeight - i.bottom + 1;
}

/** Fits every place in view inside `padding`, a few streets around at the closest. */
function fitPlaces(map: MapLibre, spots: Iterable<Spot>, padding: Insets) {
  const all = [...spots];
  if (all.length === 0) return;
  const lngs = all.map(([lng]) => lng), lats = all.map(([, lat]) => lat);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding, maxZoom: FIT_MAX_ZOOM, animate: false });
}

/** The space between a pin's centre and the bottom of its card, in pixels: half the pin, and the gap (app.css). */
const CARD_OFFSET = 18 + 12;
/** The least height a card's list of visits is given, even with a pin near the top of the map. */
const MIN_CARD_HEIGHT = 96;

/**
 * How tall the card above the pin at `spot` may grow so its top stays on the map, clear of what
 * covers the map's top.
 */
function cardRoom(map: MapLibre, el: HTMLElement, spot: Spot): { room: number; below: boolean } {
  const at = map.project([nearCentre(map, spot[0]), spot[1]]);
  const above = at.y - CARD_OFFSET - readInsets(el).top;
  // With too little room above the pin, such as a pin under the floating title, the card opens
  // below it when there is more room there.
  const under = el.clientHeight - at.y - CARD_OFFSET - readInsets(el).bottom;
  const below = above < MIN_CARD_HEIGHT && under > above;
  // NOTE: with less room than MIN_CARD_HEIGHT on either side, the card is given that height anyway
  // and reaches under what covers the map, so a list of visits stays usable at all.
  return { room: Math.max(MIN_CARD_HEIGHT, below ? under : above), below };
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
function LibreMap({ pins, segments, current, follow, currentPlace, compact, onSelect, onChooseVisit, preview, onView, onAddHere, picking, onDrawn, empty, onHandMove, rename, frame, setup }: MapProps & {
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
  const latest = useRef({ spots, route, currentPlace, onView, picking, onDrawn, preview, onHandMove });
  useLayoutEffect(() => { latest.current = { spots, route, currentPlace, onView, picking, onDrawn, preview, onHandMove }; });
  // Which style is drawn: a point is picked only on the base map, never on the plain background
  // that stands in for it (spec/features/map.md, "Adding a place on the map").
  const [drawn, setDrawn] = useState<"base" | "plain">();
  // Whether the map still shows every place, as on opening, or has been flown to the current
  // place or moved by hand since.
  const framing = useRef<"all" | "moved">("all");
  const measuring = useRef(false);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const m = new MapLibre({
      container: el,
      attributionControl: false,
      // MapLibre names its canvas "Map", which would make two; the region around it is the map.
      locale: { "Map.Title": "Streets and places" },
    });
    // The map never turns: a right-drag would otherwise rotate it and could be taken for the
    // right-click that opens the map's menu, and a north-up map is all a trip needs.
    m.dragRotate.disable();
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();
    // Credited as the base map's terms ask, readable at every size: MapLibre folds it behind a
    // button on a narrow map.
    m.addControl(new AttributionControl({ customAttribution: setup.base.attribution }));
    // MapLibre opens the folded attribution at first; on a phone it starts folded instead, a faint
    // button one tap away, so it covers as little of the map as it can (spec/features/timeline.md, "Layout").
    const foldAttribution = () => {
      const attribution = el.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      attribution?.classList.remove("maplibregl-compact-show");
      attribution?.removeAttribute("open");
    };
    m.once("idle", foldAttribution);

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
      if (!spot || inView(m, el, spot, i)) return;
      m.easeTo({ center: [nearCentre(m, spot[0]), spot[1]], offset: offsetFor(i), duration: 0 });
    };
    // Moved by hand: a drag or a pinch starts its move with the input event; a wheel zoom starts
    // without one, so its own event says so.
    let handMoving = false;
    m.on("movestart", (e) => {
      if (!e.originalEvent) return;
      framing.current = "moved";
      handMoving = true;
      latest.current.onHandMove?.(true);
    });
    m.on("wheel", () => { framing.current = "moved"; });
    // Tapping the map closes a pin's card, or while picking picks the point. A tap on a pin is the
    // pin's, not the map's.
    m.on("click", (e) => {
      const target = e.originalEvent.target;
      if (target instanceof Element && target.closest(".marker")) return;
      const pick = latest.current.picking;
      if (pick) {
        const at = e.lngLat.wrap();
        pick({ kind: "point", lat: at.lat, lng: at.lng });
      } else setCard(undefined);
    });
    // A flight under way ends on the current place anyway; whether it is still in view is checked
    // once it lands.
    let resizedInFlight = false;
    m.on("resize", () => {
      // A move about to start measures the map itself first; it takes care of what is in view.
      if (measuring.current) return;
      if (m.isMoving()) resizedInFlight = true;
      else keepInView();
    });
    // Where the map is, for a search's bias: once loaded, so a trip with no places has a view from
    // the start, and each time it stops moving.
    const tellView = () => {
      const b = m.getBounds();
      latest.current.onView?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    m.once("load", tellView);
    m.on("moveend", () => {
      tellView();
      if (handMoving) {
        handMoving = false;
        latest.current.onHandMove?.(false);
      }
      if (!resizedInFlight) return;
      resizedInFlight = false;
      keepInView();
    });
    // An open card's room depends on where its pin is on the map and how big the map is, so it is
    // measured again whenever either changes, such as the phone sheet shrinking the map to a strip.
    const remeasureCard = () => {
      setCard((c) => {
        const spot = c && latest.current.spots.get(c.id);
        if (!c || !spot) return c;
        const { room, below } = cardRoom(m, el, spot);
        return room === c.room && below === c.below ? c : { ...c, room, below };
      });
    };
    m.on("resize", remeasureCard);
    m.on("move", remeasureCard);

    void loadBaseMap(m, {
      ...setup,
      route: () => latest.current.route,
      arrow: arrowImage(),
      onDrawn: (style) => {
        setDrawn(style);
        latest.current.onDrawn?.(style);
      },
    });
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

  // Opening a trip fits every place in view, clear of what overlaps the map. Places added later
  // refit it only while it still shows every place: a map moved since, by hand or to a preview,
  // stays where it is (spec/features/map.md, "Map and timeline together").
  useEffect(() => {
    if (!map || !area.current || framing.current !== "all") return;
    fitPlaces(map, spots.values(), readInsets(area.current));
  }, [map, spots]);

  // An import's frame: fitted after the refit above, which an import's new places also trigger, so
  // the frame is what stays. The map then counts as moved, and the pan to the current log, the
  // frame's first, finds it in view (spec/features/photo-import.md, "After import"). It reads the
  // places as last rendered, and runs only for a new frame, not when places change later.
  useEffect(() => {
    const el = area.current;
    if (!map || !el || !frame) return;
    const inFrame = frame.map((id) => latest.current.spots.get(id)).filter((spot) => spot !== undefined);
    if (inFrame.length === 0) return;
    // A flight still under way, as to a card the row passed while the import added its cards,
    // would otherwise carry on past the frame and end where it was going.
    map.stop();
    // The summary opening can have just resized the map, before MapLibre noticed.
    measuring.current = true;
    map.resize();
    measuring.current = false;
    fitPlaces(map, inFrame, readInsets(el));
    framing.current = "moved";
  }, [map, frame]);

  // A place being added: a marker at its point, which the map pans to, clear of the panel, unless
  // it is already in view. The map stays where the preview left it once it goes. The marker lives
  // as long as there is a preview, and is moved rather than made again, so a drag of it ends where
  // it was dropped (spec/features/map.md, "Moving the preview").
  const [previewMarker, setPreviewMarker] = useState<Marker>();
  // Where the preview was last dropped, so the point it reports coming back is not flown to.
  const dropped = useRef<LatLng>(undefined);
  const hasPreview = preview !== undefined;
  useEffect(() => {
    const start = latest.current.preview;
    if (!map || !start) return;
    const anchor = document.createElement("div");
    anchor.className = "marker preview";
    // A dropped pin's tip is on the point.
    const marker = new Marker({ element: anchor, anchor: "bottom" }).setLngLat([nearCentre(map, start.lng), start.lat]).addTo(map);
    marker.on("dragend", () => {
      const to = marker.getLngLat().wrap();
      dropped.current = { lat: to.lat, lng: to.lng };
      latest.current.preview?.onMove?.(dropped.current);
    });
    setPreviewMarker(marker);
    return () => {
      marker.remove();
      setPreviewMarker(undefined);
    };
  }, [map, hasPreview]);
  const draggable = preview?.onMove !== undefined;
  // Before the browser paints, so the marker is never draggable a moment longer than the preview says.
  useLayoutEffect(() => {
    if (!previewMarker) return;
    previewMarker.setDraggable(draggable);
    if (draggable) return;
    // Held still, as while the place is being saved: a press on it is not a pan of the map under it
    // either, so the pin stays where it is on screen too.
    const el = previewMarker.getElement();
    const hold = (e: Event) => { e.stopPropagation(); };
    for (const type of MAP_GESTURES) el.addEventListener(type, hold);
    return () => { for (const type of MAP_GESTURES) el.removeEventListener(type, hold); };
  }, [previewMarker, draggable]);
  useEffect(() => {
    const el = area.current;
    if (!map || !el || !previewMarker || !preview) return;
    const centre = new LngLat(nearCentre(map, preview.lng), preview.lat);
    previewMarker.setLngLat(centre);
    // The map does not move for a drag: the point is where the user put it, in view.
    const wasDropped = dropped.current?.lat === preview.lat && dropped.current.lng === preview.lng;
    dropped.current = undefined;
    if (wasDropped) return;
    const padding = insetsClearOf(el, readInsets(el), preview.clearOf);
    if (!inView(map, el, [preview.lng, preview.lat], padding)) {
      framing.current = "moved";
      const screens = map.project(centre).dist(map.project(map.getCenter())) / el.clientWidth;
      map.flyTo({ center: centre, zoom: map.getZoom(), offset: offsetFor(padding), duration: preview.instant ? 0 : moveDuration(screens), essential: true });
    }
  }, [map, previewMarker, preview?.lat, preview?.lng]);

  useEffect(() => {
    void map?.getSource<GeoJSONSource>("route")?.setData(route);
  }, [map, route]);

  // The place whose card shows above its pin, after it was selected on the map; which way the
  // card leans so a pin near a side of the map keeps its card inside it, set when it opens; and
  // how tall it may grow (cardRoom), measured when it opens and again whenever the map resizes or
  // moves. A long list of visits scrolls inside that height.
  const [card, setCard] = useState<{ id: PlaceId; lean: "start" | "middle" | "end"; room: number; below: boolean }>();
  // Selecting a pin shows its card, and selecting it again closes it.
  const select = (id: PlaceId) => {
    // While picking, a marker picks its place (spec/features/map.md, "Adding a place on the map", "From the panel").
    if (picking) {
      picking({ kind: "place", id });
      return;
    }
    const spot = spots.get(id), el = area.current;
    if (card?.id === id || !map || !spot || !el) setCard(undefined);
    else {
      const x = map.project([nearCentre(map, spot[0]), spot[1]]).x / el.clientWidth;
      setCard({ id, lean: x < 1 / 3 ? "start" : x > 2 / 3 ? "end" : "middle", ...cardRoom(map, el, spot) });
    }
    onSelect(id);
  };
  // The place the map last arrived at, whose pin pulses once.
  const [arrived, setArrived] = useState<PlaceId>();
  const moves = useRef(0);
  // A flight to a log's place is under way.
  const flying = useRef(false);

  // A log made current from the timeline pans the map to its place at the zoom it has, as a travel
  // app's map does (spec/features/map.md, "Map and timeline together"): a place well in view is left
  // where it is, one far off is reached with a flight that eases out and back to the same zoom, at a
  // pace the eye can follow. Its pin pulses on arrival. The pan stays when the device asks to
  // reduce motion, since it only pans. One chosen from its pin leaves the map where it is: the pin
  // was in view where it was tapped. The log the trip opens on is not one either: opening shows
  // every place. A log without a place leaves the map where it is.
  const shownLog = useRef(current?.id);
  useEffect(() => {
    const el = area.current;
    if (!map || !el || current?.id === shownLog.current) return;
    shownLog.current = current?.id;
    setArrived(undefined);
    const spot = follow && currentPlace ? spots.get(currentPlace) : undefined;
    if (!spot) return;
    const move = ++moves.current;
    const arrive = () => { if (move === moves.current) setArrived(currentPlace); };
    // Opening a log can have just resized the map, before MapLibre noticed. A map still showing
    // every place is refitted to its new size first, as any resize would; one moved since stays
    // put, so a far place is reached by the pan below rather than a jump.
    measuring.current = true;
    map.resize();
    measuring.current = false;
    const padding = readInsets(el);
    if (framing.current === "all") fitPlaces(map, spots.values(), padding);
    if (inView(map, el, spot, padding)) {
      // A flight to the log current before, already left, would carry the place out of view.
      if (flying.current) map.stop();
      arrive();
      return;
    }
    framing.current = "moved";
    const centre = new LngLat(nearCentre(map, spot[0]), spot[1]);
    const screens = map.project(centre).dist(map.project(map.getCenter())) / el.clientWidth;
    map.flyTo({ center: centre, zoom: map.getZoom(), offset: offsetFor(padding), duration: moveDuration(screens), essential: true });
    if (!map.isMoving()) {
      arrive();
      return;
    }
    flying.current = true;
    map.once("moveend", () => {
      flying.current = false;
      arrive();
    });
  }, [map, current, currentPlace, spots, follow]);

  const pinById = new Map(pins.map((p) => [p.place.id, p]));
  return (
    <div className={`map${compact ? " compact" : ""}${picking ? " picking" : ""}`} aria-label="Map">
      <div ref={area} className="map-canvas" />
      {anchors.map(([id, el]) => {
        const pin = pinById.get(id);
        return pin && createPortal(
          <>
            <PinButton pin={pin} current={id === currentPlace} pulse={id === arrived} onSelect={select} />
            {id === card?.id && <PinCard pin={pin} lean={card.lean} room={card.room} below={card.below} current={current?.id} onChoose={onChooseVisit} rename={rename} />}
          </>,
          el,
          id,
        );
      })}
      {previewMarker && createPortal(<PreviewMark />, previewMarker.getElement())}
      <MapMenu map={map} onAddHere={drawn === "base" ? onAddHere : undefined} />
      {empty && <MapEmpty />}
    </div>
  );
}

/**
 * Pointer and wheel input the map would take as a pan or zoom.
 *
 * NOTE: keys are not stopped, so arrow keys pressed in a card's list of visits still reach
 * MapLibre's keyboard pan. spec/features/map.md allows that: it is panning by hand, kept until the
 * current log changes.
 */
const MAP_GESTURES = ["pointerdown", "mousedown", "touchstart", "touchmove", "wheel", "dblclick"] as const;

/**
 * The card a pin shows above it (spec/features/map.md, "Map and timeline together"): a place
 * visited once shows its first day and its name; one visited more than once lists every visit, the
 * current one marked, and choosing one leaves the card open so the user can move between visits; a
 * long list scrolls inside it. Either has "Rename" where renaming is offered.
 */
function PinCard({ pin, lean, room, below, current, onChoose, rename }: {
  pin: MapPin;
  lean: "start" | "middle" | "end";
  /** The card opens under its pin, where there is no room above. */
  below: boolean;
  /** The most height the card may take, in pixels. */
  room: number;
  current: LogId | undefined;
  onChoose: (id: LogId) => void;
  rename: { onRename: (id: PlaceId) => void; waiting: boolean } | undefined;
}) {
  const el = useRef<HTMLDivElement>(null);
  // MapLibre listens on the map's own element, which the native event reaches before React's root
  // does, so a drag or wheel meant for the card is stopped here, natively, or it would pan or zoom
  // the map. A click is left to bubble: React handles it at the root and the map's click handler
  // already ignores one on a marker.
  useEffect(() => {
    const card = el.current;
    if (!card) return;
    const stop = (e: Event) => { e.stopPropagation(); };
    for (const type of MAP_GESTURES) card.addEventListener(type, stop);
    return () => { for (const type of MAP_GESTURES) card.removeEventListener(type, stop); };
  }, []);
  // Beside "Rename" on a place with no name, to read where it is in a map app; a link, so never disabled.
  const renameButton = rename && (
    <span className="pin-actions">
      <button type="button" className="pin-rename" disabled={rename.waiting} onClick={() => { rename.onRename(pin.place.id); }}>Rename</button>
      {awaitsName(pin.place) && <OpenInMaps point={pin.place} className="pin-rename" />}
    </span>
  );
  if (pin.visits.length === 1) {
    return (
      <div ref={el} className={`pin-card ${lean}${below ? " below" : ""}${rename ? " acts" : ""}`}>
        <span>{`Day ${String(pin.day)} · ${pin.date}`}</span>
        <strong>{pin.name}</strong>
        {renameButton}
      </div>
    );
  }
  return (
    <div ref={el} className={`pin-card visits ${lean}${below ? " below" : ""}`} style={{ maxHeight: `${String(room)}px` }}>
      <strong>{pin.name}</strong>
      <ul aria-label={pin.name}>
        {pin.visits.map((v) => (
          <li key={v.logId}>
            <button type="button" aria-current={v.logId === current ? "true" : undefined} onClick={() => { onChoose(v.logId); }}>
              {visitText(v)}
            </button>
          </li>
        ))}
      </ul>
      {renameButton}
    </div>
  );
}
