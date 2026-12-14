import { describe, expect, it } from "vitest";
import type { LocalTime, LogId, Photo, PhotoId, TripId } from "../domain";
import { coverIndex, photosByLog, type ShownPhoto } from "./shown-photos";

// Counts and times on screen come from the trip's photo records, whether or not a copy loaded
// (spec/features/photo-import.md, "After import"); a cover is one that can be seen.

const zone = { kind: "offset", minutes: 540 } as const;
const at = (minute: number): LocalTime => ({ instant: minute * 60_000, zone, zoneSource: "metadata" });
const logId = "log-1" as LogId;
function record(id: string, minute: number, coords: Photo["coords"] = { kind: "present", lat: 0, lng: 0 }): Photo {
  return { id: id as PhotoId, tripId: "trip-1" as TripId, logId, contentHash: id, time: at(minute), timeSource: "metadata", coords };
}
const shown = (url: string | undefined, coords: ShownPhoto["coords"]): ShownPhoto => ({ id: "p" as PhotoId, url, time: at(0), timeSource: "metadata", coords });

describe("photosByLog", () => {
  it("keeps a photo whose copy did not load, in time order", () => {
    const byLog = photosByLog([record("b", 20), record("a", 10)], { ["a" as PhotoId]: "blob:a" });
    expect(byLog[logId]?.map((p) => [p.url, p.time.instant])).toEqual([["blob:a", at(10).instant], [undefined, at(20).instant]]);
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
});
