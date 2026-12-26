import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { changeTime, daysLeft, expired, inRecentlyDeleted, markDeleted, markRestored, mergeDeleted, type Deleted } from "./index";

// Recently deleted on the device: spec/features/trips.md, "Deleting a trip"; spec/features/sync.md,
// "Deleting a trip" and "Conflicts" ("at the same time, the delete wins"); spec/trip-format.md,
// "deleted.json". A trip's bin state is two registers, when it was last deleted and when last
// restored, each merged by taking the later; it is in Recently deleted when deletedAt is not
// before restoredAt, and is removed for good 30 days after deletedAt. What a user sees of it is in
// tests/e2e/both-recently-deleted.spec.ts and tests/e2e/one-recently-deleted.spec.ts.

const DAY = 86_400_000;
const HOUR = 3_600_000;
const t0 = Date.UTC(2026, 11, 1, 9, 0);

const deleted = (deletedAt: number, restoredAt?: number): Deleted =>
  restoredAt === undefined ? { deletedAt: changeTime(deletedAt) } : { deletedAt: changeTime(deletedAt), restoredAt: changeTime(restoredAt) };

/** Small times, so ties between the registers and between copies come up often. */
const anyDeleted = (): fc.Arbitrary<Deleted> =>
  fc.tuple(fc.integer({ min: 0, max: 12 }), fc.option(fc.integer({ min: 0, max: 12 }), { nil: undefined })).map(([d, r]) => deleted(d, r));

/** The same state whether a missing restoredAt is absent or undefined. */
const plain = (d: Deleted) => ({ deletedAt: d.deletedAt, restoredAt: d.restoredAt ?? null });

describe("inRecentlyDeleted", () => {
  it("holds a trip deleted and never restored", () => {
    expect(inRecentlyDeleted(deleted(t0))).toBe(true);
  });

  it("holds a trip deleted after it was last restored", () => {
    expect(inRecentlyDeleted(deleted(t0 + 1, t0))).toBe(true);
  });

  it("does not hold a trip restored after it was last deleted", () => {
    expect(inRecentlyDeleted(deleted(t0, t0 + 1))).toBe(false);
  });

  // sync.md, "Conflicts": "at the same time, the delete wins".
  it("holds a trip deleted and restored at the same time", () => {
    expect(inRecentlyDeleted(deleted(t0, t0))).toBe(true);
  });
});

// trips.md, "Deleting a trip": each entry says "N days left"; after 30 days it is removed for good.
describe("daysLeft and expired", () => {
  it("gives 30 days left to a trip just deleted", () => {
    expect(daysLeft(deleted(t0), t0)).toBe(30);
    expect(expired(deleted(t0), t0)).toBe(false);
  });

  it("still gives 30 days left until a whole day has passed", () => {
    expect(daysLeft(deleted(t0), t0 + DAY - 1)).toBe(30);
    expect(daysLeft(deleted(t0), t0 + DAY)).toBe(29);
  });

  it("gives 1 day left at 29 days and 23 hours", () => {
    expect(daysLeft(deleted(t0), t0 + 29 * DAY + 23 * HOUR)).toBe(1);
    expect(expired(deleted(t0), t0 + 29 * DAY + 23 * HOUR)).toBe(false);
  });

  it("is not expired a moment before 30 days", () => {
    expect(daysLeft(deleted(t0), t0 + 30 * DAY - 1)).toBe(1);
    expect(expired(deleted(t0), t0 + 30 * DAY - 1)).toBe(false);
  });

  it("is expired at 30 days, and after", () => {
    expect(expired(deleted(t0), t0 + 30 * DAY)).toBe(true);
    expect(expired(deleted(t0), t0 + 400 * DAY)).toBe(true);
  });

  // A deletedAt in the future comes from a device whose clock ran ahead: the count is capped.
  it("gives 30 days left, never more, when deletedAt is in the future", () => {
    expect(daysLeft(deleted(t0 + 5 * DAY), t0)).toBe(30);
    expect(expired(deleted(t0 + 5 * DAY), t0)).toBe(false);
  });

  it("counts from deletedAt, whatever an earlier restore", () => {
    expect(daysLeft(deleted(t0 + 10 * DAY, t0), t0 + 10 * DAY)).toBe(30);
  });

  it("is always between 1 and 30 before it expires, and never grows as time passes", () => {
    fc.assert(
      fc.property(fc.integer({ min: -60 * DAY, max: 30 * DAY - 1 }), fc.integer({ min: 0, max: 30 * DAY }), (since, more) => {
        const d = deleted(t0);
        const now = t0 + since;
        const left = daysLeft(d, now);
        expect(Number.isInteger(left)).toBe(true);
        expect(left).toBeGreaterThanOrEqual(1);
        expect(left).toBeLessThanOrEqual(30);
        expect(expired(d, now)).toBe(false);
        if (!expired(d, now + more)) expect(daysLeft(d, now + more)).toBeLessThanOrEqual(left);
      }),
    );
  });
});

