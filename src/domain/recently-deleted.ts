/**
 * Recently deleted (spec/features/trips.md, "Deleting a trip"; spec/trip-format.md,
 * "deleted.json"): when a trip was last deleted and last restored. It is kept apart from the
 * trip's items, so deleting is not an edit of them.
 */
import { changeTime, type ChangeTime } from "./model";

export interface Deleted {
  deletedAt: ChangeTime;
  restoredAt?: ChangeTime;
}

const DAY = 86_400_000;
const KEPT_DAYS = 30;

/** Each time is merged by taking the later, so copies agree whatever order they meet in. */
export function mergeDeleted(a: Deleted, b: Deleted): Deleted {
  const restored = [a.restoredAt, b.restoredAt].filter((t) => t !== undefined);
  return {
    deletedAt: changeTime(Math.max(a.deletedAt, b.deletedAt)),
    ...(restored.length > 0 && { restoredAt: changeTime(Math.max(...restored)) }),
  };
}

/** At the same time, the delete wins (spec/features/sync.md, "Conflicts"). */
export function inRecentlyDeleted(d: Deleted): boolean {
  return d.restoredAt === undefined || d.deletedAt >= d.restoredAt;
}

export function expired(d: Deleted, now: number): boolean {
  return now - d.deletedAt >= KEPT_DAYS * DAY;
}

/** Whole days before it is removed; never more than 30, though another device's clock ran ahead. */
export function daysLeft(d: Deleted, now: number): number {
  return Math.min(KEPT_DAYS, KEPT_DAYS - Math.floor((now - d.deletedAt) / DAY));
}

/** Stamped after the restore it follows, even by a device whose clock is behind. */
export function markDeleted(d: Deleted | undefined, now: number): Deleted {
  const restoredAt = d?.restoredAt;
  if (restoredAt === undefined) return { deletedAt: changeTime(Math.max(now, d ? d.deletedAt + 1 : now)) };
  return { deletedAt: changeTime(Math.max(now, restoredAt + 1)), restoredAt };
}

/** Stamped after the delete it undoes, even by a device whose clock is behind. */
export function markRestored(d: Deleted, now: number): Deleted {
  return { deletedAt: d.deletedAt, restoredAt: changeTime(Math.max(now, d.deletedAt + 1)) };
}
