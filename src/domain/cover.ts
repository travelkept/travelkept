/**
 * The covers of a trip's logs and groups, and the user's choice of them (spec/features/timeline.md,
 * "A log's own cover", "A group's own cover"). A choice naming a photo that has left its log or
 * group is read as none, and the next save drops it (spec/trip-format.md, "A cover is read from
 * its photos").
 */
import { coverAt, groupCovers, ofLog } from "./cover-rule";
import { groupsWithStops, withGroups } from "./groups";
import { changeTime, type Group, type GroupId, type Log, type LogId, type Photo, type PhotoId, type TripContents } from "./model";

export type CoverTarget = { log: LogId } | { group: GroupId };

/** What is read to say whether a choice still holds. */
export interface CoverContents {
  logs: readonly Log[];
  photos: readonly Pick<Photo, "id" | "logId">[];
  groups?: readonly Group[] | undefined;
}

/** A group's stops as shown; one not shown for now still has the logs it records. */
function stopsOf(contents: Pick<CoverContents, "logs" | "groups">, group: Group): readonly Log[] {
  const shown = groupsWithStops(contents.groups ?? [], contents.logs).find((g) => g.group.id === group.id);
  return shown?.stops ?? contents.logs.filter((l) => group.logIds.includes(l.id));
}

function holds(contents: CoverContents, target: CoverTarget, photo: PhotoId): boolean {
  const logId = contents.photos.find((p) => p.id === photo)?.logId;
  if (logId === undefined) return false;
  if ("log" in target) return logId === target.log;
  const group = contents.groups?.find((g) => g.id === target.group);
  return group !== undefined && stopsOf(contents, group).some((s) => s.id === logId);
}

const targetOf = (contents: CoverContents, target: CoverTarget): Log | Group | undefined =>
  "log" in target ? contents.logs.find((l) => l.id === target.log) : contents.groups?.find((g) => g.id === target.group);

/** The photo the user chose, only while it is in the log or in one of the group's stops. */
export function chosenCover(contents: CoverContents, target: CoverTarget): PhotoId | undefined {
  const cover = targetOf(contents, target)?.cover;
  return cover !== undefined && holds(contents, target, cover) ? cover : undefined;
}

/** A log's cover, chosen or by the rule; undefined for a log without photos. */
export function logCover(contents: Pick<TripContents, "logs" | "photos">, logId: LogId): PhotoId | undefined {
  const photos = ofLog(contents.photos, logId);
  return photos[coverAt(photos, contents.logs.find((l) => l.id === logId)?.cover)]?.id;
}

/** A group's cover: chosen, else its first stop's; undefined when its stops have no photos. */
export function groupCover(contents: Pick<TripContents, "logs" | "photos" | "groups">, groupId: GroupId): PhotoId | undefined {
  const group = contents.groups?.find((g) => g.id === groupId);
  if (!group) return undefined;
  return groupCovers(contents.photos, stopsOf(contents, group), group.cover).lead?.id;
}

function withCover<T extends Log | Group>(item: T, photo: PhotoId | undefined): T {
  const next: T = { ...item };
  if (photo === undefined) delete next.cover;
  else next.cover = photo;
  return next;
}

/**
 * The user's choice of a cover, or with no photo the return to the automatic one: an edit of the log
 * or the group (spec/features/sync.md, "Conflicts"). Throws for what the viewer never offers.
 */
export function chooseCover(contents: TripContents, target: CoverTarget, photo: PhotoId | undefined, now: number): TripContents {
  const item = targetOf(contents, target);
  if (!item) throw new Error("no such log or group");
  if (photo !== undefined && !holds(contents, target, photo)) throw new Error(`photo ${photo} cannot be this cover`);
  const change = <T extends Log | Group>(i: T): T => (i.id === item.id ? { ...withCover(i, photo), changedAt: changeTime(now) } : i);
  return "log" in target ? { ...contents, logs: contents.logs.map(change) } : withGroups(contents, contents.groups?.map(change));
}

/** The trip without the choices that no longer hold, as a save writes it. Dropping one is no edit. */
export function keepCovers(contents: TripContents): TripContents {
  const kept = <T extends Log | Group>(items: readonly T[], target: (i: T) => CoverTarget): T[] =>
    items.map((i) => (i.cover !== undefined && chosenCover(contents, target(i)) === undefined ? withCover(i, undefined) : i));
  const logs = kept(contents.logs, (l) => ({ log: l.id }));
  const groups = contents.groups && kept(contents.groups, (g) => ({ group: g.id }));
  const same = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined) => a === b || (a?.every((x, i) => x === b?.[i]) ?? false);
  return same(logs, contents.logs) && same(groups, contents.groups) ? contents : withGroups({ ...contents, logs }, groups);
}
