import { describe, expect, it } from "vitest";
import { openFreeMap, plainMap, type BaseMap } from "./index";

// spec/features/map.md, "Map provider": the base map is one role behind its own interface. The
// real one draws OpenFreeMap's map; the fake, a plain background with no network, stands in for it
// in the end-to-end tests. The same checks run on both so the fake cannot drift
// (spec/implementation-guidelines.md, "Fakes are first-class").

type Style = Parameters<BaseMap["withLabels"]>[0];

/**
 * A small style with name labels read in the ways OpenFreeMap's styles read them (English first,
 * a Latin field, a token, and a name built with a line break), a road-number label, an icon-only
 * symbol layer and a fill.
 */
const fixtureStyle = {
  version: 8,
  sources: { tiles: { type: "vector", tiles: ["https://example.invalid/{z}/{x}/{y}.pbf"] } },
  glyphs: "https://example.invalid/fonts/{fontstack}/{range}.pbf",
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#eee" } },
    { id: "water", type: "fill", source: "tiles", "source-layer": "water", paint: { "fill-color": "#9cf" } },
    { id: "city", type: "symbol", source: "tiles", "source-layer": "place", layout: { "text-field": "{name}", "text-font": ["Noto Sans Regular"] } },
    { id: "street", type: "symbol", source: "tiles", "source-layer": "transportation_name", layout: { "text-field": ["get", "name:latin"], "text-size": 12 } },
    { id: "poi", type: "symbol", source: "tiles", "source-layer": "poi", layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]], "icon-image": "dot" } },
    { id: "water-name", type: "symbol", source: "tiles", "source-layer": "water_name", layout: { "text-field": "{name:latin}\n{name:nonlatin}" } },
    { id: "road-number", type: "symbol", source: "tiles", "source-layer": "transportation_name", layout: { "text-field": "{ref}", "icon-image": "road_{ref_length}" } },
    { id: "shield", type: "symbol", source: "tiles", "source-layer": "poi", layout: { "icon-image": "dot" } },
  ],
} as unknown as Style;

interface Layer {
  id: string;
  type: string;
  layout?: Record<string, unknown>;
}
const layersOf = (style: Style) => (style as unknown as { layers: Layer[] }).layers;
const layer = (style: Style, id: string) => layersOf(style).find((l) => l.id === id);

/** The name fields an expression reads, in the order it tries them. */
function namesRead(expression: unknown): string[] {
  if (!Array.isArray(expression)) return [];
  if (expression[0] === "get" && typeof expression[1] === "string") return [expression[1]];
  return expression.slice(1).flatMap(namesRead);
}

const providers: [string, () => BaseMap][] = [["openFreeMap", openFreeMap], ["plainMap", plainMap]];

describe.each(providers)("%s", (_name, make) => {
  it("names who the map is from, to show on the map", () => {
    expect(make().attribution.trim()).not.toBe("");
  });

  it("gives a style MapLibre can draw: a style object, or an https address of one", async () => {
    const style: unknown = await make().style();
    if (typeof style === "string") {
      expect(new URL(style).protocol).toBe("https:");
    } else {
      expect(style).toMatchObject({ version: 8 });
      expect(Array.isArray((style as { layers?: unknown }).layers)).toBe(true);
    }
  });

  // spec/features/map.md, "Map provider", "Labels in the local language": "Labels on the map
  // (places, roads, points of interest, water) show each thing's own name ... whatever the
  // device's language; a thing with no name of its own in the map's data shows its name in Latin
  // letters, else in English." OpenMapTiles' fields: `name`, `name:latin`, `name_en`.
  it("labels places, roads, points of interest and water with their own names, then Latin, then English", () => {
    const labelled = make().withLabels(fixtureStyle, "local");
    for (const id of ["city", "street", "poi", "water-name"]) {
      expect(namesRead(layer(labelled, id)?.layout?.["text-field"]), id).toEqual(["name", "name:latin", "name_en"]);
    }
  });

  it("leaves road numbers, icons and layers without labels as they were", () => {
    const labelled = make().withLabels(fixtureStyle, "local");
    expect(layer(labelled, "road-number")).toEqual(layer(fixtureStyle, "road-number"));
    expect(layer(labelled, "shield")).toEqual(layer(fixtureStyle, "shield"));
    expect(layer(labelled, "water")).toEqual(layer(fixtureStyle, "water"));
    expect(layer(labelled, "poi")?.layout?.["icon-image"]).toBe("dot");
    expect(layersOf(labelled).map((l) => l.id)).toEqual(layersOf(fixtureStyle).map((l) => l.id));
  });

  it("does not change the style it was given", () => {
    const before = JSON.stringify(fixtureStyle);
    make().withLabels(fixtureStyle, "local");
    expect(JSON.stringify(fixtureStyle)).toBe(before);
  });

  // A label reads each field in turn and shows the first a feature has: its own name when it has
  // one, whatever English or Latin names it also has.
  it.each([
    ["a Kyoto station with all three", { name: "京都駅", "name:latin": "Kyoto Station", name_en: "Kyoto Station" }, "京都駅"],
    ["a Beijing museum with all three", { name: "故宫博物院", "name:latin": "Gùgōng Bówùyuàn", name_en: "Palace Museum" }, "故宫博物院"],
    ["a thing with no name of its own", { "name:latin": "Kamogawa", name_en: "Kamo River" }, "Kamogawa"],
    ["a thing with an English name only", { name_en: "Kamo River" }, "Kamo River"],
  ])("shows %s as its first name present", (_what, properties: Record<string, string>, shown) => {
    const field = layer(make().withLabels(fixtureStyle, "local"), "city")?.layout?.["text-field"];
    expect(evaluateCoalesce(field, properties)).toBe(shown);
  });
});

/** What a ["coalesce", ["get", f], ...] label shows for a feature with these properties. */
function evaluateCoalesce(expression: unknown, properties: Record<string, string>): string | undefined {
  if (!Array.isArray(expression)) return undefined;
  if (expression[0] === "get" && typeof expression[1] === "string") return properties[expression[1]];
  if (expression[0] === "coalesce") {
    for (const part of expression.slice(1)) {
      const value = evaluateCoalesce(part, properties);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

describe("openFreeMap", () => {
  it("credits OpenFreeMap and OpenStreetMap, as their terms ask", () => {
    const { attribution } = openFreeMap();
    expect(attribution).toMatch(/OpenFreeMap/);
    expect(attribution).toMatch(/OpenStreetMap/);
  });

  it("draws OpenFreeMap's own style, over https", async () => {
    const style: unknown = await openFreeMap().style();
    expect(typeof style).toBe("string");
    expect(new URL(style as string).origin).toBe("https://tiles.openfreemap.org");
  });
});

describe("plainMap", () => {
  // The fake is what the map falls back to when the base map cannot load, and what the
  // end-to-end tests draw, so it must never reach the network.
  it("draws a background with nothing fetched", async () => {
    const style: unknown = await plainMap().style();
    expect(typeof style).toBe("object");
    expect(JSON.stringify(style)).not.toMatch(/https?:\/\//);
    expect((style as { layers: Layer[] }).layers.some((l) => l.type === "background")).toBe(true);
  });
});
