import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { changeTime, type TripContents, type TripId } from "../src/domain";
import { googleDrive } from "../src/providers";
import { syncTrips } from "../src/storage";
import { driveMock, type DriveMock } from "./drive-mock";
import { ana, clock, copyOf, device, logOf, photoOf, type Device } from "./sync-devices";

// A first upload through the real Drive code (src/providers/google-drive.ts) against
// tests/drive-mock.ts, which answers as Drive's v3 REST API does: the PR 4 plan ("faster first
// upload"), from the user's first real test, where one trip of 28 photos sat on "Syncing 0 of 1" for
// long. spec/features/sync.md, "Failure": photos before the trip.json that names them.
//
// What the plan settles, and these tests hold the code to:
// - the listing at the start of a run is the run's index of photos: a photo's lookup, and its
//   absence in a folder listed this run, is answered from it, never by a query per photo;
// - folder lookups and creates are shared per path, so callers at once make one folder;
// - a trip's photos go 4 at a time, never more;
// - deleted.json, the removal records and trip.json are still looked up fresh when written, so
//   another device's write between the listing and ours is never doubled or lost.
//
// Wall time is simulated: every request waits 300 ms of a clock the test moves, so the number does
// not depend on the machine and the suite does not wait for it. `npm run test -- drive-transfers`
// prints the request count and that time, for the before and after of the pull request.

const LATENCY_MS = 300;
const PHOTOS = 28;
/** list + trip and photos folders + 28 uploads + trip.json (lookup, upload) + a read back, with some room. */
const MOST_REQUESTS = 40;
const AT_ONCE = 4;

const trip = "trip-1" as TripId;
const blob = (text: string) => new Blob([text]);

/**
 * A fetch that holds every request `ms` of a simulated clock before the mock answers it, and a
 * driver that moves that clock only once nothing else can run, so requests sent together overlap.
 */
function slowDrive(mock: DriveMock, ms = LATENCY_MS) {
  let now = 0;
  let inFlight = 0;
  let most = 0;
  const due: { at: number; resolve: () => void }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    try {
      await new Promise<void>((resolve) => { due.push({ at: now + ms, resolve }); });
      return await mock.fetch(input, init);
    } finally {
      inFlight -= 1;
    }
  };
  const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
  async function run<T>(work: Promise<T>): Promise<T> {
    let settled = false;
    const isSettled = () => settled;
    work.then(() => { settled = true; }, () => { settled = true; });
    let idle = 0;
    while (!isSettled()) {
      // Let whatever is not waiting on Drive run first: the next requests start "at once".
      for (let i = 0; i < 25 && !isSettled(); i += 1) await turn();
      if (isSettled()) break;
      if (due.length === 0) {
        idle += 1;
        if (idle > 2000) throw new Error("the run waits on something other than Drive");
        continue;
      }
      idle = 0;
      const at = Math.min(...due.map((d) => d.at));
      now = at;
      for (const d of due.filter((x) => x.at === at)) {
        due.splice(due.indexOf(d), 1);
        d.resolve();
      }
    }
    return work;
  }
  return { fetch, run, elapsed: () => now, most: () => most };
}

/** A photo whose hash is its own, for as many photos as a trip needs (sync-devices' repeat after 16). */
function nthPhoto(id: string, log: string, n: number) {
  const hash = createHash("sha256").update(`${id} ${String(n)}`).digest("hex");
  return { ...photoOf(id, log, n), id: `photo-${hash}` as ReturnType<typeof photoOf>["id"], contentHash: hash };
}

/** Makes trip `id` on `dev` with `count` photos, each in a log of its own. */
async function tripWithPhotos(dev: Device, id: string, count: number): Promise<TripContents> {
  const base = await dev.store.create({ id: id as TripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } });
  const logs = Array.from({ length: count }, (_, n) => logOf(id, `${id}-log-${String(n)}`, n * 10));
  const shots = logs.map((log, n) => nthPhoto(id, log.id, n));
  for (const p of shots) await dev.store.savePhoto(p, copyOf(p));
  return dev.store.save({ contents: { ...base, logs, photos: shots }, unknown: new Map() }, base);
}

