import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  groupState,
  noSelection,
  postcardPhoto,
  selectAllToShare,
  shareCounts,
  shareGroupCover,
  shareGroupMosaic,
  sharePickList,
  toggleShareGroup,
  toggleShareLog,
  toggleSharePhoto,
  type GroupId,
  type LocalTime,
  type Log,
  type LogId,
  type PhotoId,
  type ShareSelection,
  type ShareTrip,
  type TripId,
} from "./index";

// Groups in step 1 of sharing a trip as an image (spec/features/sharing.md, "Step 1", as the PR 7
// plan and its revisions 1 to 3 change it; spec/concepts.md, "Group"). A group is one block in the
// pick list: its mosaic (the timeline's rule, spec/features/timeline.md, "A group in the timeline"),
// its name and count of stops, a checkbox that ticks or unticks all its stops with their photos,
// shown "−" when some but not all stops are ticked, and a chevron that opens it to its stops. The
// screens are in tests/e2e/both-share-groups.spec.ts and one-share-groups.spec.ts.
//
// New surface, exported from src/domain/index.ts:
//
//   // A group as the share dialog takes it: from `groupsWithStops` (src/domain/groups.ts), so its
//   // stops are the logs in its span, in time order, and it has at least two.
//   interface ShareGroup { id: GroupId; name: string; logIds: readonly LogId[] }
//   interface ShareTrip {
//     ...as before (name, places, logs, photos);
//     groups?: readonly ShareGroup[];             // absent: none
//     // Each log's cover (the timeline's cover rule, `coverIndex` in src/ui/shown-photos.ts),
//     // absent for a log with no photos.
//     covers?: ReadonlyMap<LogId, PhotoId>;
//   }
//   // "all" when every stop is ticked (its photos don't matter), "none" when no stop is, else "some".
//   function groupState(trip, selection, groupId: GroupId): "none" | "some" | "all"
//   // From "none" or "some": every stop ticked with all its photos that can be ticked. From "all":
//   // every stop unticked with its photos. Logs outside the group are left as they were.
//   function toggleShareGroup(trip, selection, groupId: GroupId): ShareSelection
//   // The block's mosaic: up to four photos, the covers of its stops spread evenly from the first
//   // stop with a photo to the last, as the timeline's card picks them. A stop's cover is its log's
//   // cover when that is on this device, else its first photo that is; a stop with none is skipped.
//   function shareGroupMosaic(trip, groupId: GroupId): PhotoId[]
//   // Revision 3: the group's cover, the one function every use goes through (a whole group's route
//   // tile, a postcard made only from a group's stops): the group's `cover`, chosen or not, when it
//   // is a stop's photo here; else its first stop's cover.
//   function shareGroupCover(trip, groupId: GroupId): PhotoId | undefined
//   // sharePickList(trip, isHidden) as before; a hidden log leaves its group's stops, and a group
//   // left with fewer than two stops is not in the list (its logs show as plain logs).

const tripId = "trip-1" as TripId;
const plus8 = { kind: "offset", minutes: 480 } as const;
const at = (minutes: number): LocalTime => ({ instant: Date.UTC(2026, 11, 5, 1, 0) + minutes * 60_000, zone: plus8, zoneSource: "metadata" });
const log = (id: string, minutes: number): Log => ({ id: id as LogId, tripId, time: at(minutes), createdAt: 0 });
const photo = (id: string, logId: string, minutes: number, onDevice = true) => ({ id: id as PhotoId, logId: logId as LogId, time: at(minutes), onDevice });
const L = (id: string) => id as LogId;
const P = (id: string) => id as PhotoId;
const palace = "palace" as GroupId;

/**
 * o1 before the group; the group 故宫博物院 over g1 to g7; o2 after it.
 * - g1: two photos, its cover the second;
 * - g3: no photos;
 * - g5: a first photo with no copy here (its cover) and a second that is here;
 * - every other stop: one photo.
 */
