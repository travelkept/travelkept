import { describe, expect, it } from "vitest";
import { editLog, type Log, type LogId, type Place, type PlaceId, type TripContents, type TripId, type Zone } from "../domain";
import { draftPlace, hasChanges, logEditOf, pickedChoice, startDraft, timeIsSet, withCandidate, withPlace, withRenameApplied, withRenameOpen, withTimeInputs } from "./edit-draft";

// What the edit form holds until Save (spec/features/timeline.md, "Editing a log"). How a saved
// edit changes the trip is tested in the domain; what a user sees is in tests/e2e/both-edit-log.spec.ts.

const zone: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip" as TripId;
const temple: Place = { id: "temple" as PlaceId, tripId, lat: 25.0333, lng: 121.5, name: "Temple", source: "search" };
const log: Log = { id: "morning" as LogId, tripId, time: { instant: Date.UTC(2026, 9, 1, 2), zone, zoneSource: "metadata" }, createdAt: 0, placeId: temple.id };
const other: Log = { ...log, id: "note" as LogId };
const contents: TripContents = { trip: { id: tripId, name: "Taipei", homeZone: zone }, places: [temple], logs: [log, other], photos: [] };

describe("the draft's time", () => {
  it("follows the log until the inputs differ from what it has", () => {
    const draft = startDraft(log);
    expect(draft).toMatchObject({ date: "2026-10-01", time: "10:00", timeMode: "kept" });
    expect(withTimeInputs(draft, log, "2026-10-01", "09:30").timeMode).toBe("user");
    expect(withTimeInputs(withTimeInputs(draft, log, "2026-10-01", "09:30"), log, "2026-10-01", "10:00").timeMode).toBe("kept");
  });

  it("is set by the user once typed, or when the log already had it set", () => {
    expect(timeIsSet(startDraft(log), log)).toBe(false);
    expect(timeIsSet(startDraft(log), { ...log, timeSetByUser: true })).toBe(true);
    expect(timeIsSet({ ...startDraft(log), timeMode: "photos" }, { ...log, timeSetByUser: true })).toBe(false);
  });

  it("makes no edit while the date or time is incomplete", () => {
    expect(logEditOf(withTimeInputs(startDraft(log), log, "", "09:30"), log)).toBeUndefined();
    expect(logEditOf(withTimeInputs(startDraft(log), log, "2026-10-01", "09:30"), log)?.time).toEqual({
      kind: "user",
      // The log's zone source is kept: the user chose the time, not the zone.
      time: { instant: Date.UTC(2026, 9, 1, 1, 30), zone, zoneSource: "metadata" },
    });
  });
});

describe("the draft's place", () => {
  it("names the place the log will be at, by coordinates while it has no name", () => {
    expect(draftPlace(startDraft(log), log, contents)).toMatchObject({ name: "Temple", own: "Temple", id: temple.id, logs: 2 });
    const point = withPlace(startDraft(log), { kind: "point", lat: 25.1, lng: 121.6 });
    expect(draftPlace(point, log, contents)).toMatchObject({ name: "25.100, 121.600", own: undefined, id: undefined, logs: 1 });
    expect(draftPlace({ ...point, placeName: { name: "Night market" } }, log, contents)).toMatchObject({ name: "Night market", own: "Night market" });
  });

  it("drops a rename when another place is chosen", () => {
    const renamed = { ...startDraft(log), placeName: { name: "Grand" } };
    expect(withPlace(renamed, { kind: "existing", id: temple.id }).placeName).toBeUndefined();
  });

  it("counts the log itself when it moves to a place with others", () => {
    // Two logs at the temple, and a note with no place that moves there.
    const evening: Log = { ...log, id: "evening" as LogId };
    const note: Log = { id: "note" as LogId, tripId, time: log.time, createdAt: 0 };
    const three: TripContents = { ...contents, logs: [log, evening, note] };
    const moved = withPlace(startDraft(note), { kind: "existing", id: temple.id });
    expect(draftPlace(moved, note, three).logs).toBe(3);
  });

  it("takes a point within a few meters of a place that has a log as that place", () => {
    expect(pickedChoice(contents, { kind: "point", lat: temple.lat + 0.00005, lng: temple.lng })).toEqual({ kind: "existing", id: temple.id });
    expect(pickedChoice(contents, { kind: "point", lat: 25.1, lng: 121.6 })).toEqual({ kind: "point", lat: 25.1, lng: 121.6 });
    expect(pickedChoice(contents, { kind: "place", id: temple.id })).toEqual({ kind: "existing", id: temple.id });
  });
});

describe("whether the form has changes", () => {
  it("has none as it opens, or once edited back to what the log has", () => {
    expect(hasChanges(startDraft(log), log)).toBe(false);
    const typed = withTimeInputs(startDraft(log), log, "2026-10-01", "09:30");
    expect(hasChanges(typed, log)).toBe(true);
    expect(hasChanges(withTimeInputs(typed, log, "2026-10-01", "10:00"), log)).toBe(false);
  });

  it("has changes for a new description, place, rename, move or photo still being read", () => {
    const start = startDraft(log);
    expect(hasChanges({ ...start, description: "Quiet" }, log)).toBe(true);
    expect(hasChanges(withPlace(start, { kind: "point", lat: 25.1, lng: 121.6 }), log)).toBe(true);
    expect(hasChanges({ ...start, placeName: { name: "Grand" } }, log)).toBe(true);
    expect(hasChanges({ ...start, moves: [{ photoIds: [], to: { kind: "new" } }] }, log)).toBe(true);
    expect(hasChanges({ ...start, reading: 1 }, log)).toBe(true);
  });
});

