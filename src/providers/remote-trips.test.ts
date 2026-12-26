import { describe, expect, it, onTestFinished, vi } from "vitest";
import { driveMock, FOLDER, type DriveMock } from "../../tests/drive-mock";
import { changeTime, type TripId } from "../domain";
import { fakeRemoteTrips, googleDrive, type FakeRemoteTrips, type RemoteTrips } from "./index";

// Where synced trips are kept: spec/features/sync.md, "What is stored in Drive"; spec/drive-spike.md,
// "The app's space in Drive"; spec/trip-format.md, "Layout". Remote storage is an interface named
// for what it does, keeping and fetching a trip's record, its deletion and its photos
// (spec/implementation-guidelines.md, "Structure"), with an in-memory fake beside the real Drive
// one, and the same contract runs against both so the fake cannot drift ("Fakes are first-class").
// The real one runs here against tests/drive-mock.ts, which answers as Drive's v3 REST API does.
//
// The surface these tests expect from src/providers/index.ts:
//
//   type RemoteErrorKind = "offline" | "unauthorized" | "quota" | "rate" | "forbidden" | "server";
//   // Every failure rejects with an Error that has `kind: RemoteErrorKind`.
//   interface RemoteFile { checksum: string; version: string }  // equal bytes, equal checksum; any write, a new version
//   interface RemoteTrip { id: TripId; copy: string; record?: RemoteFile; deleted?: RemoteFile; photos: string[] }
//   interface TripRemoval { id: TripId; at: ChangeTime }
//   interface RemoteTrips {
//     list(): Promise<RemoteTrip[]>;   // a trip held twice (two folders) is two entries, the older first
//     readRecord(id, copy?): Promise<Blob | undefined>;
//     writeRecord(id, data: Blob, expected: string | undefined): Promise<"written" | "changed">;
//     readDeleted(id, copy?): Promise<Blob | undefined>;
//     writeDeleted(id, data: Blob): Promise<void>;
//     readPhoto(id, name, copy?): Promise<Blob | undefined>;
//     writePhoto(id, name, data: Blob): Promise<void>;
//     renamePhoto(id, from, to): Promise<void>;
//     removePhotos(id, names: string[]): Promise<void>;
//     removeTrip(id): Promise<void>;
//     removeCopy(id, copy): Promise<void>;
//     listRemovals(): Promise<TripRemoval[]>;
//     writeRemoval(removal: TripRemoval): Promise<void>;
//   }
//   googleDrive(getToken: () => string, deps?: { fetch?: typeof fetch }): RemoteTrips;
//   fakeRemoteTrips(): FakeRemoteTrips;  // RemoteTrips plus what a test does to Drive behind the app's back:
//     paths(): string[]                    every file, "<trip>/trip.json", "<trip>/deleted.json",
//                                          "<trip>/photos/<name>", "<trip>/originals/<name>",
//                                          "removed/<trip>.json", once per copy, sorted
//     read(path): Blob | undefined         a file of the older copy
//     put(path, data: Blob | string)       writes as another device would, never failing
//     drop(path)                           removes a file the same way
//     addCopy(id, files)                   a second folder for the trip, made after the first
//     fail(kind, { op?, times?, after? })  fails calls (of `op`, all when left out) from now on, or
//                                          the `times` next, after letting `after` through
//     heal()                               ends every failure
//     before(op, run)                      runs `run` once, before the next call of `op`
//     calls: string[]                      "<op> <trip id>[ <photo name>]" for each call, oldest first

const trip = "trip-1" as TripId;
const other = "trip-2" as TripId;
const photoA = "2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
const photoB = "2026-10-22_14-00-00_bbbbbbbbbbbb.jpg";
const blob = (text: string) => new Blob([text]);
const text = async (b: Blob | undefined) => (b === undefined ? undefined : b.text());

interface Harness {
  remote: RemoteTrips;
  /** Every file Drive holds, by path, once per copy. */
  paths(): string[];
  /** A file of the trip's older copy, as text. */
  file(path: string): Promise<string | undefined>;
  /** Puts a file into Drive as another device would. */
  put(path: string, data: string): Promise<void>;
  /** A second folder for `id`, made after the first, with these files. */
  addCopy(id: string, files: Record<string, string>): Promise<void>;
}

