import { useState } from "react";
import { toBeNamed, countsForNaming, cardTimeRange, type Day, type EstimateKind, type Entry, type Log, type LogId, type Place } from "../domain";
import { formatDate, formatTime, formatTimes } from "./format";
import type { Language } from "./language";
import { useLanguage, useWords } from "./language-context";
import { coverIndex, type ShownPhoto } from "./shown-photos";
import { wordsFor, type Words } from "./words";

// What a log shows wherever it appears: the phone's card and sheet, and the desktop's card and photo
// viewer (spec/features/timeline.md, "Layout"). Shared so the arrangements cannot drift apart.

/** A log as the timeline shows it: its place in the days, its place on the map, its photos. */
export interface Card {
  entry: Entry;
  day: Day;
  place: Place | undefined;
  photos: ShownPhoto[];
  /** Its place was kept apart from a place still in the trip, and is on "Places to check". */
  toCheck?: true;
}

/** The card's cover photo, if it has any. */
export const coverOf = (card: Card): ShownPhoto | undefined => card.photos[coverIndex(card.photos, card.entry.log.cover)];

/** "12:12 – 12:25", or the log's time alone, as `cardTimeRange` decides. */
export function cardTimes(card: Card, language: Language): string {
  const { start, end } = cardTimeRange(card.entry.log, card.photos);
  return end ? formatTimes(language, start, end) : formatTime(language, { time: start });
}

/** "set by you" beside the time of a log with photos whose time the user set; a log without photos has only the user's time. */
export function SetByYou({ card }: { card: Card }) {
  const words = useWords();
  return card.photos.length > 0 && card.entry.log.timeSetByUser ? <span className="set-by-you">{words.card.setByYou}</span> : null;
}

/** "1 of 4 estimated", when the log holds photos placed by estimate. */
export function estimatedCount(card: Card, language: Language): string | undefined {
  const n = card.photos.filter((p) => p.estimated !== undefined).length;
  return n > 0 ? wordsFor(language).card.estimatedCount(n, card.photos.length) : undefined;
}