// "Editing a log", "Title": "An empty or blank title is no title, and a title is kept as typed
// otherwise, spaces at its ends aside." What a user sees is in tests/e2e/both-log-title.spec.ts.
describe("the draft's title", () => {
  const titled: Log = { ...log, title: "捷運上" };
  const titledTrip: TripContents = { ...contents, logs: [titled, other] };
  /** The log after saving `draft`'s edit to `trip`. */
  function savedFrom(draft: ReturnType<typeof startDraft>, from: Log, trip: TripContents): Log | undefined {
    const edit = logEditOf(draft, from);
    if (!edit) throw new Error("expected an edit");
    const after = editLog(trip, edit, { newPlace: () => "new-place" as PlaceId, newLog: () => "new-log" as LogId }, 1_000);
    return after.logs.find((l) => l.id === from.id);
  }

  it("is unchanged on an untouched form whose saved title has spaces at its ends, as a hand-edited file can have", () => {
    const spaced: Log = { ...log, title: "  捷運上 " };
    expect(hasChanges(startDraft(spaced), spaced)).toBe(false);
  });

  it("starts from the log's own title, or empty for a log without one", () => {
    expect(startDraft(titled).title).toBe("捷運上");
    expect(startDraft(log).title).toBe("");
  });

  it("has changes once a title is typed, or the title is changed or cleared", () => {
    expect(hasChanges({ ...startDraft(log), title: "Night walk" }, log)).toBe(true);
    expect(hasChanges({ ...startDraft(titled), title: "捷運" }, titled)).toBe(true);
    expect(hasChanges({ ...startDraft(titled), title: "" }, titled)).toBe(true);
  });

  it("has none for a title of spaces only on a log without one", () => {
    expect(hasChanges({ ...startDraft(log), title: "   " }, log)).toBe(false);
  });

  it("has none for the same title with spaces at its ends", () => {
    expect(hasChanges({ ...startDraft(titled), title: "  捷運上 " }, titled)).toBe(false);
  });

  it("saves the title typed without spaces at its ends", () => {
    expect(savedFrom({ ...startDraft(log), title: "  Night walk " }, log, contents)?.title).toBe("Night walk");
  });

  it("saves a cleared or blank title as no title", () => {
    expect(savedFrom({ ...startDraft(titled), title: "" }, titled, titledTrip)).not.toHaveProperty("title");
    expect(savedFrom({ ...startDraft(titled), title: "  " }, titled, titledTrip)).not.toHaveProperty("title");
  });

  it("keeps the log's title when only something else changed", () => {
    expect(savedFrom({ ...startDraft(titled), description: "Red line" }, titled, titledTrip)?.title).toBe("捷運上");
  });
});

// "Renaming the place" and "To do" (spec/features/timeline.md, "Editing a log"): a name typed and
// not confirmed with OK is not lost to Save.
describe("a name typed for the place and not confirmed", () => {
  it("in the box is a change of the form, and Save applies it as OK would", () => {
    const draft = { ...startDraft(log), boxText: "  Longshan  " };
    expect(hasChanges(draft, log)).toBe(true);
    expect(hasChanges({ ...draft, boxText: "   " }, log)).toBe(false);
    expect(logEditOf(draft, log)?.placeName).toEqual({ name: "Longshan" });
  });

  it("in Rename's open input is applied by Save, and a blank one leaves the place unnamed", () => {
    expect(logEditOf({ ...startDraft(log), renaming: " Longshan " }, log)?.placeName).toEqual({ name: "Longshan" });
    expect(logEditOf({ ...startDraft(log), renaming: " " }, log)?.placeName).toEqual({ name: undefined });
  });

  it("is dropped with the place when another place is chosen", () => {
    const moved = withPlace({ ...startDraft(log), boxText: "Longshan", renaming: "x" }, { kind: "existing", id: temple.id });
    expect(moved).toMatchObject({ boxText: "", renaming: undefined });
  });
});

// "Help with the name": the identifier goes with a candidate's name as long as it is unchanged.
describe("a candidate's name applied with OK", () => {
  const applied = withRenameApplied(withCandidate(withRenameOpen(startDraft(log), "Temple"), { name: "Longshan", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W1" }));

  it("keeps its identifier when Rename is opened and confirmed again unchanged", () => {
    expect(withRenameApplied(withRenameOpen(applied, "Longshan")).placeName).toEqual({ name: "Longshan", providerId: "osm:W1" });
  });

  it("loses it once the name is changed", () => {
    expect(withRenameApplied({ ...withRenameOpen(applied, "Longshan"), renaming: "Longshan Temple" }).placeName).toEqual({ name: "Longshan Temple" });
  });
});
