import { afterEach, describe, expect, it, vi } from "vitest";
import { TripUrls } from "./open-trip";

// A trip's photo URLs are let go together when the trip is left. Work that outlives the screen,
// such as a photo import finishing after the user went back to the list, must not make URLs that
// nothing would let go again.

afterEach(() => { vi.restoreAllMocks(); });

describe("TripUrls", () => {
  it("lets go of every URL it made when the trip is left", () => {
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const urls = new TripUrls();
    const made = [urls.make(new Blob(["a"])), urls.make(new Blob(["b"]))];

    urls.revokeAll();

    expect(revoked.mock.calls.map(([u]) => u).sort()).toEqual([...made].sort());
  });

  it("lets go at once of a URL made after the trip was left", () => {
    const urls = new TripUrls();
    urls.revokeAll();
    const revoked = vi.spyOn(URL, "revokeObjectURL");

    const late = urls.make(new Blob(["late"]));

    expect(revoked).toHaveBeenCalledWith(late);
  });
});
