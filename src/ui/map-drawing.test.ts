import { describe, expect, it } from "vitest";
import type { GroupId, LogId, PlaceId, RouteSegment } from "../domain";
import type { BaseMap } from "../providers";
import type { ErrorReport } from "./ErrorNotice";
import { dayColor } from "./format";
import { loadBaseMap, outlineData, ROUTE_ARROW, routeData, routeLayers, type BaseMapHost, type Spot } from "./map-drawing";

// spec/features/map.md, "Lines between places" and "Map and timeline together": dotted lines in
// each day's color with their direction shown, the segment leading to the current log
// highlighted. "Map provider": markers and lines never need the network, so the lines are drawn
// again on the plain background a failed base map falls back to, and a failure while online is
// shown once as an error.

const segment = (from: string, to: string, logId: string, day: number): RouteSegment => ({ from: from as PlaceId, to: to as PlaceId, logId: logId as LogId, day });
const spots = new Map<PlaceId, Spot>([
  ["A" as PlaceId, [135, 35]],
  ["B" as PlaceId, [136, 35.5]],
  ["H" as PlaceId, [202.1, 21.3]],
]);

describe("routeData", () => {
  it("draws each segment from place to place, in the color of the day it leads to", () => {
    const data = routeData([segment("A", "B", "b", 1), segment("B", "H", "h", 2)], spots, undefined);
    expect(data.features.map((f) => f.geometry.coordinates)).toEqual([[[135, 35], [136, 35.5]], [[136, 35.5], [202.1, 21.3]]]);
    expect(data.features.map((f) => f.properties.color)).toEqual([dayColor(1), dayColor(2)]);
    expect(data.features.map((f) => f.properties.current)).toEqual([false, false]);
  });

  it("highlights only the segment leading to the current log, for a second visit the one to it", () => {
    const route = [segment("A", "B", "first-b", 1), segment("B", "A", "again", 1), segment("A", "B", "second-b", 1)];
    expect(routeData(route, spots, "again" as LogId).features.map((f) => f.properties.current)).toEqual([false, true, false]);
    expect(routeData(route, spots, "second-b" as LogId).features.map((f) => f.properties.current)).toEqual([false, false, true]);
  });

  it("leaves out a segment to a place it cannot draw", () => {
    expect(routeData([segment("A", "gone", "g", 1)], spots, undefined).features).toEqual([]);
  });

  // "Groups on the map": "lines between those places are not drawn".
  it("draws no line between two places hidden in a group's marker, only the line into it", () => {
    const group = "g" as GroupId;
    const closed = { hidden: new Map([["B" as PlaceId, group], ["H" as PlaceId, group]]), middles: new Map<GroupId, Spot>([[group, [150, 30]]]), current: undefined };
    const data = routeData([segment("A", "B", "b", 1), segment("B", "H", "h", 1)], spots, undefined, closed);
    expect(data.features.map((f) => f.geometry.coordinates)).toEqual([[[135, 35], [150, 30]]]);
  });
});

describe("routeLayers", () => {
  const [line, direction] = routeLayers;

  it("draws a dotted line in each segment's color, wider where it leads to the current log", () => {
    expect(line).toMatchObject({ type: "line", source: "route", paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "current"], expect.any(Number), expect.any(Number)] } });
    const width = line?.type === "line" ? line.paint?.["line-width"] : undefined;
    if (!Array.isArray(width)) throw new Error("the line has no width by segment");
    expect(width[2]).toBeGreaterThan(width[3] as number);
    expect(line?.type === "line" && line.paint?.["line-dasharray"]).toBeTruthy();
  });

  it("shows the direction with arrows along the line, in the line's color", () => {
    expect(direction).toMatchObject({ type: "symbol", source: "route", layout: { "symbol-placement": "line", "icon-image": ROUTE_ARROW }, paint: { "icon-color": ["get", "color"] } });
  });
});

/** A stand-in for the map: keeps what was added, and loses it when the style changes, as MapLibre does. */
function fakeMap() {
  const listeners = new Map<string, ((e: { error: Error }) => void)[]>();
  const state = { styles: [] as unknown[], sources: [] as string[], layers: [] as string[], images: [] as string[] };
  const host = {
    on(type: string, listener: (e: { error: Error }) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      return host;
    },
    setStyle(style: unknown) {
      state.styles.push(style);
      state.sources = [];
      state.layers = [];
      state.images = [];
      return host;
    },
    addSource(id: string) {
      state.sources.push(id);
      return host;
    },
    addLayer(layer: { id: string }) {
      state.layers.push(layer.id);
      return host;
    },
    hasImage: (id: string) => state.images.includes(id),
    addImage(id: string) {
      state.images.push(id);
    },
  };
  const emit = (type: string, error = new Error("Internal Server Error (500)")) => { for (const l of listeners.get(type) ?? []) l({ error }); };
  return { host: host as unknown as BaseMapHost, state, emit };
}

