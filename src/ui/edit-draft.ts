import { addedPhotoFate, logsAtPlace, placeAtPoint, placeForCandidate, type AddedFate, type Log, type LogEdit, type PhotoId, type PhotoReading, type Place, type PlaceToFind, type PlaceCandidate, type PlaceChoice, type PoiCandidate, type PlaceId, type TripContents } from "../domain";
import type { Language } from "./language";
import type { Picked } from "./map-parts";
import type { ShownPhoto } from "./shown-photos";
import { inputsAt, instantOf } from "./wall-clock-inputs";
import { wordsFor } from "./words";

/**
 * What the edit form holds until Save (spec/features/timeline.md, "Editing a log"). It lives with
 * the screen, keyed by the log, so it survives the form moving between the phone's sheet and the
 * desktop's card; Cancel is dropping it.
 */
export interface Draft {
  /** The inputs' values, read in the log's own zone. */
  date: string;
  time: string;
  /** "kept" until the inputs differ from what the log has; "photos" after "Use the first photo's time". */
  timeMode: "kept" | "photos" | "user";
  place: LogEdit["place"];
  /** A new name for the place the log will be at. */
  placeName?: LogEdit["placeName"];
  /** The text of Rename's open input, undefined while it is closed (spec/features/timeline.md, "Renaming the place"). */
  renaming: string | undefined;
  /** The candidate whose name "Nearby places" put in Rename's input, so its identifier can go with that name. */
  chosen?: { name: string; providerId: string } | undefined;
  /** What is typed in the "To do" box's "Type a name", not yet confirmed with OK. */
  boxText: string;
  /** The log's own title as typed; blank is no title. */
  title: string;
  description: string;
  moves: LogEdit["moves"];
  /** Photos marked to be removed when Save is pressed (spec/features/timeline.md, "Removing photos"). */
  removed: PhotoId[];
  /** Photos chosen to add, each once, with what Save will do with it. */
  added: AddedPhoto[];
  /** Files chosen that cannot be added, with why, for their lines. */
  rejected: RejectedFile[];
  /** How many chosen files are still being read: Save waits for them. */
  reading: number;
}

/** An added photo's fate as the form shows it: a photo chosen twice is kept once, so none is "twice". */
export type ShownFate = Exclude<AddedFate, { kind: "twice" }>;

/** A photo chosen by hand, read, with its fate worked out from the trip as saved. */
export interface AddedPhoto {
  name: string;
  reading: PhotoReading;
  /** The reduced picture that becomes the stored copy; its URL shows the new photo's tile. */
  pixels: Blob;
  url: string;
  fate: ShownFate;
}

/** A file chosen that did not become a photo, and why, worded when shown so it follows the language. */
export interface RejectedFile {
  name: string;
  why: { kind: "not-a-photo" } | { kind: "unsupported"; format: string };
}

export function startDraft(log: Log): Draft {
  return { ...inputsAt(log.time.instant, log.time.zone), timeMode: "kept", place: { kind: "kept" }, renaming: undefined, boxText: "", title: log.title ?? "", description: log.description ?? "", moves: [], removed: [], added: [], rejected: [], reading: 0 };
}

/**
 * The draft with more photos chosen. A photo chosen again, in this pick or an earlier one, is kept
 * once. Every fate is worked out again because a photo's fate depends on the others chosen with
 * it: all of another log's photos chosen together would leave it empty.
 */
export function withAdded(draft: Draft, log: Log, contents: TripContents, more: Omit<AddedPhoto, "fate">[]): Draft {
  const have = new Set(draft.added.map((a) => a.reading.contentHash));
  const fresh = more.filter((a) => !have.has(a.reading.contentHash) && have.add(a.reading.contentHash));
  const all = [...draft.added, ...fresh.map((a): AddedPhoto => ({ ...a, fate: { kind: "new" } }))];
  const fates = addedPhotoFate(contents, log.id, all.map((a) => a.reading.contentHash));
  // A photo of this log that is marked to be removed and is added again is wanted after all.
  const again = new Set(fresh.map((a) => a.reading.contentHash));
  const stillMarked = draft.removed.filter((id) => !again.has(contents.photos.find((p) => p.id === id)?.contentHash ?? ""));
  return {
    ...draft,
    removed: stillMarked,
    added: all.map((a, i) => {
      const fate = fates[i];
      if (!fate || fate.kind === "twice") throw new Error("a photo chosen twice reached the draft");
      return { ...a, fate };
    }),
  };
}