function fakeHarness(): Harness {
  const fake: FakeRemoteTrips = fakeRemoteTrips();
  return {
    remote: fake,
    paths: () => fake.paths(),
    file: (path) => text(fake.read(path)),
    put: (path, data) => {
      fake.put(path, data);
      return Promise.resolve();
    },
    addCopy: (id, files) => {
      fake.addCopy(id as TripId, files);
      return Promise.resolve();
    },
  };
}

function driveHarness(mock: DriveMock = driveMock()): Harness {
  const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
  /** Adds a file under the folder `top`, making the folders on its path inside it. */
  const addUnder = (top: string, path: string, data: string) => {
    const parts = path.split("/");
    const name = parts.pop() ?? "";
    let parent = top;
    for (const dir of parts) parent = mock.addFolder(dir, parent);
    mock.addFile(name, parent, data);
  };
  return {
    remote,
    paths: () => mock.paths().filter((p) => !p.endsWith("/")),
    file: (path) => Promise.resolve(mock.text(path)),
    put: (path, data) => {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      mock.addFile(name, mock.folderAt(parts.join("/")), data);
      return Promise.resolve();
    },
    addCopy: (id, files) => {
      // A second folder of the same name, beside the first, with its own subfolders.
      const folder = mock.addFolder(id);
      const photos = Object.keys(files).some((p) => p.startsWith("photos/")) ? mock.addFolder("photos", folder) : undefined;
      for (const [path, data] of Object.entries(files)) {
        if (path.startsWith("photos/") && photos !== undefined) mock.addFile(path.slice("photos/".length), photos, data);
        else addUnder(folder, path, data);
      }
      return Promise.resolve();
    },
  };
}

const implementations: [string, () => Harness][] = [
  ["fakeRemoteTrips", fakeHarness],
  ["googleDrive over Drive's REST API", () => driveHarness()],
];

