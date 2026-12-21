import { describe, expect, it } from "vitest";
import { candidateLabel, poiKind } from "./poi-kind";

// spec/features/photo-import.md, "Dealing with the to-do list", "Name places": each candidate is
// a button with its kind and distance ("Arashiyama Station · Station · 18 m").

describe("poiKind", () => {
  it("has its own word for a café and for a station of either tag", () => {
    expect(poiKind("amenity=cafe")).toBe("Café");
    expect(poiKind("railway=station")).toBe("Station");
    expect(poiKind("building=train_station")).toBe("Station");
    expect(poiKind("public_transport=station")).toBe("Station");
  });

  it("puts any other kind's value into words", () => {
    expect(poiKind("leisure=fitness_station")).toBe("Fitness station");
    expect(poiKind("amenity=place_of_worship")).toBe("Place of worship");
    expect(poiKind("tourism=attraction")).toBe("Attraction");
  });

  it("says the key when the value says nothing more", () => {
    expect(poiKind("shop=yes")).toBe("Shop");
    expect(poiKind("historic=yes")).toBe("Historic");
  });
});

describe("candidateLabel", () => {
  it("reads name, kind and whole metres", () => {
    expect(candidateLabel({ name: "Ximen Station", tag: "railway=station", distanceMeters: 18.4 })).toBe("Ximen Station · Station · 18\u00a0m");
    expect(candidateLabel({ name: "Garden", tag: "leisure=garden", distanceMeters: 0 })).toBe("Garden · Garden · 0\u00a0m");
  });
});
