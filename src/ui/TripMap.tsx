import { AttributionControl, LngLat, Map as MapLibre, Marker, MercatorCoordinate, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { awaitsName, STREET_ZOOM, unwrapLongitudes, type GroupId, type Log, type LogId, type MapView, type NameLanguage, type PlaceId, type RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import type { CardSize } from "../storage";
import type { ErrorReport } from "./ErrorNotice";
import { layoutGroups, MARKER_WIDTH, type GroupLayout, type MapGroup } from "./group-layer";
import { useLanguage, useWords } from "./language-context";
import { LassoLayer, type LassoOnMap } from "./LassoLayer";
import { loadBaseMap, outlineData, routeData, type Spot } from "./map-drawing";
import { clearOfCorners, hasRoom, type Rect } from "./map-fit";
import { moveDuration } from "./map-motion";
import { cornersOf, coversOf, GroupPin, GroupTag, insetsClearOf, PinButton, PreviewMark, readFloatInsets, readInsets, visitText, type Insets, type LatLng, type MapPin, type Picked, type Preview } from "./map-parts";
import { MapMenu } from "./MapMenu";
import { OpenInMaps } from "./OpenInMaps";
import { PlainMap } from "./PlainMap";
import { MapEmpty } from "./MapEmpty";

// MapLibre looks for its worker beside its own module, where neither the development server nor
// the build puts it, so it is told the address the build gave the file.
setWorkerUrl(workerUrl);

/**
 * How far the map goes after a new current log: `centre` puts its place at the centre, for a log the
 * user made current from the timeline or the to-do list; `keep` only brings it into view, for one
 * the app made current; `none` leaves the map, for one chosen on it.
 */
export type MapFollow = "centre" | "keep" | "none";

/** What drawing the map needs; the composition root chooses it. */
export interface MapSetup {
  /** The streets and labels under the markers. */
  base: BaseMap;
  /** What the map falls back to when the base map cannot load. */
  plain: BaseMap;
  /** Which names the base map's labels are in. */
  names: NameLanguage;
  /** Whether this browser can draw the map at all. */
  canDraw: boolean;
  isOnline: () => boolean;
}

/** The map's setup, and where a map that fails to load reports it. */
type MapEnv = MapSetup & { onError: (report: ErrorReport) => void };

export const MapContext = createContext<MapEnv | undefined>(undefined);

/** Places to fit in view, once for each new frame. */
export interface MapFrame {
  places: readonly PlaceId[];
  /** Fitted again as the map changes size, until it is moved or shows a log outside the frame. */
  held?: boolean;
  /** A group's frame: it may go as close as street level, and leaves room for the outline's name. */
  group?: boolean;
  /** The group whose marker asked for this frame: it shows its stops while it is open. */
  opens?: GroupId;
}

interface MapProps {
  pins: MapPin[];
  segments: RouteSegment[];
  /** The trip's groups with a place, which only the drawn map shows. */
  groups: MapGroup[];
  /** A group's marker was selected. */
  onOpenGroup: (id: GroupId) => void;
  /** The current log, whose place the map shows (spec/features/timeline.md, "Following the map"). */
  current: Log | undefined;
  /** The current log was made current from the timeline, so the map flies to it; from a pin, it stays. */
  follow: MapFollow;
  /** The phone's row is still scrolling: the map follows once it stops. Pins mark the current log meanwhile. */
  wait: boolean;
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
  /** The phone's card size, on which the space the cards leave the map depends (`--fit-bottom`, app.css). */
  cardSize: CardSize;
  /** What the map keeps clear at the top and bottom, as measured (`--fit-top`, `--fit-bottom`, app.css); a change fits
   * the places again. */
  space: string;
  /** Told each time a style has loaded: the base map, on which a point can be picked, or the plain background standing in for it. */
  onDrawn?: ((style: "base" | "plain") => void) | undefined;
  /**
   * The places an import has just left, to fit in view; one array per import, which the map
   * applies once (spec/features/photo-import.md, "After import"). The plain drawing shows every
   * place already.
   */
  frame?: MapFrame | undefined;
  /** Told when a finger or the mouse starts moving the map (true) and when that move ends (false). */
  onHandMove?: ((moving: boolean) => void) | undefined;
  /** Offers "Rename" on a pin's card (spec/features/map.md, "Editing a place"); `waiting` while work runs on the trip. */
  rename?: { onRename: (id: PlaceId) => void; waiting: boolean } | undefined;
  /**
   * The place whose card shows above its pin. The trip screen holds it, since the card is a layer
   * for the back button (spec/features/map.md, "Map and timeline together").
   */
  card?: PlaceId | undefined;
  /** Told when the map opens a card (a place) or closes it (undefined). */
  onCard?: ((id: PlaceId | undefined) => void) | undefined;
  /** Drawing around places, while logs are chosen; the plain drawing does not offer it. */
  lasso?: LassoOnMap | undefined;
}

/** The trip's map: drawn with MapLibre, or the plain drawing where the browser cannot. */
export function TripMap({ pins, cardSize, space, segments, groups, onOpenGroup, current, follow, wait, compact, onSelect, onChooseVisit, preview, onView, onAddHere, picking, onDrawn, empty, onHandMove, rename, frame, card, onCard, lasso }: MapProps) {
  const setup = useContext(MapContext);
  if (!setup) throw new Error("TripMap is used outside a MapContext");
  const language = useLanguage();
  // A log whose place is not among the pins, such as one pointing at a deleted place, has none.
  const currentPlace = pins.find((p) => p.place.id === current?.placeId)?.place.id;
  return setup.canDraw
    ? (
      <LibreMap
        // MapLibre takes its controls' names only as it is made, so a new language makes it again.
        key={language}
        pins={pins}
        cardSize={cardSize}
        space={space}
        segments={segments}
        groups={groups}
        onOpenGroup={onOpenGroup}
        current={current}
        follow={follow}
        wait={wait}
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
        card={card}
        onCard={onCard}
        lasso={lasso}
        setup={setup}
      />
    )
    : <PlainMap pins={pins} space={space} cardSize={cardSize} segments={segments} currentPlace={currentPlace} compact={compact} onSelect={onSelect} preview={preview} empty={empty} />;
}

/** The closest the map fits places on opening, a few streets around a place. */
const FIT_MAX_ZOOM = 15;

/** How near the centre of the visible area a place counts as being at it, in pixels. */
const CENTRED_PX = 1.5;

/** The shift from the map's centre to the centre of the part clear of what overlaps it. */
const offsetFor = (i: Insets): [number, number] => [(i.left - i.right) / 2, (i.top - i.bottom) / 2];

/** The copy of a longitude nearest the map's centre, the one a pin is drawn at. */
const nearCentre = (map: MapLibre, lng: number) => lng + 360 * Math.round((map.getCenter().lng - lng) / 360);

/**
 * Whether `spot` is on screen, clear of the insets, which already leave room for its pin. A pixel
 * of slack, since fitting places puts the outermost right on the insets' edge.
 */
/** Whether the map's area has a size other than the one the map last drew at. */
function sizeChanged(map: MapLibre, el: HTMLElement): boolean {
  const canvas = map.getCanvas();
  return canvas.clientWidth !== el.clientWidth || canvas.clientHeight !== el.clientHeight;
}

function inView(map: MapLibre, el: HTMLElement, spot: Spot, i: Insets): boolean {
  const p = map.project([nearCentre(map, spot[0]), spot[1]]);
  return p.x >= i.left - 1 && p.x <= el.clientWidth - i.right + 1 && p.y >= i.top - 1 && p.y <= el.clientHeight - i.bottom + 1;
}

/** How far `pin` must move down to be clear of `cover` (and a small gap), or 0 when it is clear. */
function coveredBy(pin: Element, cover: Element | null): number {
  if (!cover) return 0;
  const p = pin.getBoundingClientRect(), c = cover.getBoundingClientRect();
  const overlaps = p.left < c.right && c.left < p.right && p.top < c.bottom && c.top < p.bottom;
  return overlaps ? c.bottom - p.top + 8 : 0;
}

/**
 * How much further down than other frames a group's starts, so its outline's name clears what
 * floats over the map's top.
 *
 * NOTE: given only where more than three markers' height is left to fit the stops in, since a
 * phone's map above the open group's sheet is short and with less they would still show as one.
 */
const NAME_ROOM = 20;

/** Fits a frame's places, those the map has. */
function fitFrame(map: MapLibre, spots: ReadonlyMap<PlaceId, Spot>, frame: MapFrame, insets: Insets) {
  const inFrame = frame.places.map((id) => spots.get(id)).filter((spot) => spot !== undefined);
  if (!frame.group) {
    fitPlaces(map, inFrame, insets);
    return;
  }
  const spare = map.getContainer().clientHeight - insets.top - insets.bottom - NAME_ROOM > 3 * MARKER_WIDTH;
  fitPlaces(map, inFrame, spare ? { ...insets, top: insets.top + NAME_ROOM } : insets, STREET_ZOOM);
}

/** Fits every place in view inside `padding`, by default a few streets around at the closest. */
function fitPlaces(map: MapLibre, spots: Iterable<Spot>, padding: Insets, maxZoom = FIT_MAX_ZOOM) {
  const all = [...spots];
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  // With exactly no room MapLibre works out a camera that is not a number, and throws.
  if (all.length === 0 || !hasRoom({ width, height, inset: padding })) return;
  const lngs = all.map(([lng]) => lng), lats = all.map(([, lat]) => lat);
  const bounds: [Spot, Spot] = [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
  // Where a fit would put the places, worked out without moving the map.
  const placed = (inset: Insets) => {
    const camera = map.cameraForBounds(bounds, { padding: inset, maxZoom });
    if (!camera?.center || camera.zoom === undefined) return [];
    const centre = MercatorCoordinate.fromLngLat(camera.center);
    const world = 512 * 2 ** camera.zoom;
    return all.map((spot) => {
      const at = MercatorCoordinate.fromLngLat(spot);
      return { x: width / 2 + (at.x - centre.x) * world, y: height / 2 + (at.y - centre.y) * world };
    });
  };
  const clear = clearOfCorners({ width, height, inset: padding }, cornersOf(map.getContainer()), placed);
  map.fitBounds(bounds, { padding: clear, maxZoom, animate: false });
}

/** The space between a pin's centre and the bottom of its card, in pixels: half the pin, and the gap (app.css). */
const CARD_OFFSET = 18 + 12;
/** The least height a card's list of visits is given, even with a pin near the top of the map. */
const MIN_CARD_HEIGHT = 96;

/**
 * How much room the card of the pin at `spot` has above and under it, clear of what covers the
 * map's top and bottom, and where the pin is across the map.
 */
function cardRoom(map: MapLibre, el: HTMLElement, spot: Spot): CardRoom {
  const at = map.project([nearCentre(map, spot[0]), spot[1]]);
  const insets = readFloatInsets(el);
  const above = at.y - CARD_OFFSET - insets.top;
  // With too little room above the pin, such as a pin under the floating title, the card opens
  // below it when there is more room there.
  const under = el.clientHeight - at.y - CARD_OFFSET - insets.bottom;
  const below = above < MIN_CARD_HEIGHT && under > above;
  // NOTE: with less room than MIN_CARD_HEIGHT on either side, the card is given that height anyway
  // and reaches under what covers the map, so a list of visits stays usable at all.
  return { below, above, under, x: at.x, y: at.y, width: el.clientWidth, height: el.clientHeight, covers: coversOf(el) };
}

/**
 * Where a card may go: the room above and under its pin, whether a card of one visit opens below
 * it, and the pin's x on a map `width` wide, so a card of visits can widen and stay inside it
 * (PinCard).
 */
interface CardRoom {
  below: boolean;
  above: number;
  under: number;
  /** The pin, on a map `width` by `height`, and what covers the map there (coversOf). */
  x: number;
  y: number;
  width: number;
  height: number;
  covers: readonly Rect[];
}

/** How many visits a card shows before its list scrolls; past that it shows this many and a half. */
const VISITS_SHOWN = 4;
/** How far a card of visits keeps from the map's sides, in pixels. */
const CARD_MARGIN = 12;

/**
 * How a card of visits is laid out (spec/features/map.md, "Map and timeline together"): whether it
 * opens below its pin, how tall its list is, and how far it is moved sideways from centred on its
 * pin. Every visit shows, up to VISITS_SHOWN; a longer list, or one the room cannot hold, shows
 * whole rows and then half a row, so the cut reads as more to scroll to, never a row cut mid-text
 * at rest. It opens above its pin when it fits there, else below when it fits there, else on the
 * side with more room; sideways, it stays CARD_MARGIN inside the map.
 */
function visitsLayout(space: Omit<CardRoom, "below" | "above" | "under">, card: { chrome: number; row: number; rows: number; width: number }): { below: boolean; list: number; shift: number } {
  const { row, rows, chrome } = card;
  const wanted = rows <= VISITS_SHOWN ? rows * row : (VISITS_SHOWN + 0.5) * row;
  const needed = chrome + wanted;
  const left = Math.min(Math.max(space.x - card.width / 2, CARD_MARGIN), space.width - CARD_MARGIN - card.width);
  // The room above and under the pin is the map the card can be seen on there: up to the nearest
  // thing over the map within the card's width, such as the title, or the row of cards below (the
  // user's report, January 2027: the fixed insets, clear of every corner, left a card one row and
  // a half with empty map above it).
  const across = space.covers.filter((c) => c.right > left && c.left < left + card.width);
  const top = Math.max(0, ...across.filter((c) => c.bottom <= space.y).map((c) => c.bottom));
  const bottom = Math.min(space.height, ...across.filter((c) => c.top >= space.y).map((c) => c.top));
  const above = space.y - CARD_OFFSET - top - CARD_MARGIN;
  const under = bottom - space.y - CARD_OFFSET - CARD_MARGIN;
  const below = above >= needed ? false : under >= needed ? true : under > above;
  const room = Math.max(MIN_CARD_HEIGHT, below ? under : above) - chrome;
  // Whole rows and a half, at least one and a half, when the room cannot hold what is wanted.
  const list = wanted <= room ? wanted : (Math.max(1, Math.floor(room / row - 0.5)) + 0.5) * row;
  return { below, list: Math.ceil(list), shift: Math.round(left - (space.x - card.width / 2)) };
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
function LibreMap({ pins, space, segments, groups, onOpenGroup, current, follow, wait, currentPlace, compact, onSelect, onChooseVisit, preview, onView, onAddHere, picking, onDrawn, empty, onHandMove, rename, frame, card, onCard, lasso, setup }: MapProps & {
  currentPlace: PlaceId | undefined;
  setup: MapEnv;
}) {
  const words = useWords();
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
  // Which groups show as one at the map's zoom, and the outlines of the others.
  const [layout, setLayout] = useState<GroupLayout>({ closed: [], outlines: [] });
  const closedKey = layout.closed.join("|");
  // The group opened from its marker, and the zoom it was framed at: zooming out further by hand
  // shows it as one again (spec/features/map.md, "Selecting a group's marker").
  const opened = useRef<{ id: GroupId; zoom: number }>(undefined);
  // A hand is moving the map, which tells the user's zoom from the map's own framing and flights.
  const byHand = useRef(false);
  const relayout = (m: MapLibre) => {
    const { groups: all, spots: at, picking: pick } = latest.current;
    setLayout(layoutGroups(m, all, at, { opened: opened.current?.id, picking: pick !== undefined }));
  };
  const closed = useMemo(() => {
    const shown = new Set(layout.closed);
    const hidden = new Map<PlaceId, GroupId>();
    const markers: { id: GroupId; at: Spot; group: MapGroup }[] = [];
    for (const g of groups) {
      if (!shown.has(g.group.id)) continue;
      for (const id of g.placeIds) hidden.set(id, g.group.id);
      const near = g.placeIds[0] && spots.get(g.placeIds[0]);
      if (!g.middle || !near) continue;
      // Unwrapped as the places it stands for are.
      markers.push({ id: g.group.id, at: [g.middle.lng + 360 * Math.round((near[0] - g.middle.lng) / 360), g.middle.lat], group: g });
    }
    return { hidden, markers, middles: new Map(markers.map((m) => [m.id, m.at])) };
  }, [closedKey, groups, spots]);
  // A group's marker stands for the current log when that log is one of its stops and has no
  // marker of its own: at a hidden place, or at no place.
  const currentGroup = closed.markers.find(({ group: g }) => g.logs.some((l) => l.id === current?.id && (l.placeId === undefined || g.placeIds.includes(l.placeId))))?.id;
  const route = useMemo(
    () => routeData(segments, spots, current?.id, { hidden: closed.hidden, middles: closed.middles, current: currentGroup }),
    [segments, spots, current?.id, closed, currentGroup],
  );
  const outlines = useMemo(() => outlineData(layout.outlines), [layout.outlines]);

  // What the map's own event handlers read, kept current on every render.
  const latest = useRef({ spots, route, groups, outlines, currentPlace, onView, picking, onDrawn, preview, onHandMove, card, onCard });
  useLayoutEffect(() => { latest.current = { spots, route, groups, outlines, currentPlace, onView, picking, onDrawn, preview, onHandMove, card, onCard }; });
  // Where the preview was last dropped or tapped to, so the point it reports coming back is not flown to.
  const dropped = useRef<LatLng>(undefined);
  // Which style is drawn: a point is picked only on the base map, never on the plain background
  // that stands in for it (spec/features/map.md, "Adding a place on the map").
  const [drawn, setDrawn] = useState<"base" | "plain">();
  // Whether the map still shows every place, as on opening, or a held frame's places, or has been
  // flown to the current place or moved by hand since.
  const framing = useRef<"all" | "moved" | MapFrame>("all");
  const measuring = useRef(false);
  // What a change of the map's space does, set up with the map.
  const spaceChanged = useRef<() => void>(undefined);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const m = new MapLibre({
      container: el,
      attributionControl: false,
      // MapLibre names its canvas "Map", which would make two; the region around it is the map.
      locale: { "Map.Title": words.map.title, "AttributionControl.ToggleAttribution": words.map.attribution, "Marker.Title": words.map.marker },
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
      const framed = framing.current;
      if (framed !== "moved") {
        if (framed === "all") fitPlaces(m, all.values(), i);
        else {
          fitFrame(m, all, framed, i);
          // The map's size sets the zoom a frame is fitted at.
          if (opened.current && framed.opens === opened.current.id) opened.current.zoom = m.getZoom();
        }
        return;
      }
      const spot = id && all.get(id);
      if (!spot || inView(m, el, spot, i)) return;
      m.easeTo({ center: [nearCentre(m, spot[0]), spot[1]], offset: offsetFor(i), duration: 0 });
    };
    // Moved by hand: a drag, a pinch or a key starts its move with the input event; a wheel zoom
    // starts without one, so its own event says so. These close a pin's card; the map's other
    // moves do not, only those that show something else, which close it where they are made
    // (spec/features/map.md, "Map and timeline together").
    let handMoving = false;
    m.on("movestart", (e) => {
      if (!e.originalEvent) return;
      byHand.current = true;
      latest.current.onCard?.(undefined);
      framing.current = "moved";
      handMoving = true;
      latest.current.onHandMove?.(true);
    });
    m.on("wheel", () => {
      byHand.current = true;
      latest.current.onCard?.(undefined);
      framing.current = "moved";
    });
    // Tapping the map closes a pin's card, and moves a preview that taps move; while picking it
    // picks the point instead. A tap on a pin, the preview's too, is the pin's, not the map's.
    m.on("click", (e) => {
      const target = e.originalEvent.target;
      if (target instanceof Element && target.closest(".marker")) return;
      const { picking: pick, preview: shown } = latest.current;
      const { lat, lng } = e.lngLat.wrap();
      if (pick) {
        pick({ kind: "point", lat, lng });
        return;
      }
      latest.current.onCard?.(undefined);
      if (shown?.tapMoves && shown.onMove) {
        dropped.current = { lat, lng };
        shown.onMove(dropped.current);
      }
    });
    // A flight under way ends on the current place anyway; whether it is still in view is checked
    // once it lands.
    let resizedInFlight = false;
    const fitToSpace = () => {
      if (m.isMoving()) resizedInFlight = true;
      else keepInView();
    };
    spaceChanged.current = fitToSpace;
    m.on("resize", () => {
      // A move about to start measures the map itself first; it takes care of what is in view.
      if (!measuring.current) fitToSpace();
    });
    // Where the map is, for a search's bias: once loaded, so a trip with no places has a view from
    // the start, and each time it stops moving.
    const tellView = () => {
      const b = m.getBounds();
      latest.current.onView?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };
    m.once("load", tellView);
    m.on("moveend", () => {
      byHand.current = false;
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
      setShape((c) => {
        const { card: id, spots: all } = latest.current;
        const spot = id && all.get(id);
        if (!c || !spot) return c;
        const next = cardRoom(m, el, spot);
        const same = (Object.keys(next) as (keyof CardRoom)[]).every((k) => (k === "covers" ? JSON.stringify(next.covers) === JSON.stringify(c.covers) : next[k] === c[k]));
        return same ? c : { ...c, ...next };
      });
    };
    m.on("resize", remeasureCard);
    m.on("move", remeasureCard);
    m.on("zoom", () => {
      // A little slack, so a pinch that only jitters does not count as zooming out.
      if (byHand.current && opened.current && m.getZoom() < opened.current.zoom - 0.05) opened.current = undefined;
      relayout(m);
    });

    void loadBaseMap(m, {
      ...setup,
      route: () => latest.current.route,
      outlines: () => latest.current.outlines,
      arrow: arrowImage(),
      onDrawn: (style) => {
        setDrawn(style);
        latest.current.onDrawn?.(style);
      },
    });
    setMap(m);
    return () => { m.remove(); };
  }, [setup]);

  // A new card size, or the choosing bar coming or going, changes the map's space without changing
  // the size of its area, which runs under them, so no resize tells of it (spec/features/map.md,
  // "Map and timeline together").
  const paddedFor = useRef(space);
  useEffect(() => {
    if (paddedFor.current === space) return;
    // The first measurement is the space the map opened with, which its first fit already used.
    const first = paddedFor.current === "";
    paddedFor.current = space;
    if (!first) spaceChanged.current?.();
  }, [space]);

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
  const ringed = lasso?.ringed;
  useEffect(() => {
    for (const [id, el] of anchors) el.classList.toggle("lasso-caught", ringed?.has(id) === true);
  }, [anchors, ringed]);

  // Opening a trip fits every place in view, clear of what overlaps the map. Places added later
  // refit it only while it still shows every place: a map moved since, by hand or to a preview,
  // stays where it is (spec/features/map.md, "Map and timeline together").
  useEffect(() => {
    if (!map || !area.current || framing.current !== "all") return;
    fitPlaces(map, spots.values(), readInsets(area.current));
  }, [map, spots]);

  // Laid out again when the groups or places change, or picking starts or stops; a change of zoom
  // does it above.
  const isPicking = picking !== undefined;
  useEffect(() => {
    if (map) relayout(map);
  }, [map, groups, spots, isPicking]);

  // An import's or a group's frame: fitted after the refit above, which an import's new places also trigger, so
  // the frame is what stays. The map then counts as moved, and the pan to the current log, the
  // frame's first, finds it in view (spec/features/photo-import.md, "After import"). It reads the
  // places as last rendered, and runs only for a new frame, not when places change later.
  useEffect(() => {
    const el = area.current;
    if (!map || !el || !frame) return;
    if (!frame.places.some((id) => latest.current.spots.has(id))) return;
    // A flight still under way, as to a card the row passed while the import added its cards,
    // would otherwise carry on past the frame and end where it was going.
    map.stop();
    // The summary opening can have just resized the map, before MapLibre noticed.
    measuring.current = true;
    map.resize();
    measuring.current = false;
    fitFrame(map, latest.current.spots, frame, readInsets(el));
    framing.current = frame.held ? frame : "moved";
    if (frame.opens) {
      opened.current = { id: frame.opens, zoom: map.getZoom() };
      relayout(map);
    }
    latest.current.onCard?.(undefined);
  }, [map, frame]);

  // A place being added: a marker at its point, which the map pans to, clear of the panel, unless
  // it is already in view. The map stays where the preview left it once it goes. The marker lives
  // as long as there is a preview, and is moved rather than made again, so a drag of it ends where
  // it was dropped (spec/features/map.md, "Moving the preview").
  const [previewMarker, setPreviewMarker] = useState<Marker>();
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
    // The map does not move for a drag or a tap: the point is where the user put it, in view.
    const wasDropped = dropped.current?.lat === preview.lat && dropped.current.lng === preview.lng;
    dropped.current = undefined;
    if (wasDropped) return;
    if (preview.still) {
      // Except that a pin tapped just under what covers the map, which it would stand behind, is
      // brought down just enough to show (spec/features/map.md, "Picking a point").
      const under = coveredBy(previewMarker.getElement(), preview.clearOf);
      if (under > 0) {
        framing.current = "moved";
        map.panBy([0, -under], { duration: 0 });
      }
      return;
    }
    const padding = insetsClearOf(el, readInsets(el), preview.clearOf);
    if (!inView(map, el, [preview.lng, preview.lat], padding)) {
      framing.current = "moved";
      latest.current.onCard?.(undefined);
      const screens = map.project(centre).dist(map.project(map.getCenter())) / el.clientWidth;
      map.flyTo({ center: centre, zoom: map.getZoom(), offset: offsetFor(padding), duration: preview.instant ? 0 : moveDuration(screens), essential: true });
    }
  }, [map, previewMarker, preview?.lat, preview?.lng]);

  // Where a tap places a point, a quick second tap moves it rather than zooming the map.
  const tapPlaces = picking !== undefined || (preview?.tapMoves === true && preview.onMove !== undefined);
  useEffect(() => {
    if (!map || !tapPlaces) return;
    map.doubleClickZoom.disable();
    return () => { map.doubleClickZoom.enable(); };
  }, [map, tapPlaces]);

  useEffect(() => {
    void map?.getSource<GeoJSONSource>("route")?.setData(route);
  }, [map, route]);
  useEffect(() => {
    void map?.getSource<GeoJSONSource>("groups")?.setData(outlines);
  }, [map, outlines]);

  // Drawn above every place's pin (app.css), so a pin lying on a group's marker never takes a tap meant for it.
  const groupAnchors = useGroupMarkers(map, closed.markers, "marker group-marker", "center");
  // A tag has its marker's point and comes and goes with it.
  const tagAnchors = useGroupMarkers(map, closed.markers, "group-tag-marker", "top");
  const nameAnchors = useGroupMarkers(map, layout.outlines.map((o) => ({ id: o.id, at: o.top })), "outline-name", "bottom");
  useEffect(() => {
    for (const [id, el] of groupAnchors) el.classList.toggle("current", id === currentGroup);
  }, [groupAnchors, currentGroup]);
  // A pin's card goes with its pin when the place becomes part of a group's marker.
  useEffect(() => {
    if (card && closed.hidden.has(card)) latest.current.onCard?.(undefined);
  }, [card, closed]);

  // How the open card sits: which way it leans so a pin near a side of the map keeps its card
  // inside it, set when it opens; and how tall it may grow (cardRoom), measured when it opens and
  // again whenever the map resizes or moves. A long list of visits scrolls inside that height.
  const [shape, setShape] = useState<{ lean: "start" | "middle" | "end" } & CardRoom>();
  // Selecting a pin shows its card, and selecting it again closes it.
  const select = (id: PlaceId) => {
    // While drawing the markers do not respond, to a key either (spec/features/timeline.md, "Drawing around places").
    if (lasso?.drawing) return;
    // While picking, a marker picks its place (spec/features/map.md, "Adding a place on the map", "From the panel").
    if (picking) {
      picking({ kind: "place", id });
      return;
    }
    const spot = spots.get(id), el = area.current;
    if (card === id || !map || !spot || !el) onCard?.(undefined);
    else {
      const x = map.project([nearCentre(map, spot[0]), spot[1]]).x / el.clientWidth;
      setShape({ lean: x < 1 / 3 ? "start" : x > 2 / 3 ? "end" : "middle", ...cardRoom(map, el, spot) });
      onCard?.(id);
    }
    onSelect(id);
  };
  // The card is a marker of its own, above every pin's: each marker is a stacking context of its
  // own, so a card inside its pin's marker could never rise over a pin added after it (spec/features/map.md,
  // "Map and timeline together"). It is made when a card opens and moved with its place; it stays
  // while the places change around it.
  const [cardAnchor, setCardAnchor] = useState<HTMLElement>();
  const cardSpot = card ? spots.get(card) : undefined;
  const [cardLng, cardLat] = cardSpot ?? [];
  useEffect(() => {
    if (!map || cardLng === undefined || cardLat === undefined) return;
    const el = document.createElement("div");
    el.className = "marker card-marker";
    const marker = new Marker({ element: el }).setLngLat([cardLng, cardLat]).addTo(map);
    // Drawn above by its z-index, but kept right after its pin in the page, so Tab goes from the
    // pin into its card.
    anchors.find(([id]) => id === card)?.[1].after(el);
    setCardAnchor(el);
    return () => {
      marker.remove();
      setCardAnchor(undefined);
    };
  }, [map, anchors, card, cardLng, cardLat]);
  // The place the map last arrived at, whose pin pulses once.
  const [arrived, setArrived] = useState<PlaceId>();
  const moves = useRef(0);
  // A flight to a log's place is under way.
  const flying = useRef(false);

  // A log the user makes current from the timeline or the to-do list pans the map to put its place
  // at the centre of the visible area, in view already or not, at the zoom it has, as a travel app's
  // map does (spec/features/map.md, "Map and timeline together"): a place far off is reached with a
  // flight that eases out and back to the same zoom, at a pace the eye can follow. Its pin pulses on
  // arrival. The pan stays when the device asks to reduce motion, since it only pans. A log the app
  // itself makes current, such as the first of a frame or those a loop ticks, moves the map only to
  // bring its place into view. One chosen from its pin leaves the map where it is: the pin was in
  // view where it was tapped. The log the trip opens on is not one either: opening shows every
  // place. A log without a place leaves the map where it is.
  const shownLog = useRef(current?.id);
  useEffect(() => {
    const el = area.current;
    if (!map || !el || wait || current?.id === shownLog.current) return;
    shownLog.current = current?.id;
    setArrived(undefined);
    // A log outside a held frame is what the map is for now, not the frame.
    if (typeof framing.current !== "string" && currentPlace && !framing.current.places.includes(currentPlace)) framing.current = "moved";
    const spot = follow !== "none" && currentPlace ? spots.get(currentPlace) : undefined;
    if (!spot) return;
    const move = ++moves.current;
    const arrive = () => { if (move === moves.current) setArrived(currentPlace); };
    // Opening a log can have just resized the map, before MapLibre noticed. A map still showing
    // every place is refitted to its new size first, as any resize would; one moved since stays
    // put, so a far place is reached by the pan below rather than a jump.
    // Only when its size did change: a resize redraws the whole map, which while the row of
    // cards scrolls would happen at every card it passes.
    if (sizeChanged(map, el)) {
      measuring.current = true;
      map.resize();
      measuring.current = false;
    }
    const padding = readInsets(el);
    if (framing.current === "all") fitPlaces(map, spots.values(), padding);
    const centre = new LngLat(nearCentre(map, spot[0]), spot[1]);
    const [dx, dy] = offsetFor(padding);
    const at = map.project(centre);
    const centred = Math.hypot(at.x - el.clientWidth / 2 - dx, at.y - el.clientHeight / 2 - dy) <= CENTRED_PX;
    if (follow === "keep" ? inView(map, el, spot, padding) : centred) {
      // A flight to the log current before, already left, would carry the place away.
      if (flying.current) map.stop();
      arrive();
      return;
    }
    framing.current = "moved";
    latest.current.onCard?.(undefined);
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
  }, [map, current, currentPlace, spots, follow, wait]);

  // Gone to a log outside the group opened from its marker, it may show as one again.
  useEffect(() => {
    const id = opened.current?.id;
    if (!map || !id || groups.find((g) => g.group.id === id)?.logs.some((l) => l.id === current?.id)) return;
    opened.current = undefined;
    relayout(map);
  }, [map, current?.id, groups]);

  const pinById = new Map(pins.map((p) => [p.place.id, p]));
  const cardPin = card ? pinById.get(card) : undefined;
  const cardRename = rename && { waiting: rename.waiting, onRename: (id: PlaceId) => { onCard?.(undefined); rename.onRename(id); } };
  return (
    <div className={`map${compact ? " compact" : ""}${picking ? " picking" : ""}`} aria-label={words.map.label}>
      <div ref={area} className="map-canvas" />
      {anchors.map(([id, el]) => {
        const pin = pinById.get(id);
        return pin && !closed.hidden.has(id) && createPortal(<PinButton pin={pin} current={id === currentPlace} pulse={id === arrived} onSelect={select} />, el, id);
      })}
      {groupAnchors.map(([id, el]) => {
        const g = closed.markers.find((m) => m.id === id)?.group;
        return g && createPortal(
          <GroupPin
            name={g.group.name}
            stops={g.stops}
            day={g.day}
            cover={g.cover?.url}
            current={id === currentGroup}
            pulse={arrived !== undefined && g.placeIds.includes(arrived)}
            onSelect={() => {
              onCard?.(undefined);
              onOpenGroup(id);
            }}
          />,
          el,
          id,
        );
      })}
      {tagAnchors.map(([id, el]) => {
        const g = closed.markers.find((m) => m.id === id)?.group;
        return g && createPortal(
          <GroupTag
            name={g.group.name}
            stops={g.stops}
            onSelect={() => {
              onCard?.(undefined);
              onOpenGroup(id);
            }}
          />,
          el,
          id,
        );
      })}
      {nameAnchors.map(([id, el]) => {
        const outline = layout.outlines.find((o) => o.id === id);
        return outline && createPortal(<span style={{ color: outline.color }}>{outline.name}</span>, el, id);
      })}
      {cardAnchor && cardPin && shape && createPortal(
        <PinCard pin={cardPin} lean={shape.lean} space={shape} current={current?.id} onChoose={onChooseVisit} rename={cardRename} />,
        cardAnchor,
      )}
      {previewMarker && createPortal(<PreviewMark />, previewMarker.getElement())}
      {map && lasso && <LassoLayer map={map} spots={spots} lasso={lasso} />}
      <MapMenu map={map} onAddHere={drawn === "base" ? onAddHere : undefined} />
      {empty && <MapEmpty />}
    </div>
  );
}

/**
 * How far from its point each of a group's markers sits, by its anchor: the marker on it; a name a
 * little below, so it lies along the outline's edge; a tag under the 44px marker, 8px clear of it.
 */
const GROUP_OFFSETS: Record<"center" | "bottom" | "top", [number, number]> = { center: [0, 0], bottom: [0, 9], top: [0, 30] };

/**
 * A MapLibre marker's element for each group given, made as the groups change and moved as their
 * points do. It is kept right after the map's drawing, so among markers without a z-index of their
 * own it is drawn first; a group's marker and tag have one, above every place's pin (app.css).
 * Names, anchored at their bottom, go back there after every render, under any group's marker made
 * since.
 */
function useGroupMarkers(map: MapLibre | undefined, items: readonly { id: GroupId; at: Spot }[], className: string, anchor: keyof typeof GROUP_OFFSETS): [GroupId, HTMLElement][] {
  const markers = useRef(new Map<GroupId, Marker>());
  const [anchors, setAnchors] = useState<[GroupId, HTMLElement][]>([]);
  const key = items.map((i) => i.id).join("|");
  useEffect(() => {
    if (!map) return;
    const made = items.map(({ id, at }): [GroupId, Marker] => {
      const el = document.createElement("div");
      el.className = className;
      const marker = new Marker({ element: el, anchor, offset: GROUP_OFFSETS[anchor] }).setLngLat(at).addTo(map);
      map.getCanvas().after(el);
      return [id, marker];
    });
    markers.current = new Map(made);
    setAnchors(made.map(([id, marker]) => [id, marker.getElement()]));
    return () => {
      for (const [, marker] of made) marker.remove();
      setAnchors([]);
    };
  }, [map, key]);
  useEffect(() => {
    for (const { id, at } of items) {
      const marker = markers.current.get(id);
      marker?.setLngLat(at);
      if (marker && anchor === "bottom") map?.getCanvas().after(marker.getElement());
    }
  });
  return anchors;
}

/** Pointer and wheel input the map would take as a pan or zoom. */
const MAP_GESTURES = ["pointerdown", "mousedown", "touchstart", "touchmove", "wheel", "dblclick"] as const;

/**
 * The keys MapLibre's keyboard handler pans or zooms with.
 *
 * NOTE: keys pressed in the card are the card's, not the map's (spec/features/map.md, "Map and
 * timeline together"), so these are stopped there. Other keys, Escape and Tab among them, are
 * left to reach the page.
 */
const MAP_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "=", "-", "_"]);