const trip: ShareTrip = {
  name: "Beijing",
  places: [],
  logs: [log("o1", 0), log("g1", 30), log("g2", 45), log("g3", 60), log("g4", 75), log("g5", 90), log("g6", 105), log("g7", 120), log("o2", 300)],
  photos: [
    photo("o1a", "o1", 0),
    photo("g1a", "g1", 30),
    photo("g1b", "g1", 31),
    photo("g2a", "g2", 45),
    photo("g4a", "g4", 75),
    photo("g5x", "g5", 90, false),
    photo("g5a", "g5", 91),
    photo("g6a", "g6", 105),
    photo("g7a", "g7", 120),
    photo("o2a", "o2", 300),
  ],
  groups: [{ id: palace, name: "故宫博物院", logIds: ["g1", "g2", "g3", "g4", "g5", "g6", "g7"].map(L) }],
  covers: new Map([
    [L("o1"), P("o1a")],
    [L("g1"), P("g1b")],
    [L("g2"), P("g2a")],
    [L("g4"), P("g4a")],
    [L("g5"), P("g5x")],
    [L("g6"), P("g6a")],
    [L("g7"), P("g7a")],
    [L("o2"), P("o2a")],
  ]),
};
const stops = ["g1", "g2", "g3", "g4", "g5", "g6", "g7"];
const stopPhotosHere = ["g1a", "g1b", "g2a", "g4a", "g5a", "g6a", "g7a"];

const ticked = (s: ShareSelection) => ({ logs: [...s.logs].sort(), photos: [...s.photos].sort() });
const pickLogs = (...ids: string[]) => ids.reduce((s, id) => toggleShareLog(trip, s, L(id)), noSelection);

describe("a group's checkbox", () => {
  it("is empty while none of its stops is ticked", () => {
    expect(groupState(trip, noSelection, palace)).toBe("none");
    expect(groupState(trip, pickLogs("o1", "o2"), palace)).toBe("none");
  });

  it("ticks every stop with all its photos that are here when tapped empty", () => {
    expect(ticked(toggleShareGroup(trip, noSelection, palace))).toEqual({ logs: [...stops].sort(), photos: [...stopPhotosHere].sort() });
  });

  it("is ticked once every stop is", () => {
    expect(groupState(trip, toggleShareGroup(trip, noSelection, palace), palace)).toBe("all");
  });

  it("unticks every stop and its photos when tapped ticked", () => {
    const all = toggleShareGroup(trip, noSelection, palace);
    expect(ticked(toggleShareGroup(trip, all, palace))).toEqual({ logs: [], photos: [] });
  });

  it("shows − while some but not all of its stops are ticked", () => {
    expect(groupState(trip, pickLogs("g4"), palace)).toBe("some");
    expect(groupState(trip, pickLogs("g1", "g2", "g3", "g4", "g5", "g6"), palace)).toBe("some");
  });

  // Revision 1: "all" when every stop is ticked; photos don't matter.
  it("stays ticked when every stop is ticked though some of their photos are not", () => {
    const all = toggleShareGroup(trip, noSelection, palace);
    const oneLess = toggleSharePhoto(trip, all, P("g1a"));
    expect(oneLess.logs.has(L("g1"))).toBe(true);
    expect(groupState(trip, oneLess, palace)).toBe("all");
    // g6 has one photo: unticking it unticks g6, so the group is partly ticked by its stops now.
    expect(groupState(trip, toggleSharePhoto(trip, oneLess, P("g6a")), palace)).toBe("some");
  });

  it("counts a stop with no photos once it is ticked", () => {
    const allButG3 = pickLogs("g1", "g2", "g4", "g5", "g6", "g7");
    expect(groupState(trip, allButG3, palace)).toBe("some");
    expect(groupState(trip, toggleShareLog(trip, allButG3, L("g3")), palace)).toBe("all");
  });

  it("ticks every stop with all its photos when tapped on −, the photos left unticked too", () => {
    const some = toggleSharePhoto(trip, pickLogs("g1", "g4"), P("g1a"));
    expect(groupState(trip, some, palace)).toBe("some");
    expect(ticked(toggleShareGroup(trip, some, palace))).toEqual({ logs: [...stops].sort(), photos: [...stopPhotosHere].sort() });
  });

  it("unticks all when tapped ticked though some photos were unticked", () => {
    const all = toggleSharePhoto(trip, toggleShareGroup(trip, noSelection, palace), P("g1a"));
    expect(groupState(trip, all, palace)).toBe("all");
    expect(ticked(toggleShareGroup(trip, all, palace))).toEqual({ logs: [], photos: [] });
  });

  it("leaves the logs outside the group as they were", () => {
    const outside = toggleSharePhoto(trip, pickLogs("o1"), P("o2a"));
    const on = toggleShareGroup(trip, outside, palace);
    expect(on.logs.has(L("o1")) && on.logs.has(L("o2"))).toBe(true);
    expect(ticked(toggleShareGroup(trip, on, palace))).toEqual(ticked(outside));
  });

  it("never ticks a photo that is not on this device", () => {
    expect(toggleShareGroup(trip, noSelection, palace).photos.has(P("g5x"))).toBe(false);
  });

  it("is counted as its stops and their photos in the count", () => {
    expect(shareCounts(trip, toggleShareGroup(trip, noSelection, palace))).toEqual({ logs: 7, photos: 7 });
  });
});