describe.each(implementations)("remote trips: %s", (_name, make) => {
  it("lists no trip and no removal in an empty space", async () => {
    const { remote } = make();
    expect(await remote.list()).toEqual([]);
    expect(await remote.listRemovals()).toEqual([]);
  });

  it("keeps a trip's record and gives it back byte for byte", async () => {
    const h = make();
    expect(await h.remote.writeRecord(trip, blob('{"schemaVersion":1}\n'), undefined)).toBe("written");
    expect(await text(await h.remote.readRecord(trip))).toBe('{"schemaVersion":1}\n');
    const [listed, ...more] = await h.remote.list();
    expect(more).toEqual([]);
    expect(listed?.id).toBe(trip);
    expect(listed?.record?.checksum).toEqual(expect.any(String));
    expect(listed?.record?.version).toEqual(expect.any(String));
    expect(listed?.deleted).toBeUndefined();
    expect(listed?.photos).toEqual([]);
    // The device's layout (spec/trip-format.md, "Layout").
    expect(h.paths()).toEqual([`${trip}/trip.json`]);
  });

  it("keeps a trip's deleted.json beside its record", async () => {
    const h = make();
    await h.remote.writeRecord(trip, blob("{}"), undefined);
    await h.remote.writeDeleted(trip, blob('{"schemaVersion":1,"deletedAt":"2026-12-01T00:00:00Z"}'));
    expect(await text(await h.remote.readDeleted(trip))).toBe('{"schemaVersion":1,"deletedAt":"2026-12-01T00:00:00Z"}');
    const [listed] = await h.remote.list();
    expect(listed?.deleted?.checksum).toEqual(expect.any(String));
    expect(h.paths()).toEqual([`${trip}/deleted.json`, `${trip}/trip.json`]);
  });

  it("keeps photos under their names, and lists the names without reading them", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("jpeg a"));
    await h.remote.writePhoto(trip, photoB, blob("jpeg b"));
    await h.remote.writeRecord(trip, blob("{}"), undefined);
    const [listed] = await h.remote.list();
    expect([...(listed?.photos ?? [])].sort()).toEqual([photoA, photoB]);
    expect(await text(await h.remote.readPhoto(trip, photoB))).toBe("jpeg b");
    expect(h.paths()).toEqual([`${trip}/photos/${photoA}`, `${trip}/photos/${photoB}`, `${trip}/trip.json`]);
  });

  it("writes a photo again in place, never as a second file", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("first"));
    await h.remote.writePhoto(trip, photoA, blob("rewritten metadata"));
    expect(h.paths()).toEqual([`${trip}/photos/${photoA}`]);
    expect(await text(await h.remote.readPhoto(trip, photoA))).toBe("rewritten metadata");
  });

  // spec/trip-format.md, "Names follow edits": "Renaming moves no data, in Drive or on the device."
  it("renames a photo, keeping its bytes", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("jpeg a"));
    const renamed = "2026-10-22_15-21-19_3f9a1c2e04d7.jpg";
    await h.remote.renamePhoto(trip, photoA, renamed);
    expect(h.paths()).toEqual([`${trip}/photos/${renamed}`]);
    expect(await text(await h.remote.readPhoto(trip, renamed))).toBe("jpeg a");
    expect(await h.remote.readPhoto(trip, photoA)).toBeUndefined();
  });

  it("removes only the photos it is given", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("a"));
    await h.remote.writePhoto(trip, photoB, blob("b"));
    await h.remote.removePhotos(trip, [photoA]);
    expect(h.paths()).toEqual([`${trip}/photos/${photoB}`]);
    // Nothing there is not an error.
    await h.remote.removePhotos(trip, [photoA]);
  });

  it("gives equal checksums for equal bytes, and a new checksum and version when the bytes change", async () => {
    const h = make();
    await h.remote.writeRecord(trip, blob("same"), undefined);
    await h.remote.writeRecord(other, blob("same"), undefined);
    const first = await h.remote.list();
    const a = first.find((t) => t.id === trip);
    const b = first.find((t) => t.id === other);
    expect(a?.record?.checksum).toBe(b?.record?.checksum);

    expect(await h.remote.writeRecord(trip, blob("changed"), a?.record?.version)).toBe("written");
    const after = (await h.remote.list()).find((t) => t.id === trip);
    expect(after?.record?.checksum).not.toBe(a?.record?.checksum);
    expect(after?.record?.version).not.toBe(a?.record?.version);
  });

  // spec/features/sync.md, "Conflicts", and the plan: before writing a trip.json the run checks that
  // Drive's copy is still the one it read; if not, it skips the trip and merges again next round.
  it("writes a record only over the version it read, and says when Drive's copy changed meanwhile", async () => {
    const h = make();
    await h.remote.writeRecord(trip, blob("v1"), undefined);
    const read = (await h.remote.list())[0]?.record?.version;
    await h.remote.writeRecord(trip, blob("v2 from another device"), read);

    expect(await h.remote.writeRecord(trip, blob("v3 from a stale read"), read)).toBe("changed");
    expect(await text(await h.remote.readRecord(trip))).toBe("v2 from another device");
    // A record that appeared since a listing that had none is a change too.
    expect(await h.remote.writeRecord(trip, blob("as if new"), undefined)).toBe("changed");
    expect(await text(await h.remote.readRecord(trip))).toBe("v2 from another device");
    expect(h.paths()).toEqual([`${trip}/trip.json`]);
  });

  it("reads what is not there as nothing", async () => {
    const h = make();
    expect(await h.remote.readRecord(trip)).toBeUndefined();
    expect(await h.remote.readDeleted(trip)).toBeUndefined();
    expect(await h.remote.readPhoto(trip, photoA)).toBeUndefined();
    await h.remote.writeRecord(trip, blob("{}"), undefined);
    expect(await h.remote.readDeleted(trip)).toBeUndefined();
    expect(await h.remote.readPhoto(trip, photoA)).toBeUndefined();
  });

  // The plan, "Removing a trip for good in Drive removes trip.json, deleted.json and photos/, and the
  // folder only when nothing else is left (never originals/)".
  it("removes a trip for good with its deletion and photos, and nothing of another trip", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("a"));
    await h.remote.writeRecord(trip, blob("{}"), undefined);
    await h.remote.writeDeleted(trip, blob("{}"));
    await h.remote.writeRecord(other, blob("{}"), undefined);
    await h.remote.removeTrip(trip);
    expect(h.paths()).toEqual([`${other}/trip.json`]);
    expect((await h.remote.list()).map((t) => t.id)).toEqual([other]);
  });

  it("never removes a trip's originals when removing it for good", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("a"));
    await h.remote.writeRecord(trip, blob("{}"), undefined);
    await h.put(`${trip}/originals/2026-10-22_13-21-19_3f9a1c2e04d7.jxl`, "original");
    await h.remote.removeTrip(trip);
    expect(h.paths()).toEqual([`${trip}/originals/2026-10-22_13-21-19_3f9a1c2e04d7.jxl`]);
    expect(await h.file(`${trip}/originals/2026-10-22_13-21-19_3f9a1c2e04d7.jxl`)).toBe("original");
    // What is left is no trip: no record and no deletion.
    expect((await h.remote.list()).filter((t) => t.record !== undefined || t.deleted !== undefined)).toEqual([]);
  });

  // The plan: Drive holds one file per trip removed for good, removed/<id>.json, {schemaVersion:1, id, at}.
  it("keeps one removal record per trip, as removed/<id>.json", async () => {
    const h = make();
    const at = changeTime(Date.UTC(2026, 11, 20, 9, 30));
    await h.remote.writeRemoval({ id: trip, at });
    await h.remote.writeRemoval({ id: other, at: changeTime(at + 1000) });
    expect([...(await h.remote.listRemovals())].sort((a, b) => a.id.localeCompare(b.id))).toEqual([{ id: trip, at }, { id: other, at: at + 1000 }]);
    expect(h.paths()).toEqual([`removed/${trip}.json`, `removed/${other}.json`]);
    const written = JSON.parse((await h.file(`removed/${trip}.json`)) ?? "null") as { schemaVersion: number; id: string; at: string };
    expect(written.schemaVersion).toBe(1);
    expect(written.id).toBe(trip);
    expect(Date.parse(written.at)).toBe(at);
    // A removal record is not a trip.
    expect(await h.remote.list()).toEqual([]);
  });

  it("writes a trip's removal record again in place", async () => {
    const h = make();
    await h.remote.writeRemoval({ id: trip, at: changeTime(1000) });
    await h.remote.writeRemoval({ id: trip, at: changeTime(5000) });
    expect(await h.remote.listRemovals()).toEqual([{ id: trip, at: 5000 }]);
    expect(h.paths()).toEqual([`removed/${trip}.json`]);
  });

  // The plan: duplicate folders for one trip id in Drive are merged by the run (contents merged,
  // extras removed). Drive allows two folders of one name, as two devices' first uploads can make.
  it("lists two folders of one trip as two copies, the older first, writes to the older and removes the copy it is told", async () => {
    const h = make();
    await h.remote.writePhoto(trip, photoA, blob("a"));
    await h.remote.writeRecord(trip, blob("older"), undefined);
    await h.addCopy(trip, { "trip.json": "newer copy", [`photos/${photoB}`]: "b" });

    const listed = (await h.remote.list()).filter((t) => t.id === trip);
    expect(listed).toHaveLength(2);
    const [older, newer] = listed;
    if (!older || !newer) throw new Error("two copies");
    expect(older.copy).not.toBe(newer.copy);
    expect(older.photos).toEqual([photoA]);
    expect(newer.photos).toEqual([photoB]);
    expect(await text(await h.remote.readRecord(trip, older.copy))).toBe("older");
    expect(await text(await h.remote.readRecord(trip, newer.copy))).toBe("newer copy");
    expect(await text(await h.remote.readPhoto(trip, photoB, newer.copy))).toBe("b");

    await h.remote.writePhoto(trip, photoB, blob("b"));
    expect(await h.remote.writeRecord(trip, blob("merged"), older.record?.version)).toBe("written");
    await h.remote.removeCopy(trip, newer.copy);

    const left = await h.remote.list();
    expect(left).toHaveLength(1);
    expect(left[0]?.copy).toBe(older.copy);
    expect(await text(await h.remote.readRecord(trip))).toBe("merged");
    expect(h.paths()).toEqual([`${trip}/photos/${photoA}`, `${trip}/photos/${photoB}`, `${trip}/trip.json`]);
  });

  it("says which removal records it cannot read, by the trip their file names", async () => {
    const h = make();
    await h.put(`removed/${trip}.json`, "{broken");
    await h.put(`removed/${other}.json`, JSON.stringify({ schemaVersion: 2, id: other, at: "2026-12-01T00:00:00Z" }));
    const listed = [...(await h.remote.listRemovals())].sort((a, b) => a.id.localeCompare(b.id));
    expect(listed).toEqual([{ id: trip, unreadable: expect.any(String) as unknown }, { id: other, unreadable: expect.any(String) as unknown }]);
  });

  it("never lists a dot folder or the removal records as a trip", async () => {
    const h = make();
    await h.put(".history/trip-1.json", "{}");
    await h.remote.writeRemoval({ id: trip, at: changeTime(1000) });
    expect(await h.remote.list()).toEqual([]);
  });
});