/** The stored copy's source for each photo that Save will make new, by content. */
export function pixelsToWrite(draft: Draft): Map<string, Blob> {
  return new Map(draft.added.filter((a) => a.fate.kind === "new").map((a) => [a.reading.contentHash, a.pixels]));
}

/** The draft with new date and time inputs; the time is the user's unless they show what the log has. */
export function withTimeInputs(draft: Draft, log: Log, date: string, time: string): Draft {
  const was = inputsAt(log.time.instant, log.time.zone);
  return { ...draft, date, time, timeMode: date === was.date && time === was.time ? "kept" : "user" };
}

/** The draft following the first of `photos` again, whose time the inputs then show. */
export function followingPhotos(draft: Draft, log: Log, photos: readonly ShownPhoto[]): Draft {
  const first = photos[0];
  return { ...draft, ...(first ? inputsAt(first.time.instant, log.time.zone) : {}), timeMode: "photos" };
}

/** Whether the form says the time was set by the user: until then it follows the first photo. */
export const timeIsSet = (draft: Draft, log: Log): boolean => draft.timeMode === "user" || (draft.timeMode === "kept" && log.timeSetByUser === true);

/** The draft with Rename's input open on `name`. A candidate already applied stays known, so OK on its unchanged name keeps its identifier. */
export function withRenameOpen(draft: Draft, name: string): Draft {
  const { placeName } = draft;
  const chosen = placeName?.name !== undefined && placeName.providerId !== undefined ? { name: placeName.name, providerId: placeName.providerId } : undefined;
  return { ...draft, renaming: name, chosen };
}

/** The draft with a candidate's name in Rename's input, in place of what was there. */
export const withCandidate = (draft: Draft, { name, providerId }: PoiCandidate): Draft => ({ ...draft, renaming: name, chosen: { name, providerId } });

/** What the text of Rename's open input renames the place to: a candidate's identifier goes only with its name unchanged. */
function renameOf(text: string, chosen: Draft["chosen"]): NonNullable<LogEdit["placeName"]> {
  const name = text.trim() || undefined;
  return { name, ...(chosen && chosen.name.trim() === name && { providerId: chosen.providerId }) };
}

/** The draft with Rename's open input applied and closed, as OK and Enter do. */
export function withRenameApplied(draft: Draft): Draft {
  return draft.renaming === undefined ? draft : { ...draft, placeName: renameOf(draft.renaming, draft.chosen), renaming: undefined };
}

/** The draft with another place; a rename of the place, and a name typed for it, no longer apply. */
export function withPlace(draft: Draft, place: Draft["place"]): Draft {
  return { date: draft.date, time: draft.time, timeMode: draft.timeMode, place, renaming: undefined, boxText: "", title: draft.title, description: draft.description, moves: draft.moves, removed: draft.removed, added: draft.added, rejected: draft.rejected, reading: draft.reading };
}

/**
 * Whether Cancel would lose something: the form differs from what the log has, or photos are
 * chosen or still being read. The back button asks before cancelling such a form
 * (spec/features/timeline.md, "Editing a log").
 */
export function hasChanges(draft: Draft, log: Log): boolean {
  const start = startDraft(log);
  return (
    draft.date !== start.date ||
    draft.time !== start.time ||
    draft.timeMode !== "kept" ||
    draft.place.kind !== "kept" ||
    draft.placeName !== undefined ||
    draft.boxText.trim() !== "" ||
    draft.title.trim() !== start.title.trim() ||
    draft.description !== start.description ||
    draft.moves.length > 0 ||
    draft.removed.length > 0 ||
    draft.added.length > 0 ||
    draft.reading > 0
  );
}

/** The photos still in the log once the draft's moves are made, those marked to be removed included. */
export const photosKept = (photos: readonly ShownPhoto[], draft: Draft): ShownPhoto[] => {
  const moved = new Set<PhotoId>(draft.moves.flatMap((m) => m.photoIds));
  return photos.filter((p) => !moved.has(p.id));
};

/** The photos the log will have of its own: kept, and not marked to be removed. */
export const photosLeft = (photos: readonly ShownPhoto[], draft: Draft): ShownPhoto[] => photosKept(photos, draft).filter((p) => !draft.removed.includes(p.id));

/** The draft with a photo marked to be removed, or with the mark taken off. */
export const withRemoval = (draft: Draft, id: PhotoId, removed: boolean): Draft => ({
  ...draft,
  removed: removed ? (draft.removed.includes(id) ? draft.removed : [...draft.removed, id]) : draft.removed.filter((r) => r !== id),
});