describe("Select all and Clear with groups", () => {
  it("ticks every group whole with Select all", () => {
    expect(groupState(trip, selectAllToShare(trip), palace)).toBe("all");
  });

  it("leaves every group empty with Clear", () => {
    expect(groupState(trip, noSelection, palace)).toBe("none");
  });
});

// The block's mosaic, by the timeline's rule (spec/features/timeline.md, "A group in the timeline").
describe("a group's mosaic", () => {
  it("is four covers spread from its first stop with a photo to its last, in time order", () => {
    // Six stops with a photo here (g3 has none): the 1st, 3rd, 4th and 6th, as the timeline's card picks.
    expect(shareGroupMosaic(trip, palace)).toEqual(["g1b", "g4a", "g5a", "g7a"]);
  });

  it("takes a stop's first photo here when its cover is not on this device", () => {
    expect(shareGroupMosaic(trip, palace)).toContain("g5a");
    expect(shareGroupMosaic(trip, palace)).not.toContain("g5x");
  });

  it("takes a stop's first photo when no cover is given", () => {
    expect(shareGroupMosaic({ ...trip, covers: new Map() }, palace)[0]).toBe("g1a");
  });

  it("holds as many as there are stops with photos, under four", () => {
    const two: ShareTrip = { ...trip, groups: [{ id: palace, name: "故宫博物院", logIds: [L("g2"), L("g3"), L("g4")] }] };
    expect(shareGroupMosaic(two, palace)).toEqual(["g2a", "g4a"]);
  });

  it("is empty for a group without photos", () => {
    const bare: ShareTrip = { ...trip, photos: trip.photos.filter((p) => !stops.includes(p.logId)) };
    expect(shareGroupMosaic(bare, palace)).toEqual([]);
  });
});

// Revision 3: one function for the group's cover; with none given, its first stop's cover.
describe("a group's cover", () => {
  it("is its first stop's cover", () => {
    expect(shareGroupCover(trip, palace)).toBe("g1b");
  });

  it("follows the first stop's cover when that changes", () => {
    const covers = new Map(trip.covers);
    covers.set(L("g1"), P("g1a"));
    expect(shareGroupCover({ ...trip, covers }, palace)).toBe("g1a");
  });

  it("is the first stop's first photo here when its cover is not on this device", () => {
    const fromG5: ShareTrip = { ...trip, groups: [{ id: palace, name: "故宫博物院", logIds: [L("g5"), L("g6"), L("g7")] }] };
    expect(shareGroupCover(fromG5, palace)).toBe("g5a");
  });

  it("is none for a group without photos", () => {
    const bare: ShareTrip = { ...trip, photos: trip.photos.filter((p) => !stops.includes(p.logId)) };
    expect(shareGroupCover(bare, palace)).toBeUndefined();
  });
});

// PR 6 revision 6, the seam for private items, kept: hidden items are not counted in a group.
describe("a group in the pick list", () => {
  it("is offered with its stops when nothing is hidden", () => {
    expect(sharePickList(trip).trip.groups).toEqual(trip.groups);
  });

  it("loses a hidden stop, which is not counted", () => {
    const { trip: list } = sharePickList(trip, (item) => item.id === "g3");
    expect(list.groups?.[0]?.logIds).toEqual(["g1", "g2", "g4", "g5", "g6", "g7"]);
  });

  it("is not offered when fewer than two of its stops are left, and its last stop shows as a plain log", () => {
    const small: ShareTrip = { ...trip, groups: [{ id: palace, name: "故宫博物院", logIds: [L("g1"), L("g2")] }] };
    const { trip: list } = sharePickList(small, (item) => item.id === "g2");
    expect(list.groups ?? []).toEqual([]);
    expect(list.logs.map((l) => l.id)).toContain("g1");
  });
});

