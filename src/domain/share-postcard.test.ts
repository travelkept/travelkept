import { describe, expect, it } from "vitest";
import {
  defaultShareOptions,
  noSelection,
  postcardChoices,
  postcardPhoto,
  shareGroupCover,
  shareImageModel,
  toggleShareGroup,
  toggleShareLog,
  toggleSharePhoto,
  type GroupId,
  type KnownCities,
  type Log,
  type LogId,
  type PhotoId,
  type Place,
  type PlaceId,
  type ShareImageModel,
  type ShareOptions,
  type SharePhoto,
  type ShareSelection,
  type ShareTrip,
  type TripId,
  type Zone,
} from "./index";

// The postcard's photo (spec/features/sharing.md, "Step 2", as the PR 7 plan, "What the user sees"
// item 2, and its revisions 1 and 3 change it): with more than one photo ticked, step 2 shows a
// "Photo" row of the ticked photos; the one tapped is the postcard's photo. At first it is the first
// ticked log's cover, if that is ticked, else the first ticked photo; made only from a group's stops,
// it is the group's cover (chosen for it, else its first stop's). A chosen photo that gets unticked
// falls back to the default. The place,
// date and time over it follow the chosen photo's log. The screen is in
// tests/e2e/both-share-postcard.spec.ts.
//
// New surface, exported from src/domain/index.ts (ShareTrip with `covers` and `groups` as in
// share-groups.test.ts):
//
//   // The photos the "Photo" row offers: the ticked photos on this device, in time order.
//   function postcardChoices(trip, selection): PhotoId[]
//   // The postcard's photo: `chosen` while it is ticked and here, else the default.
//   function postcardPhoto(trip, selection, chosen?: PhotoId): PhotoId | undefined
//   interface ShareOptions { ...; postcardPhoto?: PhotoId }   // the photo tapped in the row, if any
//   // shareImageModel(trip, selection, "postcard", options, known) draws postcardPhoto(trip,
//   // selection, options.postcardPhoto), with the place, date and time of that photo's log.

const tripId = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const place = (id: string, lat: number, lng: number, name: string): Place => ({ id: id as PlaceId, tripId, lat, lng, source: "search", name });
const station = place("station", 34.9858, 135.7588, "Kyoto Station");
const castle = place("castle", 34.6873, 135.5262, "Osaka Castle");

const log = (id: string, utc: number, extra: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: { instant: utc, zone: tokyo, zoneSource: "metadata" }, createdAt: utc, ...extra });
const photo = (id: string, logId: string, utc: number, onDevice = true): SharePhoto => ({ id: id as PhotoId, logId: logId as LogId, time: { instant: utc, zone: tokyo, zoneSource: "metadata" }, onDevice });
const min = 60_000;
const t1 = Date.UTC(2026, 9, 22, 0, 30); // Thu 22 Oct 09:30 in Kyoto
const t2 = Date.UTC(2026, 9, 23, 3, 0); // Fri 23 Oct 12:00
const t3 = Date.UTC(2026, 9, 23, 6, 0); // Fri 23 Oct 15:00

/**
 * l1 at Kyoto Station: s1, then s2, its cover (s1 had no coordinates of its own); l2 "Castle picnic"
 * at Osaka Castle: c1, its cover, and c2; l3 a note at no place: n1, with no cover given.
 */
const trip: ShareTrip = {
  name: "Japan",
  places: [station, castle],
  logs: [log("l1", t1, { placeId: station.id }), log("l2", t2, { placeId: castle.id, title: "Castle picnic" }), log("l3", t3)],
  photos: [photo("s1", "l1", t1), photo("s2", "l1", t1 + min), photo("c1", "l2", t2), photo("c2", "l2", t2 + min), photo("n1", "l3", t3)],
  covers: new Map([
    ["l1" as LogId, "s2" as PhotoId],
    ["l2" as LogId, "c1" as PhotoId],
  ]),
};
const known: KnownCities = new Map([
  [station.id, "Kyoto"],
  [castle.id, "Osaka"],
]);
const P = (id: string) => id as PhotoId;
const pick = (...ids: string[]): ShareSelection => ids.reduce((s, id) => toggleShareLog(trip, s, id as LogId), noSelection);
const options = (extra: Partial<ShareOptions> = {}): ShareOptions => ({ ...defaultShareOptions, ...extra });
const ofRole = (m: ShareImageModel, role: string) => m.texts.filter((t) => t.role === role).map((t) => t.text);

