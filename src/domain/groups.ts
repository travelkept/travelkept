/**
 * Groups of logs (spec/concepts.md, "Group"; spec/features/timeline.md, "Groups"). A group records
 * only the stops it was made with; which logs are its stops is worked out from the record each time,
 * so a log that comes to lie inside the span joins without anything being written. The record itself
 * changes only as stops leave, and every rule for that is here.
 */
import { groupCovers, type CoverCandidate } from "./cover-rule";
import type { Group, GroupId, Log, LogId, Photo, PhotoId, PoiCandidate, TripContents } from "./model";
import type { LocalTime } from "./time";
import { byTime, cardTimeRange, timeline } from "./timeline";

/** A group as it shows: its stops in timeline order, at least two. */
export interface GroupStops {
  group: Group;
  stops: Log[];
}

export type GroupCheck =
  /** `stops` are the chosen logs and those between them, in time order; `between` the ones not chosen. */
  | { ok: true; stops: Log[]; between: Log[] }
  | { ok: false; why: "fewer" }
  /** The first log in the timeline, chosen or between, that is a stop of a group already. */
  | { ok: false; why: "in-group"; log: Log; group: Group };

/** How many names the group dialog offers (spec/features/timeline.md, "The dialog"). */
const NAME_CHOICES = 6;
/** How many photos a group's card shows. */
const MOSAIC = 4;

const inOrder = (logs: readonly Log[]) => timeline(logs).flatMap((day) => day.entries.map((e) => e.log));
const named = (name: string) => name.trim() !== "";

/**
 * The groups with their stops, in the order of their first stops. A span runs from the earliest
 * recorded stop to the latest; where spans would overlap, the group starting first (then the smaller
 * identifier) ends before the other's first stop. Derived and written nowhere, so it undoes itself
 * when times move back.
 */
export function groupsWithStops(groups: readonly Group[], logs: readonly Log[]): GroupStops[] {
  if (groups.length === 0) return [];
  const order = inOrder(logs);
  const position = new Map(order.map((l, i) => [l.id, i]));
  const spans = groups
    .flatMap((group) => {
      const at = [...new Set(group.logIds)].flatMap((id) => position.get(id) ?? []);
      // A group the next save drops takes no room from the others.
      return named(group.name) && at.length >= 2 ? [{ group, start: Math.min(...at), end: Math.max(...at) }] : [];
    })
    .sort((a, b) => a.start - b.start || (a.group.id < b.group.id ? -1 : 1));
  return spans.flatMap(({ group, start, end }, i) => {
    const next = spans[i + 1]?.start ?? Infinity;
    const stops = order.slice(start, Math.min(end + 1, next));
    return stops.length >= 2 ? [{ group, stops }] : [];
  });
}

/** The group `logId` is a stop of, if it is one. */
export function groupOf(contents: TripContents, logId: LogId): GroupStops | undefined {
  return groupsWithStops(contents.groups ?? [], contents.logs).find((g) => g.stops.some((s) => s.id === logId));
}

/** Whether the chosen logs can be made a group, in whatever order they are given. */
export function groupCheck(contents: TripContents, chosen: readonly LogId[]): GroupCheck {
  const wanted = new Set(chosen);
  if (wanted.size < 2) return { ok: false, why: "fewer" };
  const order = inOrder(contents.logs);
  const at = [...wanted].map((id) => {
    const i = order.findIndex((l) => l.id === id);
    if (i < 0) throw new Error(`No log ${id}`);
    return i;
  });
  const stops = order.slice(Math.min(...at), Math.max(...at) + 1);
  const shown = groupsWithStops(contents.groups ?? [], contents.logs);
  for (const log of stops) {
    const taken = shown.find((g) => g.stops.some((s) => s.id === log.id));
    if (taken) return { ok: false, why: "in-group", log, group: taken.group };
  }
  return { ok: true, stops, between: stops.filter((l) => !wanted.has(l.id)) };
}

/** The trip with `groups`, the field left out when there are none (spec/trip-format.md, `groups`). */
export function withGroups(contents: TripContents, groups: readonly Group[] | undefined): TripContents {
  const next: TripContents = { ...contents };
  if (groups && groups.length > 0) next.groups = [...groups];
  else delete next.groups;
  return next;
}

/** Records the chosen logs and those between as a new group's stops. Throws for what the dialog never offers. */
export function makeGroup(contents: TripContents, chosen: readonly LogId[], name: string, id: GroupId): TripContents {
  const check = groupCheck(contents, chosen);
  if (!check.ok) throw new Error("These logs cannot be grouped");
  if (!named(name)) throw new Error("A group needs a name");
  const group: Group = { id, tripId: contents.trip.id, name: name.trim(), logIds: check.stops.map((l) => l.id) };
  return withGroups(contents, [...(contents.groups ?? []), group]);
}

