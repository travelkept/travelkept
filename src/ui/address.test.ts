import { describe, expect, it } from "vitest";
import { tripInAddress, withTrip } from "./address";

// spec/features/trips.md, "Several trips": "The address follows the open trip (?trip=<id>, beside
// any other part of the address)".
describe("withTrip", () => {
  it("adds the trip to an address with no query", () => {
    expect(withTrip("", "kyoto")).toBe("?trip=kyoto");
  });

  it("keeps a bare switch as it was written", () => {
    expect(withTrip("?update-ready", "kyoto")).toBe("?update-ready&trip=kyoto");
  });

  it("replaces the trip already named", () => {
    expect(withTrip("?trip=osaka&demo", "kyoto")).toBe("?demo&trip=kyoto");
  });

  it("removes the trip, leaving the rest", () => {
    expect(withTrip("?update-ready&trip=kyoto", undefined)).toBe("?update-ready");
    expect(withTrip("?trip=kyoto", undefined)).toBe("");
  });

  it("gives back an id the address can carry and tripInAddress reads", () => {
    const id = "a b&c";

    expect(tripInAddress(withTrip("?x=1", id))).toBe(id);
  });
});
