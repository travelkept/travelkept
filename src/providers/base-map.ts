import type { StyleSpecification } from "maplibre-gl";
import type { NameLanguage } from "../domain";

/**
 * What the map is drawn from: the streets and labels under the trip's markers (spec/features/map.md,
 * "Map provider", the base map role). Markers and lines come from the trip, never from here.
 */
export interface BaseMap {
  /** Who the map is from, as the service's terms ask it to be credited, in HTML. */
  attribution: string;
  /** A style MapLibre can draw: a style object, or the https address of one. */
  style(): Promise<StyleSpecification | string>;
  /** A copy of `style` whose name labels give names in `names`. */
  withLabels(style: StyleSpecification, names: NameLanguage): StyleSpecification;
}

type Layer = StyleSpecification["layers"][number];

/** Whether a label shows a place's name, rather than a road number or a house number. */
function showsName(field: unknown): boolean {
  if (typeof field === "string") return field.includes("{name");
  if (!Array.isArray(field)) return false;
  if (field[0] === "get" && typeof field[1] === "string") return field[1].startsWith("name");
  return field.some(showsName);
}

/**
 * The map data's (OpenMapTiles') name fields a label tries, in order (spec/features/map.md, "Labels
 * in the local language"): for local names the thing's own, else in Latin letters, else English.
 * A Record, so a name language added later does not compile until its fields are given here.
 */
const NAME_FIELDS: Record<NameLanguage, readonly string[]> = { local: ["name", "name:latin", "name_en"] };

function withLabels(style: StyleSpecification, names: NameLanguage): StyleSpecification {
  const name = ["coalesce", ...NAME_FIELDS[names].map((field) => ["get", field])];
  const label = (layer: Layer): Layer =>
    layer.type === "symbol" && showsName(layer.layout?.["text-field"])
      ? ({ ...layer, layout: { ...layer.layout, "text-field": name } } as Layer)
      : layer;
  return { ...style, layers: style.layers.map(label) };
}

/**
 * OpenFreeMap's map (https://openfreemap.org): free, no key, no registration. Its public service
 * promises nothing about staying (spec/open-questions.md, "If a free service stops or limits us").
 */
export function openFreeMap(): BaseMap {
  return {
    // NOTE: OpenFreeMap's own credit, copied from its planet TileJSON on 5 December 2026. MapLibre
    // shows a source's credit too, and drops this one as a duplicate only while the two match, so
    // check it against https://tiles.openfreemap.org/planet when the map shows it twice.
    attribution:
      '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
    style: () => Promise.resolve("https://tiles.openfreemap.org/styles/liberty"),
    withLabels,
  };
}

/**
 * A plain background and nothing else, with nothing fetched. It stands in for the base map in the
 * end-to-end tests, and is what the map falls back to when the base map cannot load, so markers
 * and lines always have something to sit on.
 */
export function plainMap(): BaseMap {
  return {
    attribution: "TravelKept",
    style: () => Promise.resolve({ version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#dce6ec" } }] } satisfies StyleSpecification),
    withLabels,
  };
}