/** A device with one trip of `count` photos, its first upload through googleDrive with simulated latency. */
async function firstUpload(count = PHOTOS) {
  const time = clock();
  const dev = device("a", time);
  await tripWithPhotos(dev, trip, count);
  const mock = driveMock({ pageSize: 100 });
  const slow = slowDrive(mock);
  const remote = googleDrive(() => mock.token, { fetch: slow.fetch });
  const { result } = await slow.run(syncTrips(dev.store, remote, dev.state, {
    account: ana,
    now: time.now,
    newTripId: () => "made" as TripId,
    rewriteCopy: (copy) => Promise.resolve(copy),
    sleep: () => Promise.resolve(),
  }));
  return { mock, slow, result };
}

const photoUploads = (mock: DriveMock) => mock.requests.filter((r) => r.method === "POST" && r.url.pathname.startsWith("/upload/") && /"name":"[^"]+\.jpg"/.test(r.body));

describe("a first upload of one trip of 28 photos", () => {
  it("reports its request count and its wall time at 300 ms a request", async () => {
    const { mock, slow, result } = await firstUpload();
    expect(result).toEqual({ kind: "synced", skipped: [] });
    console.log(`[first upload, ${String(PHOTOS)} photos] ${String(mock.requests.length)} requests, ${(slow.elapsed() / 1000).toFixed(1)} s at ${String(LATENCY_MS)} ms a request, at most ${String(slow.most())} at once`);
    expect(photoUploads(mock)).toHaveLength(PHOTOS);
  });

  // The plan, item 2: no query per photo, no folder walked again per photo.
  it(`makes at most ${String(MOST_REQUESTS)} requests`, async () => {
    const { mock } = await firstUpload();
    expect(mock.requests.length).toBeLessThanOrEqual(MOST_REQUESTS);
    expect(mock.paths().filter((p) => p.startsWith(`${trip}/photos/`) && p.endsWith(".jpg"))).toHaveLength(PHOTOS);
    expect(mock.paths()).toContain(`${trip}/trip.json`);
  });

  // The plan, item 3: photo uploads go 4 at a time.
  it("sends several photos at once, never more than 4", async () => {
    const { slow } = await firstUpload();
    expect(slow.most()).toBeGreaterThan(1);
    expect(slow.most()).toBeLessThanOrEqual(AT_ONCE);
  });

  it("writes trip.json only after every photo has been uploaded", async () => {
    const { mock } = await firstUpload(9);
    const record = mock.requests.findIndex((r) => r.method === "POST" && r.url.pathname.startsWith("/upload/") && r.body.includes('"name":"trip.json"'));
    const photos = mock.requests.flatMap((r, i) => (photoUploads(mock).includes(r) ? [i] : []));
    expect(photos).toHaveLength(9);
    expect(record).toBeGreaterThan(Math.max(...photos));
  });
});

describe("googleDrive's calls made at once", () => {
  // The plan, rev 2 A1: folder lookups and creates are shared per path.
  it.each([["after the run's listing", true], ["with no listing", false]] as const)("makes one trip folder and one photos folder for four first uploads at once, %s", async (_when, listed) => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    if (listed) await remote.list();
    const names = ["a", "b", "c", "d"].map((x, n) => `2026-10-22_13-21-1${String(n)}_${x.repeat(12)}.jpg`);
    await Promise.all(names.map((name) => remote.writePhoto(trip, name, blob(name))));
    expect(mock.foldersNamed(trip)).toHaveLength(1);
    expect(mock.paths().filter((p) => p === `${trip}/photos/`)).toHaveLength(1);
    expect(mock.paths().filter((p) => p.endsWith(".jpg")).sort()).toEqual(names.map((n) => `${trip}/photos/${n}`).sort());
  });

  // The plan, rev 2 A2: a rename moves the photo in the run's index.
  it("leaves one file with the new contents when a photo is renamed, then written again under its new name", async () => {
    const mock = driveMock();
    const photos = mock.folderAt(`${trip}/photos`);
    const from = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
    const to = "2026-10-22_14-21-19_3f9a1c2e04d7.jpg";
    mock.addFile(from, photos, "old bytes");
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.list();
    await remote.renamePhoto(trip, from, to);
    await remote.writePhoto(trip, to, blob("new bytes"));
    expect(mock.paths().filter((p) => p.endsWith(".jpg"))).toEqual([`${trip}/photos/${to}`]);
    expect(mock.text(`${trip}/photos/${to}`)).toBe("new bytes");
  });

  it("writes a photo again in place after the listing named it, never as a second file", async () => {
    const mock = driveMock();
    const name = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
    mock.addFile(name, mock.folderAt(`${trip}/photos`), "old bytes");
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.list();
    await remote.writePhoto(trip, name, blob("new bytes"));
    expect(mock.paths().filter((p) => p.endsWith(".jpg"))).toEqual([`${trip}/photos/${name}`]);
    expect(mock.text(`${trip}/photos/${name}`)).toBe("new bytes");
  });
});

