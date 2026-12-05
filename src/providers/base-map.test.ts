import { describe, expect, it } from "vitest";
import { openFreeMap, plainMap, type BaseMap } from "./index";

// spec/features/map.md, "Map provider": the base map is one role behind its own interface. The
// real one draws OpenFreeMap's map; the fake, a plain background with no network, stands in for it
// in the end-to-end tests. The same checks run on both so the fake cannot drift
// (spec/implementation-guidelines.md, "Fakes are first-class").

type Style = Parameters<BaseMap["withLabels"]>[0];

/** A small style with a label layer, an icon-only symbol layer and a fill. */
const fixtureStyle = {
  version: 8,
  sources: { tiles: { type: "vector", tiles: ["https://example.invalid/{z}/{x}/{y}.pbf"] } },
  glyphs: "https://example.invalid/fonts/{fontstack}/{range}.pbf",
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#eee" } },
    { id: "water", type: "fill", source: "tiles", "source-layer": "water", paint: { "fill-color": "#9cf" } },
    { id: "city", type: "symbol", source: "tiles", "source-layer": "place", layout: { "text-field": "{name}", "text-font": ["Noto Sans Regular"] } },
    { id: "street", type: "symbol", source: "tiles", "source-layer": "transportation_name", layout: { "text-field": ["get", "name:latin"], "text-size": 12 } },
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

  it("labels places in the given languages, in order, falling back to the local name", () => {
    const labelled = make().withLabels(fixtureStyle, ["name:zh-Hant", "name:zh", "name"]);
    for (const id of ["city", "street"]) {
      expect(namesRead(layer(labelled, id)?.layout?.["text-field"]), id).toEqual(["name:zh-Hant", "name:zh", "name"]);
    }
  });

  it("leaves layers without labels as they were", () => {
    const labelled = make().withLabels(fixtureStyle, ["name:ja", "name"]);
    expect(layer(labelled, "shield")).toEqual(layer(fixtureStyle, "shield"));
    expect(layer(labelled, "water")).toEqual(layer(fixtureStyle, "water"));
    expect(layersOf(labelled).map((l) => l.id)).toEqual(layersOf(fixtureStyle).map((l) => l.id));
  });

  it("does not change the style it was given", () => {
    const before = JSON.stringify(fixtureStyle);
    make().withLabels(fixtureStyle, ["name:ja", "name"]);
    expect(JSON.stringify(fixtureStyle)).toBe(before);
  });
});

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