describe("the photos a postcard can be made of", () => {
  it("are the ticked photos, in time order", () => {
    expect(postcardChoices(trip, pick("l2", "l1"))).toEqual(["s1", "s2", "c1", "c2"]);
    expect(postcardChoices(trip, toggleSharePhoto(trip, pick("l1"), P("s1")))).toEqual(["s2"]);
  });

  it("leave out a photo that is not on this device", () => {
    const away: ShareTrip = { ...trip, photos: [...trip.photos, photo("cx", "l2", t2 + 2 * min, false)] };
    expect(postcardChoices(away, toggleShareLog(away, noSelection, "l2" as LogId))).toEqual(["c1", "c2"]);
  });
});

describe("the postcard's photo at first", () => {
  it("is the first ticked log's cover", () => {
    expect(postcardPhoto(trip, pick("l1"))).toBe("s2");
    expect(postcardPhoto(trip, pick("l2", "l1"))).toBe("s2");
  });

  it("is the first ticked photo when the first ticked log's cover is not ticked", () => {
    expect(postcardPhoto(trip, toggleSharePhoto(trip, pick("l1", "l2"), P("s2")))).toBe("s1");
  });

  it("is the first ticked photo when the first ticked log has no cover given", () => {
    expect(postcardPhoto(trip, pick("l3"))).toBe("n1");
  });

  it("is the first ticked photo of a later log when the first ticked log has none", () => {
    const note: ShareTrip = { ...trip, logs: [log("l0", t1 - 60 * min), ...trip.logs] };
    const s = ["l0", "l2"].reduce((sel, id) => toggleShareLog(note, sel, id as LogId), noSelection);
    expect(postcardPhoto(note, s)).toBe("c1");
  });

  it("is none with no photo ticked", () => {
    expect(postcardPhoto(trip, noSelection)).toBeUndefined();
  });
});

// Revision 3: made only from a group's stops, the postcard starts on the group's cover, through the
// same function as the group's route tile.
describe("the postcard's photo for a group's stops only", () => {
  const palace = "palace" as GroupId;
  const grouped: ShareTrip = {
    ...trip,
    groups: [{ id: palace, name: "Castle grounds", logIds: ["l2" as LogId, "l3" as LogId] }],
    // l2's cover is its second photo, so the group's cover (none chosen: its first stop's) is c2, not the first ticked photo c1. These tests pin the
    // postcard to the group-cover function, so it follows when that function changes.
    covers: new Map([
      ["l1" as LogId, "s2" as PhotoId],
      ["l2" as LogId, "c2" as PhotoId],
      ["l3" as LogId, "n1" as PhotoId],
    ]),
  };

  it("is the group's cover when the whole group is ticked", () => {
    const s = toggleShareGroup(grouped, noSelection, palace);
    expect(postcardPhoto(grouped, s)).toBe(shareGroupCover(grouped, palace));
  });

  it("is the group's cover when some of its stops are ticked and its cover is among them", () => {
    const s = toggleShareLog(grouped, noSelection, "l2" as LogId);
    expect(postcardPhoto(grouped, s)).toBe(shareGroupCover(grouped, palace));
  });

  it("follows the usual rule once a log outside the group is ticked too", () => {
    const s = toggleShareLog(grouped, toggleShareGroup(grouped, noSelection, palace), "l1" as LogId);
    expect(postcardPhoto(grouped, s)).toBe("s2");
  });
});

