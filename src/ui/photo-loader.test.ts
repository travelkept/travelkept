import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LogId, Photo, PhotoId, TripId } from "../domain";
import { TripUrls } from "./open-trip";
import { gathered, PhotoLoader } from "./photo-loader";

// Photos fill in after the trip shows, a few at a time, those in view first
// (spec/features/timeline.md, "Photos at both sizes"; spec/features/trips.md, "Several trips",
// "Opening"). Each photo ends as a picture, a missing copy, or a copy that could not be read; none
// is dropped (spec/principles.md). Leaving the trip stops the reading, and a picture that arrives
// after it is let go at once (TripUrls).

afterEach(() => { vi.restoreAllMocks(); });

const zone = { kind: "offset", minutes: 480 } as const;
function photo(n: number): Photo {
  return {
    id: `p${String(n)}` as PhotoId,
    tripId: "trip-1" as TripId,
    logId: `log-${String(n)}` as LogId,
    contentHash: String(n).padStart(64, "0"),
    time: { instant: n * 60_000, zone, zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "absent" },
  };
}
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(i + 1));
const id = (n: number) => `p${String(n)}` as PhotoId;

type Outcome = Blob | undefined | Error;
type Result = { url: string } | { missing: true } | { failed: unknown };

/**
 * A disk the test answers by hand: each read waits until `answer` is called for its photo. It
 * records the order photos were asked for and the most read at once.
 */
function handDisk() {
  const asked: PhotoId[] = [];
  const pending = new Map<PhotoId, (o: Outcome) => void>();
  let reading = 0;
  let most = 0;
  const read = (p: Photo) => {
    asked.push(p.id);
    reading += 1;
    most = Math.max(most, reading);
    return new Promise<Blob | undefined>((resolve, reject) => {
      pending.set(p.id, (o) => {
        reading -= 1;
        pending.delete(p.id);
        if (o instanceof Error) reject(o);
        else resolve(o);
      });
    });
  };
  return {
    read,
    asked,
    most: () => most,
    waiting: () => [...pending.keys()],
    // A rest argument, so that an answer of undefined (no copy) is not taken for no answer given.
    answer: async (photoId: PhotoId, ...given: Outcome[]) => {
      const o = given.length > 0 ? given[0] : new Blob(["jpeg"]);
      const go = pending.get(photoId);
      if (!go) throw new Error(`${photoId} is not being read`);
      go(o);
      await settle();
    },
    answerAll: async () => {
      while (pending.size > 0) {
        for (const go of [...pending.values()]) go(new Blob(["jpeg"]));
        await settle();
      }
    },
  };
}

const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

function loaderWith(limit?: number) {
  const disk = handDisk();
  const urls = new TripUrls();
  const results: [PhotoId, Result][] = [];
  const onResult = (photoId: PhotoId, result: Result) => { results.push([photoId, result]); };
  const loader = limit === undefined ? new PhotoLoader(disk.read, urls, onResult) : new PhotoLoader(disk.read, urls, onResult, limit);
  return { disk, urls, results, loader };
}

