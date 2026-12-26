// Devices for the tests of the sync run (spec/features/sync.md): each holds its own trips in an
// in-memory folder and its own sync state, and syncs with a `fakeRemoteTrips()` that stands for one
// account's Drive. Shared by tests/sync-run.test.ts and tests/sync-converge.test.ts.
//
// The surface these tests expect from src/storage/index.ts (src/storage may not import providers,
// so `syncTrips` takes any object with RemoteTrips' methods):
//
//   type SyncState                               // JSON, kept in localStorage under "travelkept.sync"
//   newSyncState(): SyncState
//   readSyncState(store?: Pick<Storage, "getItem">): SyncState
//   saveSyncState(state: SyncState, store?: Pick<Storage, "setItem">): void
//   lastAccount(state): string | undefined       // the account the device last synced with, kept after signing out
//   hasSyncedTo(state, email): boolean           // set by the first successful write to that account's Drive
//   syncedAt(state, email): number | undefined   // when the last run for that account ended well
//   addRemoval(state, id: TripId, at: ChangeTime): SyncState   // the device's record of a trip removed for good
//   signingIn(state, email, deviceTrips: TripId[]): SyncState  // asks the another-account question when due
//   pendingQuestion(state): { email: string; trips: number } | undefined
//   answerQuestion(state, answer: "upload" | "keep", deviceTrips: TripId[]): SyncState
//   keptOnDevice(state, email, deviceTrips: TripId[]): number  // trips of another account, "N trips kept on this device only"
//   countWaiting(store: TripStore, state, email): Promise<number>   // the trips waiting to sync (domain's waitingTrips)
//   syncTrips(store: TripStore, remote, state, options: SyncOptions): Promise<{ state: SyncState; result: SyncResult }>
//   interface SyncOptions {
//     account: string;
//     now: () => number;
//     newTripId: () => TripId;                                  // for a trip kept as "<name> (copy)"
//     rewriteCopy: (copy: Blob, photo: Photo) => Promise<Blob>; // writes a photo's time and coordinates into its copy
//     lock?: (id: TripId) => (() => void) | undefined;          // the trip's work lock: a release, or undefined when work runs
//     signal?: AbortSignal;                                     // aborted on signing out
//     onProgress?: (done: number, total: number) => void;       // in trips
//     sleep?: (ms: number) => Promise<void>;                    // the waits before trying again after "rate"
//   }
//   type SyncResult =
//     | { kind: "synced"; skipped: { id: TripId; reason: "busy" | "changed" | "invalid" | "newer-version"; detail: string }[] }
//     | { kind: "failed"; error: "offline" | "unauthorized" | "quota" | "rate" | "forbidden" | "server"; detail: string }
//     | { kind: "stopped" };
//   new TripStore(folder, { now, recordRemoval?: (id: TripId, at: ChangeTime) => void | Promise<void> })
//     // Delete now and the removal after 30 days call it first, and stop if it throws.

import type { ChangeTime, LogId, Photo, PhotoId, Trip, TripContents, TripId } from "../src/domain";
import type { FakeRemoteTrips } from "../src/providers";
import { addRemoval, isUploaded, newSyncState, syncTrips, TripStore, type SyncState } from "../src/storage";
import { fakeFolder, type Folder } from "../src/storage/trip-store";

export const ana = "ana@example.com";
export const bo = "bo@example.com";

export const DAY = 86_400_000;
export const T0 = Date.UTC(2026, 11, 1, 9, 0);
const zone = { kind: "offset", minutes: 540 } as const;
const START = Date.UTC(2026, 9, 22, 0, 0);

/** A clock the devices share, moved by the test; each reading is a millisecond later, so no two stamps tie by accident. */
export function clock(start = T0) {
  let at = start;
  return {
    now: () => (at += 1),
    peek: () => at,
    advance: (ms: number) => { at += ms; },
  };
}
export type Clock = ReturnType<typeof clock>;

type Result = Awaited<ReturnType<typeof syncTrips>>["result"];
type Options = Parameters<typeof syncTrips>[3];

export interface Device {
  name: string;
  folder: Folder;
  store: TripStore;
  state: SyncState;
  /** The photo ids whose copy the run rewrote on this device, in order. */
  rewrites: string[];
  /** Syncs with `remote` as `account`; `more` replaces any of the options. */
  sync(remote: FakeRemoteTrips, more?: Partial<Options>): Promise<Result>;
}