export function renameGroup(contents: TripContents, id: GroupId, name: string): TripContents {
  find(contents, id);
  if (!named(name)) throw new Error("A group needs a name");
  return withGroups(contents, contents.groups?.map((g) => (g.id === id ? { ...g, name: name.trim() } : g)));
}

export function ungroup(contents: TripContents, id: GroupId): TripContents {
  find(contents, id);
  return withGroups(contents, contents.groups?.filter((g) => g.id !== id));
}

/**
 * "Remove from group": the stops either side of each removed one stay groups of the same name, the
 * first keeping the identifier, and each records the stops it holds then. Throws unless the logs are
 * all stops of one group.
 */
export function removeFromGroup(contents: TripContents, logIds: readonly LogId[], newId: () => GroupId): TripContents {
  const removed = new Set(logIds);
  const first = logIds[0];
  const from = first === undefined ? undefined : groupOf(contents, first);
  if (!from || [...removed].some((id) => !from.stops.some((s) => s.id === id))) throw new Error("These logs are not stops of one group");
  const runs: LogId[][] = [[]];
  for (const stop of from.stops) {
    if (removed.has(stop.id)) runs.push([]);
    else runs.at(-1)?.push(stop.id);
  }
  const parts = runs.filter((run) => run.length >= 2).map((run, i): Group => ({ ...from.group, id: i === 0 ? from.group.id : newId(), logIds: run }));
  return withGroups(contents, contents.groups?.flatMap((g) => (g.id === from.group.id ? parts : [g])));
}

/** Undo of Ungroup and "Remove from group": the groups as they were before. */
export function restoreGroups(contents: TripContents, previous: readonly Group[] | undefined): TripContents {
  return withGroups(contents, previous);
}

/**
 * The recording rule, for any change from `before` to `after`: a recorded stop whose log is gone
 * goes from the record, and when it was the first or last one, the stop next to it inside the span
 * is recorded in its place, so the logs that had joined stay. A group with no name, or fewer than
 * two recorded stops left, goes. With `before` and `after` the same, it is what a save writes.
 */
export function keepGroups(before: TripContents, after: TripContents): Group[] | undefined {
  return keep(before, after, after.groups ?? [], () => new Set());
}

/** `keepGroups`, where `leaving` also names the logs that stay in the trip but leave a group. */
function keep(before: TripContents, after: TripContents, groups: readonly Group[], leaving: (group: Group) => ReadonlySet<LogId>): Group[] | undefined {
  if (groups.length === 0) return undefined;
  const was = inOrder(before.logs).map((l) => l.id);
  const now = inOrder(after.logs).map((l) => l.id);
  const present = new Set(now);
  const kept = groups.flatMap((group) => {
    const left = leaving(group);
    const here = (id: LogId) => present.has(id) && !left.has(id);
    const stays = new Set(group.logIds.filter(here));
    let logIds = group.logIds;
    if (stays.size !== group.logIds.length) {
      const at = group.logIds.map((id) => was.indexOf(id)).filter((i) => i >= 0);
      const span = at.length > 0 ? was.slice(Math.min(...at), Math.max(...at) + 1) : [];
      const survivors = span.filter(here);
      const [start, end] = [span[0], span.at(-1)];
      const [nextToStart, nextToEnd] = [survivors[0], survivors.at(-1)];
      if (start !== undefined && !here(start) && nextToStart !== undefined) stays.add(nextToStart);
      if (end !== undefined && !here(end) && nextToEnd !== undefined) stays.add(nextToEnd);
      logIds = now.filter((id) => stays.has(id));
    }
    if (!named(group.name) || logIds.length < 2) return [];
    return [logIds === group.logIds ? group : { ...group, logIds }];
  });
  return kept.length > 0 ? kept : undefined;
}

/**
 * The record after the user typed a time for `logId`: it leaves its group when a log that is not a
 * stop of it now lies between it and the group's other stops; otherwise the span follows it.
 */