describe("PhotoLoader", () => {
  it("reads the photos in the order queued, at most four at once by default", async () => {
    const { disk, loader } = loaderWith();
    loader.queue(photos(10));
    await settle();
    expect(disk.asked).toEqual([1, 2, 3, 4].map(id));

    await disk.answerAll();
    expect(disk.asked).toEqual(photos(10).map((p) => p.id));
    expect(disk.most()).toBe(4);
  });

  it("never reads more at once than its limit", async () => {
    const { disk, loader } = loaderWith(2);
    loader.queue(photos(7));
    await settle();
    expect(disk.waiting()).toHaveLength(2);
    await disk.answer(id(1));
    expect(disk.waiting()).toEqual([id(2), id(3)]);
    await disk.answerAll();
    expect(disk.most()).toBe(2);
  });

  it("reads the preferred photos next, in the order given, before the rest still waiting", async () => {
    const { disk, loader } = loaderWith(1);
    loader.queue(photos(8));
    await settle();
    loader.prefer([id(7), id(5), id(1)]);
    await disk.answerAll();
    // p1 was already being read; p7 and p5 come next, then the rest in their order.
    expect(disk.asked).toEqual([1, 7, 5, 2, 3, 4, 6, 8].map(id));
  });

  it("follows the latest preference", async () => {
    const { disk, loader } = loaderWith(1);
    loader.queue(photos(8));
    await settle();
    loader.prefer([id(3)]);
    loader.prefer([id(8), id(6)]);
    await disk.answerAll();
    expect(disk.asked.slice(0, 4)).toEqual([1, 8, 6, 3].map(id));
  });

  it("does not read again a photo queued twice, or one already done", async () => {
    const { disk, loader, results } = loaderWith();
    loader.queue(photos(3));
    loader.queue(photos(3));
    await disk.answerAll();
    loader.queue(photos(5));
    await disk.answerAll();
    expect(disk.asked).toEqual(photos(5).map((p) => p.id));
    expect(results.map(([p]) => p).sort()).toEqual(photos(5).map((p) => p.id).sort());
  });

  it("ignores a preference for photos it was not given", async () => {
    const { disk, loader } = loaderWith(1);
    loader.queue(photos(3));
    loader.prefer([id(9)]);
    await disk.answerAll();
    expect(disk.asked).toEqual([1, 2, 3].map(id));
  });

  it("gives a picture for a copy read, no copy for one missing, and the error for one that could not be read", async () => {
    const { disk, loader, results } = loaderWith();
    const broken = new Error("The disk could not be read (test)");
    loader.queue(photos(3));
    await settle();
    await disk.answer(id(1), new Blob(["jpeg"]));
    await disk.answer(id(2), undefined);
    await disk.answer(id(3), broken);

    expect(results).toEqual([
      [id(1), { url: expect.stringMatching(/^blob:/) as string }],
      [id(2), { missing: true }],
      [id(3), { failed: broken }],
    ]);
  });

  it("goes on reading the others after a read fails", async () => {
    const { disk, loader, results } = loaderWith(1);
    loader.queue(photos(3));
    await settle();
    await disk.answer(id(1), new Error("The disk could not be read (test)"));
    await disk.answerAll();
    expect(results.map(([p, r]) => [p, "url" in r])).toEqual([[id(1), false], [id(2), true], [id(3), true]]);
  });

  it("makes its pictures' URLs through the trip's URLs, so leaving the trip lets them go", async () => {
    const { disk, loader, results, urls } = loaderWith();
    loader.queue(photos(2));
    await disk.answerAll();
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    urls.revokeAll();
    const made = results.flatMap(([, r]) => ("url" in r ? [r.url] : []));
    expect(made).toHaveLength(2);
    expect(revoked.mock.calls.map(([u]) => u).sort()).toEqual([...made].sort());
  });

  it("reads nothing more once stopped", async () => {
    const { disk, loader } = loaderWith(2);
    loader.queue(photos(6));
    await settle();
    loader.stop();
    await disk.answerAll();
    loader.queue(photos(8));
    loader.prefer([id(7)]);
    await settle();
    expect(disk.asked).toEqual([1, 2].map(id));
  });

  it("lets go at once of a picture that arrives after the trip was left", async () => {
    const { disk, loader, urls } = loaderWith();
    loader.queue(photos(1));
    await settle();
    urls.revokeAll();
    loader.stop();
    const made = vi.spyOn(URL, "createObjectURL");
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    await disk.answer(id(1));
    // No picture is kept: none is made, or each one made is let go at once.
    const kept = made.mock.results.map((r) => r.value as string).filter((url) => !revoked.mock.calls.some(([gone]) => gone === url));
    expect(kept).toEqual([]);
  });

  it("gives every queued photo exactly one result, never more reads at once than its limit, whatever is preferred", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 12 }),
        fc.array(fc.array(fc.integer({ min: 1, max: 15 }), { maxLength: 5 }), { maxLength: 6 }),
        fc.array(fc.constantFrom<"read" | "missing" | "fail">("read", "missing", "fail"), { minLength: 12, maxLength: 12 }),
        async (limit, count, preferences, outcomes) => {
          const { disk, loader, results } = loaderWith(limit);
          loader.queue(photos(count));
          for (const ids of preferences) {
            loader.prefer(ids.map(id));
            const [next] = disk.waiting();
            if (next !== undefined) {
              const kind = outcomes[Number(next.slice(1)) - 1];
              await disk.answer(next, kind === "missing" ? undefined : kind === "fail" ? new Error("test") : new Blob(["jpeg"]));
            }
          }
          await disk.answerAll();
          expect(disk.most()).toBeLessThanOrEqual(limit);
          expect([...disk.asked].sort()).toEqual(photos(count).map((p) => p.id).sort());
          expect(results.map(([p]) => p).sort()).toEqual(photos(count).map((p) => p.id).sort());
        },
      ),
    );
  });
});

describe("gathered", () => {
  it("hands over together what arrives within the wait, and nothing once stopped", () => {
    vi.useFakeTimers();
    try {
      const delivered: number[][] = [];
      const g = gathered<number>(100, (items) => delivered.push(items));
      for (let i = 0; i < 50; i++) g.add(i);
      vi.advanceTimersByTime(100);
      expect(delivered).toEqual([Array.from({ length: 50 }, (_, i) => i)]);
      g.add(50);
      g.stop();
      vi.advanceTimersByTime(100);
      expect(delivered).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