export function device(name: string, time: Clock, account = ana): Device {
  const folder = fakeFolder();
  let made = 0;
  const dev: Device = {
    name,
    folder,
    state: newSyncState(),
    rewrites: [],
    store: undefined as unknown as TripStore,
    async sync(remote, more = {}) {
      const { state, result } = await syncTrips(dev.store, remote, dev.state, {
        account,
        now: time.now,
        newTripId: () => `${name}-made-${String((made += 1))}` as TripId,
        rewriteCopy: async (copy, photo) => {
          dev.rewrites.push(photo.id);
          return new Blob([await copy.text(), ` | rewritten ${String(photo.time.instant)} ${JSON.stringify(photo.coords)}`]);
        },
        sleep: () => Promise.resolve(),
        ...more,
      });
      dev.state = state;
      return result;
    },
  };
  dev.store = new TripStore(folder, {
    now: time.now,
    inDrive: (id) => isUploaded(dev.state, id),
    recordRemoval: (id: TripId, at: ChangeTime) => { dev.state = addRemoval(dev.state, id, at); },
  });
  return dev;
}

// ---- Trips.

const tripOf = (id: string, name: string): Trip => ({ id: id as TripId, name, homeZone: { kind: "iana", name: "Asia/Tokyo" } });

const hashOf = (n: number) => "0123456789abcdef"[n % 16]?.repeat(64) ?? "";

/** A photo of `trip` in `log`, the nth fixture-like file, taken `minute` minutes into the trip. */
export function photoOf(trip: string, log: string, n: number, minute = n * 10): Photo {
  const hash = hashOf(n);
  return {
    id: `photo-${hash}` as PhotoId,
    tripId: trip as TripId,
    logId: log as LogId,
    contentHash: hash,
    time: { instant: START + minute * 60_000, zone, zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "present", lat: 34.68, lng: 135.84 },
  };
}

/** A photo copy's file name: its local time, then the first 12 characters of its hash (spec/trip-format.md, "Layout"). */
export function nameOf(photo: Photo): string {
  const offset = photo.time.zone.kind === "offset" ? photo.time.zone.minutes : 0;
  const local = new Date(photo.time.instant + offset * 60_000).toISOString();
  return `${local.slice(0, 10)}_${local.slice(11, 19).replace(/:/g, "-")}_${photo.contentHash.slice(0, 12)}.jpg`;
}

export const logOf = (trip: string, id: string, minute: number) => ({ id: id as LogId, tripId: trip as TripId, time: { instant: START + minute * 60_000, zone, zoneSource: "metadata" as const }, createdAt: START + minute * 60_000 });

/** The copy's bytes as the device first writes them. */
export const copyOf = (photo: Photo) => new Blob([`jpeg ${photo.contentHash.slice(0, 12)}`]);

/** Makes a trip on `dev` with `photos` photos, each in a log of its own. */
export async function addTrip(dev: Device, id: string, name: string, photos = 0): Promise<TripContents> {
  const base = await dev.store.create(tripOf(id, name));
  if (photos === 0) return base;
  const logs = Array.from({ length: photos }, (_, n) => logOf(id, `${id}-log-${String(n)}`, n * 10));
  const shots = logs.map((log, n) => photoOf(id, log.id, n));
  for (const p of shots) await dev.store.savePhoto(p, copyOf(p));
  return dev.store.save({ contents: { ...base, logs, photos: shots }, unknown: new Map() }, base);
}

/** The trip as the device holds it; fails the test when it cannot be read. */
export async function contentsOf(dev: Device, id: string): Promise<TripContents> {
  const read = await dev.store.load(id as TripId);
  if (!read?.ok) throw new Error(`${dev.name} cannot read ${id}: ${read ? read.detail : "no such trip"}`);
  return read.file.contents;
}

/** Saves an edit of the trip on `dev`, from the version it holds. */
export async function edit(dev: Device, id: string, change: (c: TripContents) => TripContents): Promise<TripContents> {
  const base = await contentsOf(dev, id);
  return dev.store.save({ contents: change(base), unknown: new Map() }, base);
}

/** Every file in a folder by path, as text, with nothing left out. */
export async function allFiles(folder: Folder, dir = ""): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of await folder.list(dir)) {
    const path = dir === "" ? name : `${dir}/${name}`;
    const file = await folder.read(path);
    if (file) out[path] = await file.text();
    else Object.assign(out, await allFiles(folder, path));
  }
  return out;
}

/** A device's trip files, leaving out what never leaves it (the kept location histories). */
export async function tripFiles(dev: Device): Promise<Record<string, string>> {
  return Object.fromEntries(Object.entries(await allFiles(dev.folder)).filter(([path]) => !path.startsWith(".")));
}

/** Drive's files as text, by path. */
export async function driveFiles(drive: FakeRemoteTrips): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const path of drive.paths()) out[path] = (await drive.read(path)?.text()) ?? "";
  return out;
}

/** The calls that change Drive. */
export const writesIn = (calls: string[]) => calls.filter((c) => /^(write|remove|rename)/.test(c));