// The plan, rev 2 A5: the index is for photos only.
describe("what googleDrive still looks up fresh", () => {
  it("writes deleted.json over the one another device wrote after the listing, never beside it", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writeRecord(trip, blob("{}"), undefined);
    await remote.list();
    mock.addFile("deleted.json", mock.folderAt(trip), "from the other device");
    await remote.writeDeleted(trip, blob("from here"));
    expect(mock.paths().filter((p) => p === `${trip}/deleted.json`)).toHaveLength(1);
    expect(mock.text(`${trip}/deleted.json`)).toBe("from here");
  });

  it("writes a removal record over the one another device wrote after the listing, never beside it", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.list();
    await remote.listRemovals();
    mock.addFile(`${trip}.json`, mock.folderAt("removed"), JSON.stringify({ schemaVersion: 1, id: trip, at: "2026-12-01T00:00:00.000Z" }));
    await remote.writeRemoval({ id: trip, at: changeTime(Date.UTC(2026, 11, 2)) });
    expect(mock.paths().filter((p) => p === `removed/${trip}.json`)).toHaveLength(1);
    expect(mock.text(`removed/${trip}.json`)).toContain("2026-12-02");
  });

  it("says trip.json changed when another device wrote it after the listing, writing nothing", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writePhoto(trip, "2026-10-22_13-21-19_3f9a1c2e04d7.jpg", blob("a"));
    const listed = await remote.list();
    expect(listed.find((t) => t.id === trip)?.record).toBeUndefined();
    mock.addFile("trip.json", mock.folderAt(trip), "from the other device");
    expect(await remote.writeRecord(trip, blob("from here"), undefined)).toBe("changed");
    expect(mock.text(`${trip}/trip.json`)).toBe("from the other device");
    expect(mock.paths().filter((p) => p === `${trip}/trip.json`)).toHaveLength(1);
  });
});

// PM decision (05:44-05:45): a Drive request that throws while the browser says it is online is not
// offline. "Pending: offline" only when navigator.onLine is false; otherwise "Couldn't reach Google
// Drive", with details naming the error and the request. The planned kind for it is "network".
describe("a request that throws", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const throwing: typeof fetch = () => Promise.reject(new TypeError("Failed to fetch"));

  it("is offline when the browser says it is offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const remote = googleDrive(() => "ya29.test-token", { fetch: throwing });
    await expect(remote.list()).rejects.toMatchObject({ kind: "offline" });
  });

  it("is not offline while the browser says it is online, and names the error and the request", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const remote = googleDrive(() => "ya29.test-token", { fetch: throwing });
    const error = await remote.writePhoto(trip, "2026-10-22_13-21-19_3f9a1c2e04d7.jpg", blob("a")).then(() => undefined, (e: unknown) => e as { kind?: string; message?: string });
    expect(error?.kind).toBe("network");
    expect(error?.message).toContain("TypeError");
    expect(error?.message).toContain("Failed to fetch");
    // Which request: its method and where it went.
    expect(error?.message).toMatch(/(GET|POST|PATCH|DELETE) https:\/\/www\.googleapis\.com\//);
  });

  it("is not offline while online when it throws partway through a run's requests", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writeRecord(trip, blob("{}"), undefined);
    mock.fail({ network: true });
    await expect(remote.list()).rejects.toMatchObject({ kind: "network" });
    mock.heal();
    expect((await remote.list()).map((t) => t.id)).toEqual([trip]);
  });
});