export function groupsAfterTypedTime(before: TripContents, after: TripContents, logId: LogId): Group[] | undefined {
  const from = groupOf(before, logId);
  if (!from) return keepGroups(before, after);
  const stops = new Set(from.stops.map((s) => s.id));
  const now = inOrder(after.logs).map((l) => l.id);
  const at = now.indexOf(logId);
  const others = now.flatMap((id, i) => (id !== logId && stops.has(id) ? [i] : []));
  const [first, last] = [Math.min(...others), Math.max(...others)];
  const between = at < first ? now.slice(at + 1, first) : now.slice(last + 1, at);
  const leaves = between.some((id) => !stops.has(id));
  return keep(before, after, after.groups ?? [], (g) => new Set(leaves && g.id === from.group.id ? [logId] : []));
}

/**
 * The record after `chosen` were merged into `merged`: the merged log is a stop of the group whose
 * span its time falls in, else of the first one a chosen log was a stop of, and is recorded in that
 * group only.
 */
export function groupsAfterMerge(before: TripContents, after: TripContents, chosen: readonly LogId[], merged: Log): Group[] | undefined {
  const shown = groupsWithStops(before.groups ?? [], before.logs);
  const all = new Set(chosen);
  const within = ({ stops }: GroupStops) => {
    const [first, last] = [stops[0], stops.at(-1)];
    return first !== undefined && last !== undefined && byTime(first, merged) <= 0 && byTime(merged, last) <= 0;
  };
  const target = (shown.find(within) ?? shown.find((g) => g.stops.some((s) => all.has(s.id))))?.group.id;
  const now = inOrder(after.logs).map((l) => l.id);
  const groups = (after.groups ?? []).map((g) => {
    if (g.id !== target) return g;
    // The merged log stands for whichever recorded stops went into it.
    const recorded = new Set([...g.logIds.map((id) => (all.has(id) ? merged.id : id)), merged.id]);
    return { ...g, logIds: now.filter((id) => recorded.has(id)) };
  });
  return keep(before, after, groups, (g) => (g.id === target ? new Set() : all));
}

/**
 * Names to pick from in the group dialog: the stops' places' names and the candidates of their
 * unnamed places, those for the most stops first; then what the lookup found, nearest first.
 */
export function groupNameChoices(contents: TripContents, stops: readonly Log[], found: readonly PoiCandidate[]): string[] {
  const counts = new Map<string, number>();
  for (const stop of stops) {
    const place = contents.places.find((p) => p.id === stop.placeId);
    if (!place) continue;
    // A named place's candidates are ignored (spec/concepts.md, "Place").
    const names = place.name ? [place.name] : (place.candidates ?? []).map((c) => c.name);
    for (const name of new Set(names)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const own = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const nearby = [...found].sort((a, b) => a.distanceMeters - b.distanceMeters).map((c) => c.name);
  return [...new Set([...own, ...nearby])].slice(0, NAME_CHOICES);
}

/**
 * What a group's card shows: its time, its counts and the photos of its mosaic, the group's cover
 * first (`chosen` is the one the user picked for the group). It asks only for what it reads of a
 * photo, so the screens can give the photos they show.
 */
export function groupSummary<P extends CoverCandidate & Pick<Photo, "logId" | "time" | "timeSource" | "contentHash">>(
  contents: { photos: readonly P[] },
  stops: readonly Log[],
  chosen?: PhotoId,
): { start: LocalTime; end?: LocalTime; stops: number; photos: number; mosaic: P[] } {
  const [first] = stops;
  if (!first) throw new Error("A group has stops");
  const photosOf = stops.map((stop) =>
    contents.photos.filter((p) => p.logId === stop.id).sort((a, b) => a.time.instant - b.time.instant || (a.contentHash < b.contentHash ? -1 : 1)),
  );
  let end = first.time;
  stops.forEach((stop, i) => {
    const range = cardTimeRange(stop, photosOf[i] ?? []);
    const latest = range.end ?? range.start;
    if (latest.instant > end.instant) end = latest;
  });
  const { lead, covers } = groupCovers(contents.photos, stops, chosen);
  const shown = lead ? [lead, ...covers.filter((p) => p.id !== lead.id)] : [];
  const count = Math.min(MOSAIC, shown.length);
  // Evenly from the group's cover to the last stop's.
  const mosaic = Array.from({ length: count }, (_, i) => shown[count === 1 ? 0 : Math.round((i * (shown.length - 1)) / (count - 1))]).filter((p) => p !== undefined);
  return {
    start: first.time,
    ...(end.instant > first.time.instant && { end }),
    stops: stops.length,
    photos: photosOf.reduce((n, photos) => n + photos.length, 0),
    mosaic,
  };
}

function find(contents: TripContents, id: GroupId): Group {
  const group = contents.groups?.find((g) => g.id === id);
  if (!group) throw new Error(`No group ${id}`);
  return group;
}
