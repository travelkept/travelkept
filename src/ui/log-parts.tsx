import { useState } from "react";
import { toBeNamed, countsForNaming, cardTimeRange, type Day, type EstimateKind, type Entry, type Log, type LogId, type Place } from "../domain";
import { formatDate, formatTime, formatTimes } from "./format";
import { coverIndex, type ShownPhoto } from "./shown-photos";

// What a log shows wherever it appears: the phone's card and sheet, and the desktop's card and photo
// viewer (spec/features/timeline.md, "Layout"). Shared so the arrangements cannot drift apart.

/** A log as the timeline shows it: its place in the days, its place on the map, its photos. */
export interface Card {
  entry: Entry;
  day: Day;
  place: Place | undefined;
  photos: ShownPhoto[];
}

/** The card's cover photo, if it has any. */
export const coverOf = (card: Card): ShownPhoto | undefined => card.photos[coverIndex(card.photos)];

/** "12:12 – 12:25", or the log's time alone, as `cardTimeRange` decides. */
export function cardTimes(card: Card): string {
  const { start, end } = cardTimeRange(card.entry.log, card.photos);
  return end ? formatTimes(start, end) : formatTime({ time: start });
}

/** "set by you" beside the time of a log with photos whose time the user set; a log without photos has only the user's time. */
export function SetByYou({ card }: { card: Card }) {
  return card.photos.length > 0 && card.entry.log.timeSetByUser ? <span className="set-by-you">set by you</span> : null;
}

/** "1 of 4 estimated", when the log holds photos placed by estimate. */
export function estimatedCount(card: Card): string | undefined {
  const n = card.photos.filter((p) => p.estimated !== undefined).length;
  return n > 0 ? `${String(n)} of ${String(card.photos.length)} estimated` : undefined;
}