// The rules hold whatever the user taps, in any order.
describe("a group's checkbox, for every sequence of taps", () => {
  type Tap = { kind: "log" | "photo" | "group" | "all" | "clear"; id: string };
  const tap: fc.Arbitrary<Tap> = fc.oneof(
    fc.record({ kind: fc.constant("log" as const), id: fc.constantFrom("o1", "o2", ...stops) }),
    fc.record({ kind: fc.constant("photo" as const), id: fc.constantFrom("o1a", "o2a", "g5x", ...stopPhotosHere) }),
    fc.record({ kind: fc.constant("group" as const), id: fc.constant("palace") }),
    fc.record({ kind: fc.constant("all" as const), id: fc.constant("") }),
    fc.record({ kind: fc.constant("clear" as const), id: fc.constant("") }),
  );
  const step = (s: ShareSelection, t: Tap): ShareSelection => {
    switch (t.kind) {
      case "log":
        return toggleShareLog(trip, s, L(t.id));
      case "photo":
        return toggleSharePhoto(trip, s, P(t.id));
      case "group":
        return toggleShareGroup(trip, s, palace);
      case "all":
        return selectAllToShare(trip);
      case "clear":
        return noSelection;
    }
  };
  const run = (taps: Tap[]) => taps.reduce(step, noSelection);

  it("reads all exactly when every stop is ticked, and none exactly when no stop is", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 30 }), (taps) => {
        const s = run(taps);
        const n = stops.filter((id) => s.logs.has(L(id))).length;
        expect(groupState(trip, s, palace)).toBe(n === stops.length ? "all" : n === 0 ? "none" : "some");
      }),
    );
  });

  it("keeps a ticked photo's log ticked and never ticks a photo that is not here", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 30 }), (taps) => {
        const s = run(taps);
        for (const id of s.photos) {
          const p = trip.photos.find((x) => x.id === id);
          expect(p?.onDevice).toBe(true);
          expect(s.logs.has(p?.logId ?? L("?"))).toBe(true);
        }
      }),
    );
  });

  it("goes from any state to all with one tap, unless it was all, and from all to none", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 20 }), (taps) => {
        const s = run(taps);
        const once = toggleShareGroup(trip, s, palace);
        if (groupState(trip, s, palace) === "all") {
          expect(groupState(trip, once, palace)).toBe("none");
        } else {
          expect(groupState(trip, once, palace)).toBe("all");
          expect(groupState(trip, toggleShareGroup(trip, once, palace), palace)).toBe("none");
        }
      }),
    );
  });
});

// sharing.md, "Step 2", "Covers": the cover the user chose for the group stands for it.
describe("a group with a chosen cover", () => {
  const chosen = (cover: string): ShareTrip => ({ ...trip, groups: trip.groups?.map((g) => ({ ...g, cover: P(cover) })) ?? [] });

  it("gives that photo as its cover, and shows it first in its mosaic, once", () => {
    const t = chosen("g4a");
    expect(shareGroupCover(t, palace)).toBe("g4a");
    const mosaic = shareGroupMosaic(t, palace);
    expect(mosaic[0]).toBe("g4a");
    expect(mosaic.filter((p) => p === "g4a")).toHaveLength(1);
    expect(mosaic).toHaveLength(4);
  });

  it("falls back to its first stop's cover when the chosen photo is not here or not in its stops", () => {
    expect(shareGroupCover(chosen("g5x"), palace)).toBe("g1b");
    expect(shareGroupCover(chosen("o1a"), palace)).toBe("g1b");
  });

  it("is the default of a postcard of its stops alone, while ticked", () => {
    const t = chosen("g4a");
    const all = toggleShareGroup(t, noSelection, palace);
    expect(postcardPhoto(t, all)).toBe("g4a");
    expect(postcardPhoto(t, toggleSharePhoto(t, all, P("g4a")))).toBe("g1b");
  });
});
