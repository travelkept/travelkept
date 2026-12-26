import { describe, expect, it } from "vitest";
import type { TripId } from "../src/domain";
import { fakeRemoteTrips, type FakeRemoteTrips } from "../src/providers";
import { answerQuestion, countWaiting, keptOnDevice, pendingQuestion, signingIn } from "../src/storage";
import { addTrip, allFiles, ana, clock, contentsOf, copyOf, device, edit, logOf, nameOf, photoOf, tripFiles, writesIn, type Device } from "./sync-devices";

// The sync run moving a trip's photos, the PR 4 plan ("faster first upload, photo progress") and its
// revisions: a trip's photos go 4 at a time, each through the run's own retry while Drive is busy;
// trip.json is written only once every photo is in (spec/features/sync.md, "Failure": "photos before
// the trip.json that names them"); a failure partway lets every transfer settle, then ends the run,
// and nothing is written after the run returns or after signing out; the run's progress counts the
// current trip's photos to send or fetch, not renames or removals, Downloading then Uploading, each
// from 0. The request count and the 4-at-a-time bound through the real Drive code are in
// tests/drive-transfers.test.ts; what the panel shows is in tests/e2e/both-sync.spec.ts.
//
// The surface these tests expect, beyond tests/sync-devices.ts:
//
//   interface PhotoProgress { trip: TripId; dir: "up" | "down"; done: number; total: number }
//   SyncOptions.onProgress?: (done: number, total: number, photos?: PhotoProgress) => void
//     // done and total count trips, as before; `photos` is given while a trip's photos move

const t1 = "trip-1";
const t2 = "trip-2";
const synced = { kind: "synced", skipped: [] };
const tick = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const failure = (kind: string) => Object.assign(new Error(`${kind} (test)`), { name: "RemoteError", kind });

type PhotoProgress = { trip: string; dir: "up" | "down"; done: number; total: number };

/**
 * Makes `drive`'s photo transfers take a while, so several can be under way at once, and records
 * when each starts and ends. `fails` makes the call with that number (from 1) fail at once.
 */
function paced(drive: FakeRemoteTrips, { ms = 15, fails }: { ms?: number; fails?: number } = {}) {
  const events: string[] = [];
  let calls = 0;
  let inFlight = 0;
  let most = 0;
  for (const op of ["writePhoto", "readPhoto"] as const) {
    const inner = drive[op].bind(drive) as (...args: unknown[]) => Promise<unknown>;
    (drive as unknown as Record<string, unknown>)[op] = async (...args: unknown[]) => {
      calls += 1;
      const n = calls;
      const what = `${op} ${String(args[1])}`;
      events.push(`start ${what}`);
      inFlight += 1;
      most = Math.max(most, inFlight);
      try {
        if (n === fails) throw failure("server");
        // Later calls take a little longer, so they finish in a different order than they started.
        await tick(ms + (n % 3) * 5);
        return await inner(...args);
      } finally {
        inFlight -= 1;
        events.push(`end ${what}`);
      }
    };
  }
  for (const op of ["writeRecord", "writeDeleted"] as const) {
    const inner = drive[op].bind(drive) as (...args: unknown[]) => Promise<unknown>;
    (drive as unknown as Record<string, unknown>)[op] = (...args: unknown[]) => {
      events.push(`start ${op} ${String(args[0])}`);
      return inner(...args);
    };
  }
  return { events, most: () => most };
}

/** A device whose trip-1 has `photos` photos, never synced. */
async function oneTrip(photos: number) {
  const time = clock();
  const drive = fakeRemoteTrips();
  const a = device("a", time);
  const contents = await addTrip(a, t1, "Japan", photos);
  return { time, drive, a, contents };
}

