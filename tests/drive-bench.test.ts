import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { TripId } from "../src/domain";
import { googleDrive } from "../src/providers";
import { syncTrips } from "../src/storage";
import { driveMock, type DriveMock } from "./drive-mock";
import { ana, clock, contentsOf, device, edit, logOf, photoOf, type Clock, type Device } from "./sync-devices";

// What a sync costs, printed as a table to compare one version of the app with another:
// `npm run test -- drive-bench --disableConsoleIntercept`. Nothing here judges a time or a count,
// since the bound on requests is in tests/drive-transfers.test.ts. Time is simulated, so the
// numbers do not depend on the machine.

const PHOTO_BYTES = 300_000;

interface Line {
  latencyMs: number;
  /** Bytes a second that request bodies share going up, and response bodies coming down. */
  up?: number;
  down?: number;
}
const FAST: Line = { latencyMs: 300 };
/** About 1 Mbit/s up and 5 Mbit/s down. */
const MOBILE: Line = { latencyMs: 600, up: 125_000, down: 625_000 };

/** One direction of a line, its bandwidth shared by all the bodies on their way. */
function pipe(bytesPerSecond: number | undefined, now: () => number) {
  let moving: { left: number; done: () => void }[] = [];
  const rate = () => (bytesPerSecond ?? 0) / 1000 / Math.max(moving.length, 1);
  return {
    send: (size: number) => new Promise<void>((done) => {
      if (bytesPerSecond === undefined || size === 0) done();
      else moving.push({ left: size, done });
    }),
    busy: () => moving.length > 0,
    /** When each body would be through if no other joined or left. */
    ends: () => moving.map((m) => now() + m.left / rate()),
    pass(ms: number) {
      const sent = ms * rate();
      for (const m of moving) m.left -= sent;
      // Less than a byte left is the rounding of the division, not something still to send.
      const through = moving.filter((m) => m.left < 1);
      moving = moving.filter((m) => m.left >= 1);
      for (const m of through) m.done();
    },
  };
}

/**
 * A fetch on a simulated line: a request's body goes up, then it waits the latency, the mock
 * answers it and the answer's body comes down. The clock moves only once nothing else can run, so
 * requests sent together overlap.
 */
function lineTo(mock: DriveMock, { latencyMs, up, down }: Line) {
  let now = 0;
  let inFlight = 0;
  let most = 0;
  let requests = 0;
  const due: { at: number; resolve: () => void }[] = [];
  const upward = pipe(up, () => now);
  const downward = pipe(down, () => now);
  const fetch: typeof globalThis.fetch = async (input, init) => {
    requests += 1;
    inFlight += 1;
    most = Math.max(most, inFlight);
    const body = init?.body;
    const size = body instanceof Blob ? body.size : typeof body === "string" ? Buffer.byteLength(body) : 0;
    try {
      await upward.send(size);
      await new Promise<void>((resolve) => { due.push({ at: now + latencyMs, resolve }); });
      const response = await mock.fetch(input, init);
      if (down !== undefined) await downward.send((await response.clone().arrayBuffer()).byteLength);
      return response;
    } finally {
      inFlight -= 1;
    }
  };
  const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
  const step = () => {
    const at = Math.min(...due.map((d) => d.at), ...upward.ends(), ...downward.ends());
    const passed = at - now;
    now = at;
    upward.pass(passed);
    downward.pass(passed);
    for (const d of due.filter((x) => x.at <= at)) {
      due.splice(due.indexOf(d), 1);
      d.resolve();
    }
  };
  async function run<T>(work: Promise<T>): Promise<T> {
    let settled = false;
    const isSettled = () => settled;
    work.then(() => { settled = true; }, () => { settled = true; });
    let idle = 0;
    while (!isSettled()) {
      for (let i = 0; i < 25 && !isSettled(); i += 1) await turn();
      if (isSettled()) break;
      if (due.length === 0 && !upward.busy() && !downward.busy()) {
        idle += 1;
        if (idle > 5000) throw new Error("the run waits on something other than Drive");
        continue;
      }
      idle = 0;
      step();
    }
    return work;
  }
  return { fetch, run, cost: () => ({ requests, most, seconds: now / 1000 }) };
}