/** The edit Save applies, or undefined while the date or time is incomplete. */
export function logEditOf(draft: Draft, log: Log): LogEdit | undefined {
  let time: LogEdit["time"];
  if (draft.timeMode === "user") {
    const instant = instantOf(draft.date, draft.time, log.time.zone);
    if (instant === undefined) return undefined;
    time = { kind: "user", time: { instant, zone: log.time.zone, zoneSource: log.time.zoneSource } };
  } else time = { kind: draft.timeMode };
  // A name typed and not confirmed with OK is applied as OK would.
  const placeName = draft.renaming !== undefined ? renameOf(draft.renaming, draft.chosen) : draft.boxText.trim() !== "" ? { name: draft.boxText.trim() } : draft.placeName;
  return { logId: log.id, time, place: draft.place, ...(placeName && { placeName }), title: draft.title, description: draft.description, moves: draft.moves, ...(draft.removed.length > 0 && { remove: draft.removed }), add: draft.added.filter((a) => a.fate.kind !== "refused").map((a) => a.reading) };
}

/** The place the log will be at once the draft is saved, as the form names it. */
export interface DraftPlace {
  /** The place's name, or its coordinates while it has none; undefined for no place. */
  name: string | undefined;
  /** The name alone, without the coordinates an unnamed place shows in its place. */
  own: string | undefined;
  /** The place the draft keeps or chooses, when it is one the trip has. */
  id: PlaceId | undefined;
  /** How many logs a rename would rename, this one included. */
  logs: number;
  /** Where the place is on the map; undefined for no place. */
  point?: { lat: number; lng: number };
  /** The log's place to find, while the draft keeps it with no place of its own (spec/features/map.md, "Places without a point"). */
  toFind?: PlaceToFind;
}

export const coordinates = (lat: number, lng: number) => `${lat.toFixed(3)}, ${lng.toFixed(3)}`;

/** Where the draft puts the log, named as the card will name it, and how many logs that place will have. */
export function draftPlace(draft: Draft, log: Log, contents: TripContents): DraftPlace {
  const choice = draft.place;
  let place: Place | undefined;
  let point: { lat: number; lng: number } | undefined;
  if (choice.kind === "kept") place = contents.places.find((p) => p.id === log.placeId);
  else if (choice.kind === "existing") place = contents.places.find((p) => p.id === choice.id);
  else if (choice.kind === "candidate") point = choice.place;
  else point = choice;
  const shown = place ?? point;
  const found = choice.kind === "candidate" ? choice.place.name?.trim() || undefined : undefined;
  const named = draft.placeName ? draft.placeName.name : place?.name ?? found;
  const name = shown === undefined ? undefined : named || coordinates(shown.lat, shown.lng);
  const logs = place ? logsAtPlace(contents, place.id) + (place.id === log.placeId ? 0 : 1) : 1;
  const toFind = choice.kind === "kept" && place === undefined ? log.toFind : undefined;
  return { name, own: named || undefined, id: place?.id, logs, ...(shown && { point: { lat: shown.lat, lng: shown.lng } }), ...(toFind && { toFind }) };
}

/** What picking on the map gives the draft: a point within a few meters of a place that has a log is that place. */
export function pickedChoice(contents: TripContents, picked: Picked): PlaceChoice {
  if (picked.kind === "place") return { kind: "existing", id: picked.id };
  const near = placeAtPoint(contents, picked);
  return near ? { kind: "existing", id: near.id } : picked;
}

/**
 * What a suggestion from "Choose a place"'s search field gives the draft: the trip's place when it
 * is that place (spec/features/timeline.md, "Searching for the place to move to"), else the
 * suggestion itself, made a place on Save; the log's own place is kept.
 */
export function searchedChoice(contents: TripContents, log: Log, candidate: PlaceCandidate): Draft["place"] {
  const found = placeForCandidate(contents, candidate);
  if (!found) return { kind: "candidate", place: candidate };
  return found.id === log.placeId ? { kind: "kept" } : { kind: "existing", id: found.id };
}

/** What a suggestion gives a new log for moved photos: the trip's place when it is that place, else the suggestion, made a place on Save. */
export function searchedNewPlace(contents: TripContents, candidate: PlaceCandidate): PlaceChoice {
  const found = placeForCandidate(contents, candidate);
  return found ? { kind: "existing", id: found.id } : { kind: "candidate", place: candidate };
}

/** The title the log would have without one, at the place the draft leaves it at (the Title field's placeholder). */
export function draftPlaceholder(draft: Draft, log: Log, contents: TripContents, language: Language): string {
  const place = draftPlace(draft, log, contents);
  return place.name ?? place.toFind?.name ?? wordsFor(language).card.note;
}