describe("photos moving several at once", () => {
  it("sends a trip's photos several at once, never more than 4", async () => {
    const { drive, a } = await oneTrip(10);
    const pace = paced(drive);
    expect(await a.sync(drive)).toEqual(synced);
    expect(pace.most()).toBeGreaterThan(1);
    expect(pace.most()).toBeLessThanOrEqual(4);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/photos/`))).toHaveLength(10);
  });

  it("fetches a trip's photos several at once, never more than 4", async () => {
    const { time, drive, a } = await oneTrip(10);
    await a.sync(drive);
    const b = device("b", time);
    const pace = paced(drive);
    expect(await b.sync(drive)).toEqual(synced);
    expect(pace.most()).toBeGreaterThan(1);
    expect(pace.most()).toBeLessThanOrEqual(4);
    expect(await tripFiles(b)).toEqual(await tripFiles(a));
  });

  // spec/features/sync.md, "Failure": a trip.json never names a photo Drive lacks.
  it("writes trip.json only once every photo upload has finished", async () => {
    const { drive, a } = await oneTrip(9);
    const pace = paced(drive);
    await a.sync(drive);
    const record = pace.events.indexOf(`start writeRecord ${t1}`);
    const ends = pace.events.flatMap((e, i) => (e.startsWith("end writePhoto") ? [i] : []));
    expect(ends).toHaveLength(9);
    expect(record).toBeGreaterThan(Math.max(...ends));
  });

  // The plan, rev 2 A4: wait for all to settle, then end with the first failure.
  it("lets every transfer settle when one fails, writes no trip.json, leaves the device as it was, and writes nothing after it returns", async () => {
    const { drive, a } = await oneTrip(10);
    const before = await allFiles(a.folder);
    const pace = paced(drive, { ms: 25, fails: 3 });
    const result = await a.sync(drive);
    expect(result).toMatchObject({ kind: "failed", error: "server" });
    const atReturn = { events: pace.events.length, calls: drive.calls.length };
    // Every transfer started had ended by the time the run returned.
    const started = pace.events.filter((e) => e.startsWith("start writePhoto")).length;
    const ended = pace.events.filter((e) => e.startsWith("end writePhoto")).length;
    expect(ended).toBe(started);
    expect(drive.calls).not.toContain(`writeRecord ${t1}`);
    expect(drive.paths()).not.toContain(`${t1}/trip.json`);
    expect(await allFiles(a.folder)).toEqual(before);

    await tick(200);
    expect(pace.events.length).toBe(atReturn.events);
    expect(drive.calls.length).toBe(atReturn.calls);
  });

  // spec/features/sync.md, "Signing in": "A sync under way writes nothing more."
  it("starts no transfer after signing out partway through a trip's photos, and none ends after it returns", async () => {
    const { drive, a } = await oneTrip(10);
    const pace = paced(drive, { ms: 25 });
    const signOut = new AbortController();
    let at = -1;
    drive.before("writePhoto", () => {
      // The second photo's upload has begun: sign out then.
      drive.before("writePhoto", () => {
        at = pace.events.length;
        signOut.abort();
      });
    });
    expect(await a.sync(drive, { signal: signOut.signal })).toEqual({ kind: "stopped" });
    expect(at).toBeGreaterThan(-1);
    const afterSignOut = pace.events.slice(at);
    expect(afterSignOut.filter((e) => e.startsWith("start "))).toEqual([]);
    const atReturn = pace.events.length;
    const calls = drive.calls.length;
    await tick(200);
    expect(pace.events.length).toBe(atReturn);
    expect(writesIn(drive.calls.slice(calls))).toEqual([]);
    expect(drive.calls).not.toContain(`writeRecord ${t1}`);
  });

  // The plan: "Rate limit → waits and retries by itself", now with uploads at once.
  it("waits and tries again while Drive is busy with photos going at once, and gives up after three tries", async () => {
    const { drive, a } = await oneTrip(8);
    paced(drive);
    const waits: number[] = [];
    const sleep = (ms: number) => { waits.push(ms); return Promise.resolve(); };
    drive.fail("rate", { op: "writePhoto", times: 2 });
    expect(await a.sync(drive, { sleep })).toEqual(synced);
    expect(waits).toHaveLength(2);
    expect(waits.every((ms) => ms > 0)).toBe(true);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/photos/`))).toHaveLength(8);
    expect(drive.paths()).toContain(`${t1}/trip.json`);

    const { drive: busy, a: other } = await oneTrip(8);
    paced(busy);
    busy.fail("rate", { op: "writePhoto" });
    expect(await other.sync(busy, { sleep })).toMatchObject({ kind: "failed", error: "rate" });
    expect(busy.paths()).not.toContain(`${t1}/trip.json`);
  });

  // The plan, rev 2 A3: the device's folder is listed after the downloads, so a photo just fetched
  // from the newer copy is uploaded to the copy kept before the other is removed.
  it("keeps the photos only the newer of two Drive copies held, once the newer copy is removed", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, t1, "Japan", 1);
    await a.sync(drive);
    await b.sync(drive);
    const extras = [7, 8, 9].map((n) => photoOf(t1, `from-b-${String(n)}`, n, 300 + n));
    for (const p of extras) await b.store.savePhoto(p, copyOf(p));
    await edit(b, t1, (c) => ({ ...c, logs: [...c.logs, ...extras.map((p, i) => logOf(t1, p.logId, 300 + 7 + i))], photos: [...c.photos, ...extras] }));
    const bFiles = await allFiles(b.folder);
    drive.addCopy(t1 as TripId, {
      "trip.json": bFiles[`${t1}/trip.json`] ?? "",
      ...Object.fromEntries(extras.map((p) => [`photos/${nameOf(p)}`, `jpeg of b ${p.contentHash.slice(0, 12)}`])),
    });
    paced(drive);

    expect(await a.sync(drive)).toEqual(synced);
    expect((await drive.list()).filter((t) => t.id === t1)).toHaveLength(1);
    for (const p of extras) expect(drive.paths()).toContain(`${t1}/photos/${nameOf(p)}`);
    expect((await contentsOf(a, t1)).photos.map((p) => p.id)).toEqual(expect.arrayContaining(extras.map((p) => p.id)));
  });
});