const baseStyle = "https://base.example/style";
const plainStyle = { version: 8 as const, sources: {}, layers: [] };
const base: BaseMap = { attribution: "Base", style: () => Promise.resolve(baseStyle), withLabels: (s) => s };
const plain: BaseMap = { attribution: "Plain", style: () => Promise.resolve(plainStyle), withLabels: (s) => s };
const settle = () => new Promise((resolve) => setTimeout(resolve));

async function load(online: boolean) {
  const map = fakeMap();
  const reports: ErrorReport[] = [];
  await loadBaseMap(map.host, { base, plain, names: "local", isOnline: () => online, onError: (r) => reports.push(r), route: () => routeData([], spots, undefined), arrow: undefined });
  return { ...map, reports };
}

describe("loadBaseMap", () => {
  it("draws the base map, then the lines on it once its style has loaded", async () => {
    const { state, emit, reports } = await load(true);
    expect(state.styles).toEqual([baseStyle]);
    emit("style.load");
    expect(state.sources).toEqual(["route"]);
    expect(state.layers).toEqual(routeLayers.map((l) => l.id));
    expect(reports).toEqual([]);
  });

  // "Groups on the map": "outlines lie under the route and every marker". Markers are elements over
  // the map's drawing, so within it the outlines' layers need only come before the route's.
  it("draws the groups' outlines under the route", async () => {
    const map = fakeMap();
    await loadBaseMap(map.host, { base, plain, names: "local", isOnline: () => true, onError: () => undefined, route: () => routeData([], spots, undefined), outlines: () => outlineData([]), arrow: undefined });
    map.emit("style.load");
    expect(map.state.sources).toEqual(["groups", "route"]);
    expect(map.state.layers).toEqual(["groups", "groups-edge", ...routeLayers.map((l) => l.id)]);
  });

  it("falls back to the plain map when the style fails online, says so once, and draws the lines on it", async () => {
    const { state, emit, reports } = await load(true);
    emit("error");
    await settle();
    expect(state.styles).toEqual([baseStyle, plainStyle]);
    emit("style.load");
    expect(state.sources).toEqual(["route"]);
    expect(state.layers).toEqual(routeLayers.map((l) => l.id));
    expect(reports).toHaveLength(1);
    expect(reports[0]?.summary).toMatch(/map/i);
  });

  it("falls back to the plain map offline without an error", async () => {
    const { state, emit, reports } = await load(false);
    emit("error");
    await settle();
    expect(state.styles).toEqual([baseStyle, plainStyle]);
    expect(reports).toEqual([]);
  });

  it("shows one error when the map's data fails online after the style loaded, however often", async () => {
    const { state, emit, reports } = await load(true);
    emit("style.load");
    emit("error");
    emit("error");
    await settle();
    expect(reports).toHaveLength(1);
    expect(reports[0]?.summary).toMatch(/map/i);
    // The style itself loaded, so the base map stays.
    expect(state.styles).toEqual([baseStyle]);
  });

  it("keeps quiet about the map's data failing offline", async () => {
    const { emit, reports } = await load(false);
    emit("style.load");
    emit("error");
    expect(reports).toEqual([]);
  });
});

// spec/features/map.md, "Adding a place on the map": "Picking needs the drawn base map ... it is
// not offered ... when the base map's style did not load and the plain background stands in for
// it; if that happens while picking, picking stops and says why." The map learns which style it
// is drawing from loadBaseMap, which says so each time a style has loaded.
//
// Signature (src/ui/map-drawing.ts), one more option of loadBaseMap:
//
//   /** Called each time a style has loaded: "base" for the base map, "plain" for the fallback. */
//   onDrawn?: (style: "base" | "plain") => void;
describe("loadBaseMap: which style is drawn, for picking on the map", () => {
  async function loadTelling(online: boolean) {
    const map = fakeMap();
    const drawn: ("base" | "plain")[] = [];
    await loadBaseMap(map.host, {
      base, plain, names: "local", isOnline: () => online, onError: () => undefined, route: () => routeData([], spots, undefined), arrow: undefined,
      onDrawn: (style: "base" | "plain") => drawn.push(style),
    });
    return { ...map, drawn };
  }

  it("says nothing is drawn before a style has loaded", async () => {
    const { drawn } = await loadTelling(true);
    expect(drawn).toEqual([]);
  });

  it("says the base map is drawn once its style has loaded, so picking is offered", async () => {
    const { emit, drawn } = await loadTelling(true);
    emit("style.load");
    expect(drawn).toEqual(["base"]);
  });

  it("says the plain background stands in once the base map's style fails, so picking is not offered", async () => {
    for (const online of [true, false]) {
      const { emit, drawn } = await loadTelling(online);
      emit("error");
      await settle();
      emit("style.load");
      expect(drawn).toEqual(["plain"]);
    }
  });

  // "Offline, where only the areas seen before are kept, an area never seen shows blank, and the
  // user sees it": tiles failing after the style loaded leave the base map, and picking, in place.
  it("keeps the base map drawn when only the map's data fails after its style loaded", async () => {
    const { emit, drawn } = await loadTelling(false);
    emit("style.load");
    emit("error");
    await settle();
    expect(drawn).toEqual(["base"]);
  });
});