// sync.md, "Conflicts": each register is merged by taking the later time
// (spec/implementation-guidelines.md, "Properties", "Sync merge": idempotent, order-independent).
describe("mergeDeleted", () => {
  it("takes the later of each register", () => {
    expect(plain(mergeDeleted(deleted(5, 3), deleted(4, 7)))).toEqual({ deletedAt: 5, restoredAt: 7 });
  });

  it("keeps a restoredAt only one copy has", () => {
    expect(plain(mergeDeleted(deleted(5), deleted(2, 4)))).toEqual({ deletedAt: 5, restoredAt: 4 });
    expect(plain(mergeDeleted(deleted(5), deleted(6)))).toEqual({ deletedAt: 6, restoredAt: null });
  });

  it("is idempotent", () => {
    fc.assert(fc.property(anyDeleted(), (a) => { expect(plain(mergeDeleted(a, a))).toEqual(plain(a)); }));
  });

  it("is commutative", () => {
    fc.assert(fc.property(anyDeleted(), anyDeleted(), (a, b) => { expect(plain(mergeDeleted(a, b))).toEqual(plain(mergeDeleted(b, a))); }));
  });

  it("is associative", () => {
    fc.assert(
      fc.property(anyDeleted(), anyDeleted(), anyDeleted(), (a, b, c) => {
        expect(plain(mergeDeleted(mergeDeleted(a, b), c))).toEqual(plain(mergeDeleted(a, mergeDeleted(b, c))));
      }),
    );
  });

  // "At the same time, the delete wins."
  it("leaves the trip in Recently deleted when one copy's delete and another's restore are at the same time", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 12 }), (t, earlier) => {
        const restored = deleted(Math.min(earlier, t - 1), t);
        expect(inRecentlyDeleted(mergeDeleted(deleted(t), restored))).toBe(true);
      }),
    );
  });

  it("puts the trip in Recently deleted exactly when the latest delete is not before the latest restore", () => {
    fc.assert(
      fc.property(anyDeleted(), anyDeleted(), (a, b) => {
        const latestDelete = Math.max(a.deletedAt, b.deletedAt);
        const latestRestore = Math.max(a.restoredAt ?? -Infinity, b.restoredAt ?? -Infinity);
        expect(inRecentlyDeleted(mergeDeleted(a, b))).toBe(latestDelete >= latestRestore);
      }),
    );
  });
});

// trips.md, "Deleting a trip"; sync.md, "Deleting a trip" ("Edits after a delete" and restoring):
// a delete or a restore made on a device is stamped so it beats the state it was made from, even
// when that device's clock is behind the one that wrote that state: max(now, other + 1 ms).
describe("markDeleted and markRestored", () => {
  it("stamps the first delete of a trip with now", () => {
    expect(plain(markDeleted(undefined, t0))).toEqual({ deletedAt: t0, restoredAt: null });
    expect(inRecentlyDeleted(markDeleted(undefined, t0))).toBe(true);
  });

  it("stamps a restore with now, keeping when it was deleted", () => {
    expect(plain(markRestored(deleted(t0), t0 + HOUR))).toEqual({ deletedAt: t0, restoredAt: t0 + HOUR });
  });

  it("stamps a delete again after a restore with now, keeping when it was restored", () => {
    expect(plain(markDeleted(deleted(t0, t0 + HOUR), t0 + DAY))).toEqual({ deletedAt: t0 + DAY, restoredAt: t0 + HOUR });
  });

  // A trip deleted on a phone whose clock is ahead, restored on a laptop whose clock is behind.
  it("stamps a restore one millisecond after the delete when this device's clock is behind it", () => {
    const fromPhone = deleted(t0 + HOUR);
    const restored = markRestored(fromPhone, t0);
    expect(plain(restored)).toEqual({ deletedAt: t0 + HOUR, restoredAt: t0 + HOUR + 1 });
    expect(inRecentlyDeleted(restored)).toBe(false);
  });

  it("stamps a delete one millisecond after the restore when this device's clock is behind it", () => {
    const restoredElsewhere = deleted(t0 - DAY, t0 + HOUR);
    const again = markDeleted(restoredElsewhere, t0);
    expect(plain(again)).toEqual({ deletedAt: t0 + HOUR + 1, restoredAt: t0 + HOUR });
    expect(inRecentlyDeleted(again)).toBe(true);
  });

  it("stamps a restore of a trip deleted and restored at the same time after that time", () => {
    expect(plain(markRestored(deleted(t0, t0), t0 - DAY))).toEqual({ deletedAt: t0, restoredAt: t0 + 1 });
  });

  it("makes a restore win over the state it was made from, and any older copy, in any order, whatever the clock", () => {
    fc.assert(
      fc.property(anyDeleted(), anyDeleted(), fc.integer({ min: -5, max: 20 }), (seen, older, now) => {
        const base = mergeDeleted(seen, older);
        fc.pre(inRecentlyDeleted(base));
        const restored = markRestored(base, now);
        expect(inRecentlyDeleted(restored)).toBe(false);
        expect(inRecentlyDeleted(mergeDeleted(restored, older))).toBe(false);
        expect(inRecentlyDeleted(mergeDeleted(seen, restored))).toBe(false);
      }),
    );
  });

  it("makes a delete win over the state it was made from, and any older copy, in any order, whatever the clock", () => {
    fc.assert(
      fc.property(fc.option(anyDeleted(), { nil: undefined }), anyDeleted(), fc.integer({ min: -5, max: 20 }), (seen, older, now) => {
        const base = seen === undefined ? undefined : mergeDeleted(seen, older);
        const again = markDeleted(base, now);
        expect(inRecentlyDeleted(again)).toBe(true);
        if (base !== undefined) expect(inRecentlyDeleted(mergeDeleted(older, again))).toBe(true);
      }),
    );
  });

  it("changes only its own register, and moves it forward", () => {
    fc.assert(
      fc.property(anyDeleted(), fc.integer({ min: -5, max: 20 }), (d, now) => {
        if (inRecentlyDeleted(d)) {
          const restored = markRestored(d, now);
          expect(restored.deletedAt).toBe(d.deletedAt);
          expect(restored.restoredAt ?? -Infinity).toBeGreaterThan(d.restoredAt ?? -Infinity);
        } else {
          const again = markDeleted(d, now);
          expect(again.restoredAt ?? null).toBe(d.restoredAt ?? null);
          expect(again.deletedAt).toBeGreaterThan(d.deletedAt);
        }
      }),
    );
  });
});