// The coordinator (PR 4): a request that fails at the network level while online ("network", see
// tests/drive-transfers.test.ts) is tried again as a busy Drive is, 3 tries with waits of about 1 s
// then 2 s through the run's own `sleep`; only then is it "Couldn't reach Google Drive".
describe("a request that fails at the network level while online", () => {
  const sleeps = () => {
    const waits: number[] = [];
    return { waits, sleep: (ms: number) => { waits.push(ms); return Promise.resolve(); } };
  };

  it("is tried again and syncs, showing no failure, when it then goes through", async () => {
    const { drive, a } = await oneTrip(2);
    const { waits, sleep } = sleeps();
    drive.fail("network", { times: 1 });
    expect(await a.sync(drive, { sleep })).toEqual(synced);
    expect(waits).toHaveLength(1);
    expect(drive.paths()).toContain(`${t1}/trip.json`);
  });

  it("is tried again after a failure partway through the photos, and syncs", async () => {
    const { drive, a } = await oneTrip(6);
    const { waits, sleep } = sleeps();
    drive.fail("network", { op: "writePhoto", after: 2, times: 2 });
    expect(await a.sync(drive, { sleep })).toEqual(synced);
    expect(waits.length).toBeGreaterThanOrEqual(1);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/photos/`))).toHaveLength(6);
  });

  it("ends as network after three tries in a row, with waits of about 1 s, then 2 s, through the run's sleep", async () => {
    const { drive, a } = await oneTrip(0);
    const { waits, sleep } = sleeps();
    drive.fail("network");
    const started = Date.now();
    expect(await a.sync(drive, { sleep })).toMatchObject({ kind: "failed", error: "network" });
    // The waits were the injected sleep's, not the clock's.
    expect(Date.now() - started).toBeLessThan(500);
    expect(drive.calls.filter((c) => c === "list")).toHaveLength(3);
    expect(waits).toHaveLength(2);
    const [first = 0, second = 0] = waits;
    expect(first).toBeGreaterThanOrEqual(500);
    expect(first).toBeLessThanOrEqual(1500);
    expect(second).toBeGreaterThanOrEqual(1500);
    expect(second).toBeLessThanOrEqual(3000);
  });

  it("is not tried again when the device is offline", async () => {
    const { drive, a } = await oneTrip(0);
    const { waits, sleep } = sleeps();
    drive.fail("offline");
    expect(await a.sync(drive, { sleep })).toMatchObject({ kind: "failed", error: "offline" });
    expect(waits).toEqual([]);
  });
});

// The coordinator's B: a reload mid-transfer, then Tap to sync, sends only the photos Drive lacks.
describe("a first upload cut short", () => {
  it("sends, at the next run, only the photos Drive does not have yet", async () => {
    const { drive, a } = await oneTrip(10);
    drive.fail("offline", { op: "writePhoto", after: 4 });
    expect(await a.sync(drive)).toMatchObject({ kind: "failed" });
    const inDrive = new Set(drive.paths().filter((p) => p.startsWith(`${t1}/photos/`)).map((p) => p.slice(`${t1}/photos/`.length)));
    expect(inDrive.size).toBeGreaterThan(0);
    expect(inDrive.size).toBeLessThan(10);

    drive.heal();
    drive.calls.length = 0;
    expect(await a.sync(drive)).toEqual(synced);
    const sent = drive.calls.filter((c) => c.startsWith(`writePhoto ${t1} `)).map((c) => c.slice(`writePhoto ${t1} `.length));
    expect(sent).toHaveLength(10 - inDrive.size);
    expect(sent.filter((name) => inDrive.has(name))).toEqual([]);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/photos/`))).toHaveLength(10);
  });
});

