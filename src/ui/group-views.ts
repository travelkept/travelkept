/**
 * How the timeline shows groups of logs (spec/features/timeline.md, "A group in the timeline"):
 * what stands in each day, and the words of a group's card.
 */
import { groupSummary, localDate, type Day, type Group, type GroupStops, type LocalTime, type LogId, type PhotoId } from "../domain";
import { formatTime } from "./format";
import type { Language } from "./language";
import { dayAndDate, logTitle, photoPosition, type Card } from "./log-parts";
import type { PhotoRun } from "./PhotoViewer";
import { asCandidate, type ShownPhoto } from "./shown-photos";
import { wordsFor } from "./words";

export interface GroupView {
  group: Group;
  /** The stops' cards in time order, dated against the day the group sits in. */
  cards: Card[];
  /** "11:18–13:27"; the card and the open group are titled "<name> · <time>". */
  time: string;
  counts: string;
  /** Every photo of the stops, in time order of the stops and each stop's in its own order. */
  photos: ShownPhoto[];
  /** The stop each of `photos` is of. */
  stopOf: Card[];
  mosaic: ShownPhoto[];
}

export type Item = { kind: "log"; card: Card } | { kind: "group"; view: GroupView };

const DAY = 86_400_000;
const daysFrom = (from: string, time: LocalTime) => (Date.parse(localDate(time)) - Date.parse(from)) / DAY;

/** "11:18–13:27", with "+1" when it ends a day later than the day it sits in starts. */
function groupTime(language: Language, start: LocalTime, end: LocalTime | undefined): string {
  const first = formatTime(language, { time: start });
  if (!end) return first;
  const days = daysFrom(localDate(start), end);
  const last = formatTime(language, { time: end });
  if (days === 0 && first === last) return first;
  return `${first}–${last}${days === 0 ? "" : ` ${days > 0 ? "+" : ""}${String(days)}`}`;
}

/** The cards' photos as `groupSummary` reads them, the same for a group's card and its marker. */
export function photosToSummarize(cards: readonly Card[]) {
  return cards.flatMap((c) => c.photos.map((p) => ({ ...p, ...asCandidate(p), logId: c.entry.log.id, contentHash: p.id })));
}

function viewOf(language: Language, { group, stops }: GroupStops, cards: ReadonlyMap<LogId, Card>, day: Day): GroupView {
  const words = wordsFor(language).groups;
  const own = stops.flatMap((s) => cards.get(s.id) ?? []).map((card): Card =>
    // A stop from a later day stays with its group, marked against the group's day.
    card.day === day ? card : { ...card, day, entry: { ...card.entry, dateShift: daysFrom(day.date, card.entry.log.time) } });
  const shown = new Map<PhotoId, ShownPhoto>(own.flatMap((c) => c.photos.map((p) => [p.id, p])));
  const summary = groupSummary({ photos: photosToSummarize(own) }, stops, group.cover);
  const photos = summary.photos;
  return {
    group,
    cards: own,
    time: groupTime(language, summary.start, summary.end),
    counts: photos > 0 ? words.countsWithPhotos(summary.stops, photos) : words.counts(summary.stops),
    photos: own.flatMap((c) => c.photos),
    stopOf: own.flatMap((c) => c.photos.map(() => c)),
    mosaic: summary.mosaic.flatMap((p) => shown.get(p.id) ?? []),
  };
}

/** "Hall of Supreme Harmony · 11:42 · 3 / 20": the line under an open group's large photo. */
export function groupPosition(language: Language, view: GroupView, i: number): string {
  const stop = view.stopOf[i];
  return `${stop ? `${logTitle(stop, language)} · ` : ""}${photoPosition(view.photos, i, language)}`;
}

/** The group's photos as the viewer shows them, each captioned with its stop. */
export function groupRun(language: Language, view: GroupView): PhotoRun {
  return {
    title: view.group.name,
    photos: view.photos,
    caption: (i) => {
      const stop = view.stopOf[i];
      return stop && { stop: logTitle(stop, language), day: dayAndDate(stop, language) };
    },
  };
}

/**
 * What stands in each day: its logs, with each group where its first stop would be. A day whose
 * only logs are stops of an earlier day's group has nothing to head, so it is left out.
 */
export function daysWithGroups(language: Language, days: readonly Day[], cards: readonly Card[], groups: readonly GroupStops[]): { day: Day; items: Item[] }[] {
  const byId = new Map(cards.map((c) => [c.entry.log.id, c]));
  const firstStops = new Map(groups.map((g) => [g.stops[0]?.id, g]));
  const stops = new Set(groups.flatMap((g) => g.stops.map((s) => s.id)));
  return days.flatMap((day) => {
    const items = cards.filter((c) => c.day === day).flatMap((card): Item[] => {
      const group = firstStops.get(card.entry.log.id);
      if (group) return [{ kind: "group", view: viewOf(language, group, byId, day) }];
      return stops.has(card.entry.log.id) ? [] : [{ kind: "log", card }];
    });
    return items.length > 0 ? [{ day, items }] : [];
  });
}

/**
 * The middle of the stops' places, where the dialog looks for the site's name. Longitudes are read
 * from the first one's side of the date line, so a site across it is not placed half a world away.
 */
export function middleOf(points: readonly { lat: number; lng: number }[]): { lat: number; lng: number } | undefined {
  const [first] = points;
  if (!first) return undefined;
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const lng = middle(points.map((p) => first.lng + ((((p.lng - first.lng + 180) % 360) + 360) % 360) - 180));
  return { lat: middle(points.map((p) => p.lat)), lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
}