// ---- The fake's own controls, which the sync run's tests lean on.

describe("fakeRemoteTrips' failures", () => {
  it("fails every call with the kind it is given until healed", async () => {
    const fake = fakeRemoteTrips();
    for (const kind of ["offline", "unauthorized", "quota", "rate", "forbidden", "server"] as const) {
      fake.fail(kind);
      await expect(fake.list()).rejects.toMatchObject({ kind });
      await expect(fake.writeRecord(trip, blob("{}"), undefined)).rejects.toMatchObject({ kind });
      fake.heal();
    }
    expect(await fake.list()).toEqual([]);
  });

  it("fails only the call it names, after letting some through, as many times as told", async () => {
    const fake = fakeRemoteTrips();
    fake.fail("quota", { op: "writePhoto", after: 1, times: 1 });
    await fake.writePhoto(trip, photoA, blob("a"));
    await expect(fake.writePhoto(trip, photoB, blob("b"))).rejects.toMatchObject({ kind: "quota" });
    await fake.writePhoto(trip, photoB, blob("b"));
    await fake.writeRecord(trip, blob("{}"), undefined);
    expect(fake.paths()).toEqual([`${trip}/photos/${photoA}`, `${trip}/photos/${photoB}`, `${trip}/trip.json`]);
  });

  it("records each call, failed ones included", async () => {
    const fake = fakeRemoteTrips();
    fake.fail("server", { op: "readRecord", times: 1 });
    await fake.list();
    await fake.readRecord(trip).catch(() => undefined);
    await fake.writePhoto(trip, photoA, blob("a"));
    expect(fake.calls).toEqual(["list", `readRecord ${trip}`, `writePhoto ${trip} ${photoA}`]);
  });

  it("changes Drive behind the app's back just before the call it names", async () => {
    const fake = fakeRemoteTrips();
    await fake.writeRecord(trip, blob("v1"), undefined);
    const read = (await fake.list())[0]?.record?.version;
    fake.before("writeRecord", () => { fake.put(`${trip}/trip.json`, "from another device"); });
    expect(await fake.writeRecord(trip, blob("mine"), read)).toBe("changed");
    expect(await text(fake.read(`${trip}/trip.json`))).toBe("from another device");
    // Only once.
    const now = (await fake.list())[0]?.record?.version;
    expect(await fake.writeRecord(trip, blob("mine"), now)).toBe("written");
  });
});