async function makeTrip(dev: Device, id: string, count: number): Promise<void> {
  const base = await dev.store.create({ id: id as TripId, name: id, homeZone: { kind: "iana", name: "Asia/Tokyo" } });
  const logs = Array.from({ length: count }, (_, n) => logOf(id, `${id}-log-${String(n)}`, n * 10));
  const photos = logs.map((log, n) => {
    const hash = createHash("sha256").update(`${id} ${String(n)}`).digest("hex");
    return { ...photoOf(id, log.id, n), id: `photo-${hash}` as ReturnType<typeof photoOf>["id"], contentHash: hash };
  });
  for (const p of photos) await dev.store.savePhoto(p, new Blob([new Uint8Array(PHOTO_BYTES)]));
  await dev.store.save({ contents: { ...base, logs, photos }, unknown: new Map() }, base);
}

/** One sync of `dev`, on `line` when given and otherwise at no cost, as the setting up of a case is. */
async function sync(dev: Device, mock: DriveMock, time: Clock, line?: Line) {
  const link = lineTo(mock, line ?? { latencyMs: 0 });
  const remote = googleDrive(() => mock.token, { fetch: line ? link.fetch : mock.fetch });
  const work = syncTrips(dev.store, remote, dev.state, {
    account: ana,
    now: time.now,
    newTripId: () => "made" as TripId,
    rewriteCopy: (copy) => Promise.resolve(copy),
    sleep: () => Promise.resolve(),
  });
  const { state, result } = line ? await link.run(work) : await work;
  dev.state = state;
  expect(result).toEqual({ kind: "synced", skipped: [] });
  return link.cost();
}

interface Case {
  name: string;
  /** Sets the case up and gives the device whose next sync is measured. */
  setUp: (mock: DriveMock, time: Clock) => Promise<Device>;
}

const uploading = (count: number) => async (_mock: DriveMock, time: Clock) => {
  const dev = device("a", time);
  await makeTrip(dev, "trip-1", count);
  return dev;
};

const synced = async (mock: DriveMock, time: Clock, trips: [string, number][]) => {
  const dev = device("a", time);
  for (const [id, count] of trips) await makeTrip(dev, id, count);
  await sync(dev, mock, time);
  return dev;
};

const CASES: Case[] = [
  { name: "First upload, 28 photos", setUp: uploading(28) },
  { name: "First upload, 150 photos", setUp: uploading(150) },
  {
    name: "First download, 150 photos",
    setUp: async (mock, time) => {
      await synced(mock, time, [["trip-1", 150]]);
      return device("b", time);
    },
  },
  { name: "3 trips, nothing changed", setUp: (mock, time) => synced(mock, time, [["trip-1", 28], ["trip-2", 28], ["trip-3", 28]]) },
  {
    name: "One log edited, 150-photo trip",
    setUp: async (mock, time) => {
      const dev = await synced(mock, time, [["trip-1", 150]]);
      const [first] = (await contentsOf(dev, "trip-1")).logs;
      await edit(dev, "trip-1", (c) => ({ ...c, logs: c.logs.map((l) => (l.id === first?.id ? { ...l, note: "Lunch" } : l)) }));
      return dev;
    },
  },
];

describe("what a sync costs", () => {
  const rows: string[] = [];
  afterAll(() => {
    console.log([
      "| Case | Drive requests | Most at once | 300 ms a request | Slow mobile |",
      "|---|---:|---:|---:|---:|",
      ...rows,
      "",
      "Slow mobile: 600 ms a request, 1 Mbit/s up, 5 Mbit/s down, photos of 300 KB.",
    ].join("\n"));
  });

  it.each(CASES)("$name", { timeout: 300_000 }, async ({ name, setUp }) => {
    const measured = [];
    for (const line of [FAST, MOBILE]) {
      const mock = driveMock({ pageSize: 1000 });
      const time = clock();
      measured.push(await sync(await setUp(mock, time), mock, time, line));
    }
    const [fast, mobile] = measured;
    rows.push(`| ${name} | ${String(fast?.requests)} | ${String(fast?.most)} | ${String(fast?.seconds.toFixed(1))} s | ${String(mobile?.seconds.toFixed(1))} s |`);
  });
});