// The first stop has no photo here, so the group's cover comes from the next one, and the usual rule
// (the first ticked log's cover, else the first ticked photo) would pick another.
describe("the postcard of a group whose first stop has no photo here", () => {
  const palace = "palace" as GroupId;
  const bare: ShareTrip = {
    ...trip,
    logs: [log("g1", t1), log("g2", t2)],
    photos: [photo("away", "g1", t1, false), photo("first", "g2", t2), photo("covering", "g2", t2 + min)],
    covers: new Map([
      ["g1" as LogId, "away" as PhotoId],
      ["g2" as LogId, "covering" as PhotoId],
    ]),
    groups: [{ id: palace, name: "Grounds", logIds: ["g1" as LogId, "g2" as LogId] }],
  };

  it("takes the group's cover from its next stop", () => {
    expect(shareGroupCover(bare, palace)).toBe("covering");
    expect(postcardPhoto(bare, toggleShareGroup(bare, noSelection, palace))).toBe("covering");
  });
});

describe("the photo chosen for the postcard", () => {
  it("is the one tapped", () => {
    expect(postcardPhoto(trip, pick("l1", "l2"), P("c2"))).toBe("c2");
  });

  it("falls back to the default once it is unticked", () => {
    const s = toggleSharePhoto(trip, pick("l1", "l2"), P("c2"));
    expect(postcardPhoto(trip, s, P("c2"))).toBe("s2");
  });

  it("falls back to the default when it is not on this device", () => {
    const away: ShareTrip = { ...trip, photos: [...trip.photos, photo("cx", "l2", t2 + 2 * min, false)] };
    expect(postcardPhoto(away, toggleShareLog(away, noSelection, "l2" as LogId), P("cx"))).toBe("c1");
  });

  it("is the photo the image draws, and still one image", () => {
    const model = shareImageModel(trip, pick("l1", "l2"), "postcard", options({ postcardPhoto: P("c2") }), known, { kind: "drawn" });
    expect(model.photos.map((p) => p.id)).toEqual(["c2"]);
  });
});

// Revision 1: place, date and time follow the chosen photo's log; time shown when one log is ticked.
describe("the words over the postcard", () => {
  it("are the chosen photo's log's place and date", () => {
    const first = shareImageModel(trip, pick("l1", "l2"), "postcard", options({ place: "exact" }), known, { kind: "drawn" });
    expect(ofRole(first, "place")).toEqual(["Kyoto Station"]);
    expect(ofRole(first, "date").join(" ")).toContain("22 Oct");

    const chosen = shareImageModel(trip, pick("l1", "l2"), "postcard", options({ place: "exact", postcardPhoto: P("c1") }), known, { kind: "drawn" });
    expect(ofRole(chosen, "place")).toEqual(["Castle picnic"]);
    expect(ofRole(chosen, "date").join(" ")).toContain("23 Oct");
    expect(chosen.texts.map((t) => t.text).join("\n")).not.toContain("Kyoto Station");
  });

  it("follow the chosen photo's log in city mode too", () => {
    const chosen = shareImageModel(trip, pick("l1", "l2"), "postcard", options({ place: "city", postcardPhoto: P("c1") }), known, { kind: "drawn" });
    expect(ofRole(chosen, "place")).toEqual(["Osaka"]);
  });

  it("show the time of the one log ticked, and none for two", () => {
    expect(ofRole(shareImageModel(trip, pick("l2"), "postcard", options({ postcardPhoto: P("c2") }), known, { kind: "drawn" }), "time").join(" ")).toMatch(/\b12:00\b/);
    expect(shareImageModel(trip, pick("l1", "l2"), "postcard", options({ postcardPhoto: P("c2") }), known, { kind: "drawn" }).texts.map((t) => t.text).join("\n")).not.toMatch(/\d:\d\d/);
  });
});