/**
 * The card a pin shows above it (spec/features/map.md, "Map and timeline together"): a place
 * visited once shows its first day and its name; one visited more than once lists every visit, the
 * current one marked, and choosing one leaves the card open so the user can move between visits; a
 * long list scrolls inside it. Either has "Rename" where renaming is offered.
 */
function PinCard({ pin, lean, space, current, onChoose, rename }: {
  pin: MapPin;
  lean: "start" | "middle" | "end";
  /** The room around its pin; a card of one visit opens under its pin when `below`. */
  space: CardRoom;
  current: LogId | undefined;
  onChoose: (id: LogId) => void;
  rename: { onRename: (id: PlaceId) => void; waiting: boolean } | undefined;
}) {
  const el = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // A card of visits, laid out once it is measured: which side of its pin, its list's height, its shift.
  const [laid, setLaid] = useState<{ below: boolean; list: number; shift: number }>();
  const { below } = space;
  const count = pin.visits.length;
  // Bumped when a row or the name changes size after the card was laid out, so it is laid out again.
  const [resized, setResized] = useState(0);
  useLayoutEffect(() => {
    const card = el.current, ul = list.current;
    const first = ul?.firstElementChild;
    if (!card || !ul || !(first instanceof HTMLElement)) return;
    // Measured at its natural size: the list whole, the card as wide as its longest line allows.
    // What the list had is put back afterwards: cleared, a layout that comes out the same would
    // leave the list with no height at all, since React then has nothing new to set.
    const had = ul.style.maxHeight;
    ul.style.maxHeight = "none";
    card.style.maxWidth = `${String(space.width - 2 * CARD_MARGIN)}px`;
    // Fractions kept: rows are rarely whole pixels on a phone, and a list rounded down cuts the last one.
    const height = (e: Element) => e.getBoundingClientRect().height;
    const chrome = height(card) - height(ul);
    const next = visitsLayout(space, { chrome, row: height(first), rows: count, width: card.getBoundingClientRect().width });
    ul.style.maxHeight = had;
    setLaid((was) => (was && was.below === next.below && was.list === next.list && was.shift === next.shift ? was : next));
  }, [space, count, pin.name, resized]);
  // The text can grow after the card is laid out, as on a phone: a font that arrives late, the
  // text autosizing Android applies, the system's font size. A list kept as tall as the rows first
  // measured then cuts the later rows whatever the room (the user's phone, January 2027), so a row
  // or the name changing size lays the card out again.
  useEffect(() => {
    const first = list.current?.firstElementChild, name = el.current?.querySelector("strong");
    if (!first || !name || typeof ResizeObserver === "undefined") return;
    const sizes = new Map<Element, string>();
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const size = `${String(Math.round(entry.contentRect.width))}x${String(Math.round(entry.contentRect.height))}`;
        if (sizes.has(entry.target) && sizes.get(entry.target) !== size) changed = true;
        sizes.set(entry.target, size);
      }
      if (changed) setResized((n) => n + 1);
    });
    observer.observe(first);
    observer.observe(name);
    return () => { observer.disconnect(); };
  }, [count, pin.name]);
  // MapLibre listens on the map's own element, which the native event reaches before React's root
  // does, so a drag or wheel meant for the card is stopped here, natively, or it would pan or zoom
  // the map. A click is left to bubble: React handles it at the root and the map's click handler
  // already ignores one on a marker.
  useEffect(() => {
    const card = el.current;
    if (!card) return;
    const stop = (e: Event) => { e.stopPropagation(); };
    const stopKey = (e: KeyboardEvent) => { if (MAP_KEYS.has(e.key)) e.stopPropagation(); };
    for (const type of MAP_GESTURES) card.addEventListener(type, stop);
    card.addEventListener("keydown", stopKey);
    return () => {
      for (const type of MAP_GESTURES) card.removeEventListener(type, stop);
      card.removeEventListener("keydown", stopKey);
    };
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
    <div
      ref={el}
      className={`pin-card visits${laid?.below ? " below" : ""}`}
      style={{ maxWidth: `${String(space.width - 2 * CARD_MARGIN)}px`, transform: `translateX(calc(-50% + ${String(laid?.shift ?? 0)}px))`, visibility: laid ? undefined : "hidden" }}
    >
      <strong>{pin.name}</strong>
      <ul ref={list} aria-label={pin.name} style={laid ? { maxHeight: `${String(laid.list)}px` } : undefined}>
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