export function placeName(place: Place | undefined): string {
  if (!place) return "Note";
  return place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`;
}

/**
 * What a log is called: its own title when it has one, else its place's name, the name of its place
 * to find, or "Note" (spec/features/timeline.md, "Logs in the timeline"). The one place this is worked out.
 */
export const titleOf = (log: Log, place: Place | undefined): string => log.title ?? (place ? placeName(place) : (log.toFind?.name ?? placeName(undefined)));

/** What the log on `card` is called. */
export const logTitle = (card: Card): string => titleOf(card.entry.log, card.place);

/** "No point on the map", beside the name of a place to find, which has no pin. */
export function NoPoint({ card }: { card: Card }) {
  return card.place === undefined && card.entry.log.toFind ? <span className="no-point">No point on the map</span> : null;
}

/** "Day 3 · Wed 21 Oct": the log's day and its own date, moved by its date shift. */
export const dayAndDate = (card: Card) => `Day ${String(card.day.number)} · ${formatDate(card.day.date, card.entry.dateShift)}`;

/** "12:15 · 2 / 4": the shown photo's own time beside its position among the log's photos. */
export const photoPosition = (photos: readonly ShownPhoto[], i: number) => `${photos[i] ? formatTime(photos[i]) : ""} · ${String(i + 1)} / ${String(photos.length)}`;

/** What a group's viewer says of each photo beside its time: the stop it is of, and that stop's day. */
export interface PhotoCaption {
  stop: string;
  day: string;
}

/** "Photo 2 of 4, 12:15": the text alternative of a photo shown large. */
export const photoLabel = (photos: readonly ShownPhoto[], i: number) => `Photo ${String(i + 1)} of ${String(photos.length)}, ${photos[i] ? formatTime(photos[i]) : ""}`;

/** "Show photo 2, 12:15, estimated": a thumbnail's name, which says the mark its ring shows. */
export const thumbLabel = (p: ShownPhoto, i: number) => `Show photo ${String(i + 1)}, ${formatTime(p)}${p.estimated !== undefined ? ", estimated" : ""}${p.private ? ", private" : ""}`;

export function LockIcon() {
  return (
    <svg className="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
  );
}

/** The small lock on a private photo's tile (spec/features/timeline.md, "Logs in the timeline"). */
export function PhotoLock({ photo }: { photo: ShownPhoto }) {
  if (!photo.private) return null;
  return (
    <span className="thumb-lock" role="img" aria-label="Private photo">
      <LockIcon />
    </span>
  );
}

/** The small lock of a private log, on its card and its sheet. */
export function PrivateMark() {
  return (
    <span className="mark mark-private" role="img" aria-label="Private">
      <LockIcon />
    </span>
  );
}

/** A place a shared file showed as an area only (spec/features/trips.md, "Import a trip"). */
export function AreaNote({ place }: { place: Place | undefined }) {
  return place?.approximate ? <span className="area-note">Approximate area</span> : null;
}

/** "-1", "+1": how many days the log's own date is from its day's, signed. */
const shiftDays = (card: Card) => `${card.entry.dateShift > 0 ? "+" : ""}${String(card.entry.dateShift)}`;

/**
 * "Thu 22 Oct · -1" for a log whose own date is not its day's, "Fri 23 Oct" otherwise: its date as
 * the timeline marks it, shared by the card and a pin's list of visits so they read the same.
 */
export const markedDate = (card: Card) => {
  const date = formatDate(card.day.date, card.entry.dateShift);
  return card.entry.dateShift === 0 ? date : `${date} · ${shiftDays(card)}`;
};

export function ShiftMark({ card, long = false }: { card: Card; long?: boolean }) {
  if (card.entry.dateShift === 0) return null;
  // The sheet already shows the log's own date beside the time, so it only needs the shift.
  return <span className="shift">{long ? `${shiftDays(card)} day` : markedDate(card)}</span>;
}

/** The dashed ring that marks a photo placed by estimate, wherever it is shown. */
export function EstimateRing() {
  return (
    <svg className="estimate-ring" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /></svg>
  );
}

/**
 * Whether a log's card carries the "to do" mark. A log holding photos at a place to name, without a
 * title of its own, is on the list too; one written by hand or titled there is not, for that reason.
 * A place to find says "No point on the map" instead (spec/features/map.md, "Places without a point").
 */
export const hasTodoMark = (card: Card): boolean =>
  (card.entry.log.toFind === undefined && (card.entry.log.todo ?? []).length > 0) ||
  (card.place !== undefined && toBeNamed(card.place) && countsForNaming(card.entry.log, card.photos.length > 0));

/**
 * What the import left on a log (spec/features/timeline.md, "Reviewing imported logs"): how many
 * of its photos were estimated, and whether it is on the to-do list. Marks come from the import, so
 * a log written by hand never has one.
 */
export function Marks({ card }: { card: Card }) {
  const todo = hasTodoMark(card);
  const estimated = estimatedCount(card);
  const hidden = card.entry.log.private === true;
  if (estimated === undefined && !todo && !hidden) return null;
  return (
    <span className="marks">
      {hidden && <PrivateMark />}
      {estimated !== undefined && (
        <span className="mark mark-estimated">
          <EstimateRing />
          {estimated}
        </span>
      )}
      {todo && <span className="mark mark-todo">To do</span>}
    </span>
  );
}

/** Why a photo was placed where it is, for the tag on an estimated photo. */
function whyEstimated(kind: EstimateKind): string {
  switch (kind) {
    case "neighbours":
      return "This photo had no location. The photos taken just before it and just after it were both here, so it was placed here too.";
    case "history":
      return "This photo had no location. It was placed from your location history, which says you were here when it was taken.";
    case "set-time":
      return "This photo had no location. You set this log's time, and the photos just before and just after that time were both here, so it was placed here too.";
    case "other":
      return "This photo had no location. A newer version of the app placed it here.";
  }
}

/**
 * The "Estimated" tag on a photo shown large that was placed by estimate; pressing it says why
 * (spec/features/photo-import.md, "Marks in the timeline"). Give it a key per photo, so the
 * explanation closes when another photo is shown.
 */
export function EstimateTag({ kind }: { kind: EstimateKind }) {
  const [explained, setExplained] = useState(false);
  return (
    <>
      <button type="button" className="estimate-tag" aria-expanded={explained} onClick={() => { setExplained(!explained); }}>
        <EstimateRing />
        Estimated
        <svg className="info" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></svg>
      </button>
      {explained && <p className="estimate-why" role="tooltip">{whyEstimated(kind)}</p>}
    </>
  );
}

/** How a card stands while logs are chosen: not ticked, ticked, or ticked as a log between those a drawn loop caught. */
export type Choice = "off" | "on" | "between";

/** The checkbox of a card while choosing, named by its title and time. */
export function ChoiceBox({ card, choice, onToggle }: { card: Card; choice: Choice; onToggle: ((id: LogId) => void) | undefined }) {
  const id = card.entry.log.id;
  return (
    <span className="card-tick">
      <input
        type="checkbox"
        className="merge-check"
        checked={choice !== "off"}
        aria-label={`${logTitle(card)}, ${formatTime({ time: card.entry.log.time })}`}
        onChange={() => { onToggle?.(id); }}
      />
      {choice === "between" && <span className="between-tag">in between</span>}
    </span>
  );
}