// Drive carries a write out and the connection drops before its answer: the run tries again, and
// must find what the first try made rather than make it twice.
describe("a write whose answer is lost", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  async function uploadLosing(match: (mock: DriveMock) => (method: string, url: URL) => boolean) {
    vi.stubGlobal("navigator", { onLine: true });
    const time = clock();
    const dev = device("a", time);
    await tripWithPhotos(dev, trip, 3);
    const mock = driveMock({ pageSize: 100 });
    mock.fail({ lost: true }, { times: 1, match: match(mock) });
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    const sync = async () => {
      const { state, result } = await syncTrips(dev.store, remote, dev.state, {
        account: ana,
        now: time.now,
        newTripId: () => "made" as TripId,
        rewriteCopy: (copy) => Promise.resolve(copy),
        sleep: () => Promise.resolve(),
      });
      dev.state = state;
      return result;
    };
    return { mock, sync };
  }

  /** The nth request (from 1) that `is` accepts. */
  const nth = (n: number, is: (method: string, url: URL, body: string) => boolean) => (mock: DriveMock) => {
    let seen = 0;
    return (method: string, url: URL) => is(method, url, mock.requests.at(-1)?.body ?? "") && (seen += 1) === n;
  };
  const uploadOf = (name: RegExp) => (method: string, url: URL, body: string) => method === "POST" && url.pathname.startsWith("/upload/") && name.test(body);
  const folderCreate = (method: string, url: URL) => method === "POST" && url.pathname === "/drive/v3/files";

  const oneOfEach = (mock: DriveMock) => {
    const paths = mock.paths();
    expect(paths).toEqual([...new Set(paths)]);
    expect(paths.filter((p) => p.endsWith(".jpg"))).toHaveLength(3);
    expect(mock.foldersNamed(trip)).toHaveLength(1);
  };

  it("leaves one file when a photo's upload is tried again", async () => {
    const { mock, sync } = await uploadLosing(nth(1, uploadOf(/\.jpg"/)));
    expect(await sync()).toEqual({ kind: "synced", skipped: [] });
    oneOfEach(mock);
  });

  it.each([["trip", 1], ["photos", 2]])("leaves one folder when making the %s folder is tried again", async (_which, n) => {
    const { mock, sync } = await uploadLosing(nth(n, folderCreate));
    expect(await sync()).toEqual({ kind: "synced", skipped: [] });
    oneOfEach(mock);
    expect(mock.paths()).toContain(`${trip}/photos/`);
  });

  it("leaves one trip.json when its write is tried again, saying it changed, and agrees at the next run", async () => {
    const { mock, sync } = await uploadLosing(nth(1, uploadOf(/"name":"trip\.json"/)));
    expect(await sync()).toMatchObject({ kind: "synced", skipped: [{ id: trip, reason: "changed" }] });
    expect(mock.paths().filter((p) => p === `${trip}/trip.json`)).toHaveLength(1);
    expect(await sync()).toEqual({ kind: "synced", skipped: [] });
    oneOfEach(mock);
    expect(mock.paths().filter((p) => p === `${trip}/trip.json`)).toHaveLength(1);
  });
});

// The index is for photos only: the trip's folder is asked for afresh, so one another device made
// after our listing is used rather than made again.
describe("a trip folder another device made after the listing", () => {
  const names = ["a", "b", "c", "d"].map((x, n) => `2026-10-22_13-21-1${String(n)}_${x.repeat(12)}.jpg`);

  it.each([["with nothing in it", trip], ["with its photos folder", `${trip}/photos`]])("is found, %s, and not made again", async (_what, made) => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.list();
    mock.folderAt(made);
    await Promise.all(names.map((name) => remote.writePhoto(trip, name, blob(name))));
    expect(mock.foldersNamed(trip)).toHaveLength(1);
    expect(mock.paths().filter((p) => p === `${trip}/photos/`)).toHaveLength(1);
  });

  it("is asked for once for all the trip's photos", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.list();
    await Promise.all(names.slice(0, 2).map((name) => remote.writePhoto(trip, name, blob(name))));
    await Promise.all(names.slice(2).map((name) => remote.writePhoto(trip, name, blob(name))));
    const asked = mock.requests.filter((r) => r.method === "GET" && (r.url.searchParams.get("q") ?? "").includes(`name = '${trip}'`));
    expect(asked).toHaveLength(1);
  });
});

describe("a request that is never answered", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("is given up on after 60 s, as Drive not answering", async () => {
    vi.useFakeTimers();
    const remote = googleDrive(() => "ya29.test-token", { fetch: () => new Promise<Response>(() => undefined) });
    let ended: unknown;
    void remote.list().catch((e: unknown) => { ended = e; });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(ended).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toMatchObject({ kind: "server", message: "Google Drive did not answer within 60 s" });
  });
});