describe("the run's photo progress", () => {
  const recorder = () => {
    const seen: { done: number; total: number; photos?: PhotoProgress }[] = [];
    const onProgress = (done: number, total: number, photos?: PhotoProgress) => { seen.push(photos ? { done, total, photos } : { done, total }); };
    return { seen, onProgress, photos: () => seen.flatMap((s) => (s.photos ? [s.photos] : [])) };
  };

  it("counts the current trip's photos to upload, from 0 to all of them", async () => {
    const { drive, a } = await oneTrip(6);
    await addTrip(a, t2, "Osaka");
    const r = recorder();
    await a.sync(drive, { onProgress: r.onProgress });
    const photos = r.photos();
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.every((p) => p.trip === t1 && p.dir === "up" && p.total === 6)).toBe(true);
    expect(photos[0]?.done).toBe(0);
    expect(photos.at(-1)?.done).toBe(6);
    expect(photos.map((p) => p.done)).toEqual([...photos.map((p) => p.done)].sort((x, y) => x - y));
    // Trips are still counted beside it.
    expect(r.seen.at(-1)).toMatchObject({ done: 2, total: 2 });
    expect(r.seen.every((s) => s.total === 2)).toBe(true);
  });

  it("counts the photos to download on a device that pulls the trip", async () => {
    const { time, drive, a } = await oneTrip(5);
    await a.sync(drive);
    const b = device("b", time);
    const r = recorder();
    await b.sync(drive, { onProgress: r.onProgress });
    const photos = r.photos();
    expect(photos.every((p) => p.dir === "down" && p.total === 5)).toBe(true);
    expect(photos[0]?.done).toBe(0);
    expect(photos.at(-1)?.done).toBe(5);
  });

  // The plan, rev 2 A6: renames and removals are not counted.
  it("counts only the photos sent, never a removal", async () => {
    const { drive, a } = await oneTrip(4);
    await a.sync(drive);
    const second = (await contentsOf(a, t1)).photos[1];
    if (!second) throw new Error("no photos");
    const fresh = [11, 12].map((n) => photoOf(t1, `${t1}-log-new-${String(n)}`, n, 500 + n));
    for (const p of fresh) await a.store.savePhoto(p, copyOf(p));
    await edit(a, t1, (c) => ({
      ...c,
      logs: [...c.logs, ...fresh.map((p, i) => logOf(t1, p.logId, 500 + 11 + i))],
      photos: [...c.photos.filter((p) => p.id !== second.id), ...fresh],
    }));
    const r = recorder();
    await a.sync(drive, { onProgress: r.onProgress });
    expect(drive.calls.some((c) => c.startsWith(`removePhotos ${t1}`))).toBe(true);
    const photos = r.photos();
    expect(photos.length).toBeGreaterThan(0);
    expect(photos.every((p) => p.dir === "up" && p.total === 2)).toBe(true);
    expect(photos.at(-1)?.done).toBe(2);
  });

  it("counts nothing for a device that only renames its photos to a merged record", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, t1, "Japan", 3);
    await a.sync(drive);
    await b.sync(drive);
    const base = await contentsOf(a, t1);
    const target = base.photos[0];
    if (!target) throw new Error("no photos");
    const moved = { ...target, time: { ...target.time, instant: target.time.instant + 3_600_000 } };
    await a.store.saveWithPhotoTimes({ contents: { ...base, photos: base.photos.map((p) => (p.id === target.id ? moved : p)) }, unknown: new Map() }, [target.id], async (c) => new Blob([await c.text(), " | a"]), base);
    await a.sync(drive);

    drive.calls.length = 0;
    const r = recorder();
    expect(await b.sync(drive, { onProgress: r.onProgress })).toEqual(synced);
    expect(drive.calls.filter((c) => c.startsWith("readPhoto"))).toEqual([]);
    expect(r.photos().filter((p) => p.total > 0)).toEqual([]);
  });

  it("shows Downloading, then Uploading, each from 0, for a trip that does both", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    const b = device("b", time);
    await addTrip(a, t1, "Japan", 2);
    await a.sync(drive);
    await b.sync(drive);
    const addPhoto = async (dev: Device, n: number) => {
      const p = photoOf(t1, `${t1}-${dev.name}-${String(n)}`, n, 400 + n);
      await dev.store.savePhoto(p, copyOf(p));
      await edit(dev, t1, (c) => ({ ...c, logs: [...c.logs, logOf(t1, p.logId, 400 + n)], photos: [...c.photos, p] }));
    };
    await addPhoto(b, 5);
    await b.sync(drive);
    await addPhoto(a, 6);
    const r = recorder();
    expect(await a.sync(drive, { onProgress: r.onProgress })).toEqual(synced);
    const photos = r.photos();
    const firstUp = photos.findIndex((p) => p.dir === "up");
    const downs = photos.slice(0, firstUp);
    const ups = photos.slice(firstUp);
    expect(firstUp).toBeGreaterThan(0);
    expect(downs.every((p) => p.dir === "down" && p.total === 1)).toBe(true);
    expect(downs[0]?.done).toBe(0);
    expect(downs.at(-1)?.done).toBe(1);
    expect(ups.every((p) => p.dir === "up" && p.total === 1)).toBe(true);
    expect(ups[0]?.done).toBe(0);
    expect(ups.at(-1)?.done).toBe(1);
  });

  it("gives no photo progress for a trip with no photos to move", async () => {
    const { drive, a } = await oneTrip(0);
    await addTrip(a, t2, "Osaka");
    const r = recorder();
    await a.sync(drive, { onProgress: r.onProgress });
    expect(r.photos()).toEqual([]);
    expect(r.seen.at(-1)).toEqual({ done: 2, total: 2 });
  });
});

