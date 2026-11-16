import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { classifyCoords } from "./photo-coords";

const anyNumber = fc.oneof(
  fc.double(),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0),
);
const maybeNumber = fc.option(anyNumber, { nil: undefined });

describe("classifyCoords", () => {
  it("keeps valid coordinates unchanged", () => {
    expect(classifyCoords(25.033, 121.5)).toEqual({ kind: "present", lat: 25.033, lng: 121.5 });
  });

  it("reports absent only when both fields are missing", () => {
    fc.assert(
      fc.property(maybeNumber, maybeNumber, (lat, lng) => {
        const bothMissing = lat === undefined && lng === undefined;
        expect(classifyCoords(lat, lng).kind === "absent").toBe(bothMissing);
      }),
    );
  });

  it("reports zeroed fields as stripped, the pattern Android leaves behind", () => {
    expect(classifyCoords(Number.NaN, Number.NaN)).toEqual({ kind: "stripped" });
    expect(classifyCoords(0, 0)).toEqual({ kind: "stripped" });
  });

  it("never reports a present coordinate that cannot be placed on a map", () => {
    fc.assert(
      fc.property(maybeNumber, maybeNumber, (lat, lng) => {
        const coords = classifyCoords(lat, lng);
        if (coords.kind !== "present") return;
        expect(Number.isFinite(coords.lat) && Math.abs(coords.lat) <= 90).toBe(true);
        expect(Number.isFinite(coords.lng) && Math.abs(coords.lng) <= 180).toBe(true);
      }),
    );
  });
});