// ---- Drive's own requests (spec/drive-spike.md, "Sign-in on the web", "The app's space in Drive").

describe("googleDrive's requests", () => {
  it("sends the token of the moment with every request, and asks for nothing outside the app's space", async () => {
    const mock = driveMock();
    let token = mock.token;
    const remote = googleDrive(() => token, { fetch: mock.fetch });
    await remote.writeRecord(trip, blob("{}"), undefined);
    await remote.list();
    // A renewed token is used from the next request on, never kept from before.
    token = mock.token = "ya29.renewed";
    const before = mock.requests.length;
    await remote.readRecord(trip);
    await remote.list();

    expect(mock.requests.length).toBeGreaterThan(before);
    for (const r of mock.requests.slice(0, before)) expect(r.headers.get("Authorization")).toBe("Bearer ya29.test-token");
    for (const r of mock.requests.slice(before)) expect(r.headers.get("Authorization")).toBe("Bearer ya29.renewed");
    for (const r of mock.requests) expect(r.url.origin).toBe("https://www.googleapis.com");
    for (const r of mock.requests.filter((r) => r.method === "GET" && /\/drive\/v3\/files\/?$/.test(r.url.pathname))) expect(r.url.searchParams.get("spaces")).toBe("appDataFolder");
  });

  it("pages through a listing until Drive gives no next page", async () => {
    const mock = driveMock({ pageSize: 2 });
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    const ids = ["t1", "t2", "t3", "t4", "t5", "t6", "t7"] as TripId[];
    for (const id of ids) await remote.writeRecord(id, blob(id), undefined);
    for (const name of [photoA, photoB, "2026-10-23_09-00-00_cccccccccccc.jpg"]) await remote.writePhoto("t3" as TripId, name, blob(name));

    const listed = await remote.list();
    expect(listed.map((t) => t.id).sort()).toEqual(ids);
    expect(listed.find((t) => t.id === "t3")?.photos.length).toBe(3);
    expect(mock.requests.filter((r) => r.method === "GET" && r.url.searchParams.has("pageToken")).length).toBeGreaterThan(0);
  });

  it("makes a trip's folder in the app's space on its first write, and uploads a file with its metadata in one multipart request", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writeRecord(trip, blob('{"a":1}'), undefined);

    const folderMade = mock.requests.find((r) => r.method === "POST" && r.body.includes(FOLDER));
    expect(folderMade, "a folder created").toBeDefined();
    expect(folderMade?.body).toContain('"appDataFolder"');
    const upload = mock.requests.find((r) => r.method === "POST" && r.url.pathname.startsWith("/upload/drive/v3/files"));
    expect(upload?.url.searchParams.get("uploadType")).toBe("multipart");
    expect(upload?.headers.get("Content-Type")).toMatch(/^multipart\/related; boundary=/);
    expect(mock.paths()).toEqual([`${trip}/`, `${trip}/trip.json`]);
    expect(mock.text(`${trip}/trip.json`)).toBe('{"a":1}');
  });

  it("keeps one folder per trip and one photos folder however many photos are written", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writePhoto(trip, photoA, blob("a"));
    await remote.writePhoto(trip, photoB, blob("b"));
    await remote.writeRecord(trip, blob("{}"), undefined);
    await remote.writeRecord(trip, blob("{ }"), (await remote.list())[0]?.record?.version);
    expect(mock.foldersNamed(trip)).toHaveLength(1);
    expect(mock.paths()).toEqual([`${trip}/`, `${trip}/photos/`, `${trip}/photos/${photoA}`, `${trip}/photos/${photoB}`, `${trip}/trip.json`]);
  });

  it("removes the trip's folder when nothing else is left in it, and keeps it for originals", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writePhoto(trip, photoA, blob("a"));
    await remote.writeRecord(trip, blob("{}"), undefined);
    await remote.writeRecord(other, blob("{}"), undefined);
    const [otherFolder] = mock.foldersNamed(other);
    mock.addFile("x.jxl", mock.addFolder("originals", otherFolder), "original");

    await remote.removeTrip(trip);
    await remote.removeTrip(other);
    expect(mock.paths()).toEqual([`${other}/`, `${other}/originals/`, `${other}/originals/x.jxl`]);
  });

  // spec/features/sync.md, "Failure": "Drive quota or permission errors are shown as such"; the
  // plan's error kinds. Failures persist here, so a retry inside googleDrive still ends in the kind.
  it.each([
    ["offline", { network: true } as const],
    ["unauthorized", { status: 401, reason: "authError" }],
    ["quota", { status: 403, reason: "storageQuotaExceeded" }],
    ["rate", { status: 403, reason: "userRateLimitExceeded" }],
    ["rate", { status: 403, reason: "rateLimitExceeded" }],
    ["rate", { status: 429, reason: "rateLimitExceeded" }],
    ["forbidden", { status: 403, reason: "insufficientPermissions" }],
    ["forbidden", { status: 403, reason: "appNotAuthorizedToFile" }],
    ["server", { status: 500, reason: "backendError" }],
    ["server", { status: 503, reason: "backendError" }],
  ] as const)("reads Drive's answer as %s (%j)", async (kind, failure) => {
    // A request that throws is offline only when the browser says so (PM decision, PR 4); online it
    // is "network", in tests/drive-transfers.test.ts.
    vi.stubGlobal("navigator", { onLine: false });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const mock = driveMock();
    const remote = googleDrive(() => mock.token, { fetch: mock.fetch });
    await remote.writeRecord(trip, blob("{}"), undefined);
    mock.fail(failure);
    await expect(remote.list()).rejects.toMatchObject({ kind });
    await expect(remote.writeRecord(other, blob("{}"), undefined)).rejects.toMatchObject({ kind });
    await expect(remote.readRecord(trip)).rejects.toMatchObject({ kind });
    mock.heal();
    expect((await remote.list()).map((t) => t.id)).toEqual([trip]);
  });

  it("reads a token Drive no longer takes as unauthorized", async () => {
    const mock = driveMock();
    const remote = googleDrive(() => "ya29.ran-out", { fetch: mock.fetch });
    await expect(remote.list()).rejects.toMatchObject({ kind: "unauthorized" });
  });
});