// The coordinator's C, held pending a user decision on what Keep does next: after Keep at a first
// sign-in a sync runs and Drive gets nothing of those trips; they count as kept, not as waiting.
// PR 4 plan, rev 4: "per-trip 'kept' mark respected by the run, waitingTrips, countWaiting, keptOnDevice".
describe("Keep on this device at a first sign-in", () => {
  it("syncs without sending the device's trips, counting them as kept and not as waiting", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const other = device("ana's phone", time);
    await addTrip(other, "seoul", "Seoul");
    await other.sync(drive);

    const a = device("a", time);
    await addTrip(a, t1, "Japan", 2);
    await addTrip(a, t2, "Osaka");
    const mine = [t1, t2] as TripId[];
    const asked = signingIn(a.state, ana, mine);
    expect(pendingQuestion(asked)).toEqual({ email: ana, trips: 2 });
    a.state = answerQuestion(asked, "keep", mine);

    expect(await a.sync(drive)).toEqual(synced);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`) || p.startsWith(`${t2}/`))).toEqual([]);
    expect(await a.store.tripIds()).toContain("seoul");
    expect(keptOnDevice(a.state, ana, mine)).toBe(2);
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);

    // Nor at a later run, after an edit to one of them.
    await a.store.rename(t1 as TripId, "Japan again");
    expect(await countWaiting(a.store, a.state, ana)).toBe(0);
    expect(await a.sync(drive)).toEqual(synced);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`) || p.startsWith(`${t2}/`))).toEqual([]);
  });

  // spec/features/sync.md, "Signing in": "Trips made after the answer sync with the account."
  it("sends a trip made after Keep, and still none of the kept ones", async () => {
    const time = clock();
    const drive = fakeRemoteTrips();
    const a = device("a", time);
    await addTrip(a, t1, "Japan", 2);
    const kept = [t1 as TripId];
    a.state = answerQuestion(signingIn(a.state, ana, kept), "keep", kept);
    expect(await a.sync(drive)).toEqual(synced);

    await addTrip(a, t2, "Osaka", 1);
    expect(await countWaiting(a.store, a.state, ana)).toBe(1);
    expect(await a.sync(drive)).toEqual(synced);
    expect(drive.paths()).toContain(`${t2}/trip.json`);
    expect(drive.paths().filter((p) => p.startsWith(`${t2}/photos/`))).toHaveLength(1);
    expect(drive.paths().filter((p) => p.startsWith(`${t1}/`))).toEqual([]);
    expect(keptOnDevice(a.state, ana, [t1, t2] as TripId[])).toBe(1);
  });
});
