import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LocalTime, LogId, Photo, PhotoId, TripId } from "../domain";
import { coverIndex, coversFirst, photosByLog, type ShownPhoto } from "./shown-photos";

// Counts and times on screen come from the trip's photo records, whether or not a copy loaded
// (spec/features/photo-import.md, "After import"); a cover is one that can be seen.

const zone = { kind: "offset", minutes: 540 } as const;
const at = (minute: number): LocalTime => ({ instant: minute * 60_000, zone, zoneSource: "metadata" });
const logId = "log-1" as LogId;
function record(id: string, minute: number, coords: Photo["coords"] = { kind: "present", lat: 0, lng: 0 }): Photo {
  return { id: id as PhotoId, tripId: "trip-1" as TripId, logId, contentHash: id, time: at(minute), timeSource: "metadata", coords };
}
const shown = (url: string | undefined, coords: ShownPhoto["coords"], loading = false): ShownPhoto => ({ id: "p" as PhotoId, url, loading, time: at(0), timeSource: "metadata", coords });
const loadingPhoto = (coords: ShownPhoto["coords"]) => shown(undefined, coords, true);
const none: ReadonlySet<PhotoId> = new Set();

describe("photosByLog", () => {
  it("keeps a photo whose copy did not load, in time order", () => {
    const byLog = photosByLog([record("b", 20), record("a", 10)], { ["a" as PhotoId]: "blob:a" }, none);
    expect(byLog[logId]?.map((p) => [p.url, p.time.instant])).toEqual([["blob:a", at(10).instant], [undefined, at(20).instant]]);
  });

  // spec/features/timeline.md, "Photos at both sizes": a photo still loading holds its place and is
  // told apart from one whose copy did not load, which says "Photo not loaded".
  it("marks the photos still loading, and only those", () => {
    const byLog = photosByLog([record("a", 10), record("b", 20), record("c", 30)], { ["a" as PhotoId]: "blob:a" }, new Set(["b" as PhotoId]));
    expect(byLog[logId]?.map((p) => [p.id, p.url, p.loading])).toEqual([["a", "blob:a", false], ["b", undefined, true], ["c", undefined, false]]);
  });
});

describe("coverIndex", () => {
  it("is the earliest photo placed from its own coordinates", () => {
    expect(coverIndex([shown("blob:a", "absent"), shown("blob:b", "present")])).toBe(1);
  });

  it("passes over a photo whose copy did not load while another did", () => {
    expect(coverIndex([shown(undefined, "present"), shown("blob:b", "absent"), shown("blob:c", "present")])).toBe(2);
    expect(coverIndex([shown(undefined, "present"), shown("blob:b", "absent")])).toBe(1);
  });

  it("is the earliest placed photo when no copy loaded", () => {
    expect(coverIndex([shown(undefined, "absent"), shown(undefined, "present")])).toBe(1);
  });

  // spec/features/photo-import.md, "Marks in the timeline": a photo still loading counts as
  // loaded, so the cover does not change while a trip's photos fill in.
  it("counts a photo still loading as loaded", () => {
    expect(coverIndex([loadingPhoto("present"), shown("blob:b", "present")])).toBe(0);
    expect(coverIndex([shown("blob:a", "absent"), loadingPhoto("present")])).toBe(1);
    expect(coverIndex([shown(undefined, "present"), loadingPhoto("absent"), shown("blob:c", "absent")])).toBe(1);
  });

  it("is the earliest placed photo while every photo is still loading", () => {
    expect(coverIndex([loadingPhoto("absent"), loadingPhoto("present"), loadingPhoto("present")])).toBe(1);
  });

  it("gives way to the next photo when the cover's copy turns out missing", () => {
    expect(coverIndex([loadingPhoto("present"), loadingPhoto("present")])).toBe(0);
    expect(coverIndex([shown(undefined, "present"), loadingPhoto("present")])).toBe(1);
    expect(coverIndex([shown(undefined, "present"), shown("blob:b", "present")])).toBe(1);
  });

  it("chooses the same cover while photos load as once they all loaded", () => {
    const kinds = fc.array(fc.record({ coords: fc.constantFrom<ShownPhoto["coords"]>("present", "absent"), loading: fc.boolean() }), { minLength: 1, maxLength: 8 });
    fc.assert(
      fc.property(kinds, (photos) => {
        const now = photos.map((p, i) => (p.loading ? loadingPhoto(p.coords) : shown(`blob:${String(i)}`, p.coords)));
        const loaded = photos.map((p, i) => shown(`blob:${String(i)}`, p.coords));
        expect(coverIndex(now)).toBe(coverIndex(loaded));
      }),
    );
  });
});