// NOTE: these three names default to English for the screens whose Chinese is not written yet
// (spec/platform.md, "The interface language"); the default goes once every screen has it.
export function placeName(place: Place | undefined, language: Language = "en"): string {
  if (!place) return wordsFor(language).card.note;
  return place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`;
}

/**
 * What a log is called: its own title when it has one, else its place's name, the name of its place
 * to find, or "Note" (spec/features/timeline.md, "Logs in the timeline"). The one place this is worked out.
 */
export const titleOf = (log: Log, place: Place | undefined, language: Language = "en"): string => log.title ?? (place ? placeName(place, language) : (log.toFind?.name ?? placeName(undefined, language)));

/** What the log on `card` is called. */
export const logTitle = (card: Card, language: Language = "en"): string => titleOf(card.entry.log, card.place, language);

/** "No point on the map", beside the name of a place to find, which has no pin. */
export function NoPoint({ card }: { card: Card }) {
  const words = useWords();
  return card.place === undefined && card.entry.log.toFind ? <span className="no-point">{words.card.noPoint}</span> : null;
}

/** "Day 3 · Wed 21 Oct": the log's day and its own date, moved by its date shift. */
export const dayAndDate = (card: Card, language: Language) => `${wordsFor(language).timeline.day(card.day.number)} · ${formatDate(language, card.day.date, card.entry.dateShift)}`;

/** "12:15 · 2 / 4": the shown photo's own time beside its position among the log's photos. */
export const photoPosition = (photos: readonly ShownPhoto[], i: number, language: Language) => `${photos[i] ? formatTime(language, photos[i]) : ""} · ${String(i + 1)} / ${String(photos.length)}`;

/** What a group's viewer says of each photo beside its time: the stop it is of, and that stop's day. */
export interface PhotoCaption {
  stop: string;
  day: string;
}

/** "Photo 2 of 4, 12:15": the text alternative of a photo shown large. */
export const photoLabel = (photos: readonly ShownPhoto[], i: number, language: Language) => wordsFor(language).photo.label(i + 1, photos.length, photos[i] ? formatTime(language, photos[i]) : "");

/** "Show photo 2, 12:15, estimated": a thumbnail's name, which says the mark its ring shows. */
export const thumbLabel = (p: ShownPhoto, i: number, language: Language) => {
  const { photo } = wordsFor(language);
  return (p.estimated !== undefined ? photo.showEstimated : photo.show)(i + 1, formatTime(language, p));
};

/** "-1", "+1": how many days the log's own date is from its day's, signed. */
const shiftDays = (card: Card) => `${card.entry.dateShift > 0 ? "+" : ""}${String(card.entry.dateShift)}`;

/**
 * "Thu 22 Oct · -1" for a log whose own date is not its day's, "Fri 23 Oct" otherwise: its date as
 * the timeline marks it, shared by the card and a pin's list of visits so they read the same.
 */
export const markedDate = (card: Card, language: Language) => {
  const date = formatDate(language, card.day.date, card.entry.dateShift);
  return card.entry.dateShift === 0 ? date : `${date} · ${shiftDays(card)}`;
};

export function ShiftMark({ card, long = false }: { card: Card; long?: boolean }) {
  const language = useLanguage();
  const words = useWords();
  if (card.entry.dateShift === 0) return null;
  // The sheet already shows the log's own date beside the time, so it only needs the shift.
  return <span className="shift">{long ? words.card.shiftDays(shiftDays(card)) : markedDate(card, language)}</span>;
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
 * A log with photos at a place to check is on the list too (photo-import.md, "Places to check").
 */
export const hasTodoMark = (card: Card): boolean =>
  (card.entry.log.toFind === undefined && (card.entry.log.todo ?? []).length > 0) ||
  (card.place !== undefined && toBeNamed(card.place) && countsForNaming(card.entry.log, card.photos.length > 0)) ||
  (card.toCheck === true && card.photos.length > 0);

/**
 * What the import left on a log (spec/features/timeline.md, "Reviewing imported logs"): how many
 * of its photos were estimated, and whether it is on the to-do list. Marks come from the import, so
 * a log written by hand never has one.
 */
export function Marks({ card }: { card: Card }) {
  const language = useLanguage();
  const words = useWords();
  const todo = hasTodoMark(card);
  const estimated = estimatedCount(card, language);
  if (estimated === undefined && !todo) return null;
  return (
    <span className="marks">
      {estimated !== undefined && (
        <span className="mark mark-estimated">
          <EstimateRing />
          {estimated}
        </span>
      )}
      {todo && <span className="mark mark-todo">{words.card.toDo}</span>}
    </span>
  );
}

/** Why a photo was placed where it is, for the tag on an estimated photo. */
function whyEstimated(kind: EstimateKind, why: Words["card"]["whyEstimated"]): string {
  switch (kind) {
    case "neighbours":
      return why.neighbours;
    case "history":
      return why.history;
    case "set-time":
      return why.setTime;
    case "other":
      return why.other;
  }
}

/**
 * The "Estimated" tag on a photo shown large that was placed by estimate; pressing it says why
 * (spec/features/photo-import.md, "Marks in the timeline"). Give it a key per photo, so the
 * explanation closes when another photo is shown.
 */
export function EstimateTag({ kind }: { kind: EstimateKind }) {
  const words = useWords();
  const [explained, setExplained] = useState(false);
  return (
    <>
      <button type="button" className="estimate-tag" aria-expanded={explained} onClick={() => { setExplained(!explained); }}>
        <EstimateRing />
        {words.card.estimated}
        <svg className="info" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></svg>
      </button>
      {explained && <p className="estimate-why" role="tooltip">{whyEstimated(kind, words.card.whyEstimated)}</p>}
    </>
  );
}

/** How a card stands while logs are chosen: not ticked, ticked, or ticked as a log between those a drawn loop caught. */
export type Choice = "off" | "on" | "between";

/** The checkbox of a card while choosing, named by its title and time. */
export function ChoiceBox({ card, choice, onToggle }: { card: Card; choice: Choice; onToggle: ((id: LogId) => void) | undefined }) {
  const language = useLanguage();
  const words = useWords();
  const id = card.entry.log.id;
  return (
    <span className="card-tick">
      <input
        type="checkbox"
        className="merge-check"
        checked={choice !== "off"}
        aria-label={`${logTitle(card, language)}, ${formatTime(language, { time: card.entry.log.time })}`}
        onChange={() => { onToggle?.(id); }}
      />
      {choice === "between" && <span className="between-tag">{words.card.inBetween}</span>}
    </span>
  );
}
