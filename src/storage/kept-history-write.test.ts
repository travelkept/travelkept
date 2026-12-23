import { describe, expect, it } from "vitest";
import type { KeptHistory, TripId } from "../domain";
import { TripStore, fakeFolder } from "./trip-store";

// spec/features/location-history.md, "The result": a failed keep leaves what was kept before as it
// was. With nothing before, a write that stops partway must not leave a file that cannot be read.
describe("TripStore.keepHistory when the first write fails", () => {
  it("leaves nothing kept, though the write left an empty file", async () => {
    const inner = fakeFolder();
    const store = new TripStore({
      ...inner,
      async write(path) {
        await inner.write(path, new Blob([]));
        throw new Error("disk full");
      },
    });
    const kept: KeptHistory = { days: [{ first: "2026-10-01", last: "2026-10-01" }], history: { stays: [], points: [] } };
    await expect(store.keepHistory("trip-1" as TripId, kept)).rejects.toThrow("disk full");
    expect(await store.keptHistory("trip-1" as TripId)).toBeUndefined();
  });
});