describe("coversFirst", () => {
  // spec/features/timeline.md, "Photos at both sizes": the covers of the logs, then the rest.
  it("reads every log's cover before any log's other photos, in the logs' order", () => {
    const photo = (id: string, coords: ShownPhoto["coords"] = "present"): ShownPhoto => ({ ...shown(undefined, coords, true), id: id as PhotoId });
    const logs = [[photo("a1"), photo("a2")], [photo("b1", "absent"), photo("b2"), photo("b3")], [photo("c1")]];
    const order = coversFirst(logs);
    expect(order.slice(0, 3)).toEqual(["a1", "b2", "c1"]);
    expect(new Set(order.slice(3))).toEqual(new Set(["a1", "a2", "b1", "b2", "b3", "c1"]));
  });
});

// spec/features/photo-import.md, "Marks in the timeline": the cover is "the photo the user chose as
// the log's cover while it is in the log"; "A chosen cover still loading keeps its place too. One
// whose copy fails to load gives way to the earliest photo as above and stays chosen".
describe("coverIndex with a cover the user chose", () => {
  const named = (id: string, url: string | undefined, coords: ShownPhoto["coords"], loading = false): ShownPhoto => ({ ...shown(url, coords, loading), id: id as PhotoId });
  const chosen = "c" as PhotoId;

  it("is the chosen photo once its copy loaded, over the rule's", () => {
    expect(coverIndex([named("a", "blob:a", "present"), named("b", "blob:b", "present"), named("c", "blob:c", "absent")], chosen)).toBe(2);
  });

  it("is the chosen photo while its copy is still loading", () => {
    expect(coverIndex([named("a", "blob:a", "present"), named("c", undefined, "absent", true)], chosen)).toBe(1);
    expect(coverIndex([named("a", undefined, "present", true), named("c", undefined, "absent", true)], chosen)).toBe(1);
  });

  it("gives way to the rule when the chosen photo's copy did not load", () => {
    expect(coverIndex([named("a", "blob:a", "absent"), named("b", "blob:b", "present"), named("c", undefined, "present")], chosen)).toBe(1);
  });

  it("follows the rule when the chosen photo is not among the log's photos", () => {
    expect(coverIndex([named("a", "blob:a", "absent"), named("b", "blob:b", "present")], chosen)).toBe(1);
  });

  it("follows the rule with no chosen cover", () => {
    expect(coverIndex([named("a", "blob:a", "absent"), named("c", "blob:c", "present")], undefined)).toBe(1);
  });

  // "a photo still loading counts as loaded, so the cover does not change while a trip's photos fill in".
  it("chooses the same cover while photos load as once they all loaded", () => {
    const kinds = fc.array(fc.record({ coords: fc.constantFrom<ShownPhoto["coords"]>("present", "absent"), loading: fc.boolean() }), { minLength: 1, maxLength: 8 });
    fc.assert(
      fc.property(kinds, fc.nat(9), (photos, pick) => {
        const chosenId = `p${String(pick)}` as PhotoId;
        const now = photos.map((p, i) => named(`p${String(i)}`, p.loading ? undefined : `blob:${String(i)}`, p.coords, p.loading));
        const loaded = photos.map((p, i) => named(`p${String(i)}`, `blob:${String(i)}`, p.coords));
        expect(coverIndex(now, chosenId)).toBe(coverIndex(loaded, chosenId));
      }),
    );
  });
});
