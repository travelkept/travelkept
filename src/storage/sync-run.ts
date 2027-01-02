/**
 * The sync run (spec/features/sync.md): brings this device's trips and one account's Drive into
 * agreement, trip by trip. Drive is written before the device, and photos before the trip.json that
 * names them, so a run cut short anywhere leaves both readable and the next one finishes it.
 */
import { canonicalText, changeTime, expired, inRecentlyDeleted, mergeDeleted, type ChangeTime, type Deleted, type Photo, type TripContents, type TripId, type CopySuffix } from "../domain";
import { mergeTripFiles } from "./merge-files";
import { findPhotoFiles, photoBaseName } from "./photo-names";
import { fingerprint, isBinned, type Agreed, type SyncState } from "./sync-state";
import { readDeletedFile, readTripIn, writeDeletedFile, writeTripFile, type TripFile } from "./trip-file";
import type { TripStore, TripTexts } from "./trip-store";

export type SyncErrorKind = "offline" | "network" | "unauthorized" | "quota" | "rate" | "forbidden" | "server";

interface RemoteFile {
  checksum: string;
  version: string;
}

interface RemoteCopy {
  id: TripId;
  copy: string;
  record?: RemoteFile;
  deleted?: RemoteFile;
  photos: string[];
}

/**
 * What the run needs of remote storage, the providers' `RemoteTrips` as storage may not import it
 * (see there for what each call promises). A failure carries its `kind`.
 */
export interface SyncRemote {
  list(): Promise<RemoteCopy[]>;
  readRecord(id: TripId, copy?: string): Promise<Blob | undefined>;
  writeRecord(id: TripId, data: Blob, expected: string | undefined): Promise<"written" | "changed">;
  readDeleted(id: TripId, copy?: string): Promise<Blob | undefined>;
  writeDeleted(id: TripId, data: Blob): Promise<void>;
  readPhoto(id: TripId, name: string, copy?: string): Promise<Blob | undefined>;
  writePhoto(id: TripId, name: string, data: Blob): Promise<void>;
  renamePhoto(id: TripId, from: string, to: string): Promise<void>;
  removePhotos(id: TripId, names: string[]): Promise<void>;
  removeTrip(id: TripId): Promise<void>;
  removeCopy(id: TripId, copy: string): Promise<void>;
  listRemovals(): Promise<({ id: TripId; at: ChangeTime } | { id: TripId; unreadable: string })[]>;
  writeRemoval(removal: { id: TripId; at: ChangeTime }): Promise<void>;
}

export interface SyncOptions {
  account: string;
  now: () => number;
  /** For a trip kept as "<name> (copy)". */
  newTripId: () => TripId;
  /** What follows its name, in the interface language; English when not given. */
  copySuffix?: CopySuffix;
  /** Writes a photo's time and coordinates into its copy. */
  rewriteCopy: (copy: Blob, photo: Photo) => Promise<Blob>;
  /** The trip's work lock: its release, or undefined while other work runs on the trip. */
  lock?: (id: TripId) => (() => void) | undefined;
  /** Aborted on signing out, after which nothing more is written. */
  signal?: AbortSignal;
  /** `done` and `total` count trips; `photos` is given while a trip's photos move. */
  onProgress?: (done: number, total: number, photos?: PhotoTransfer) => void;
  /** Whether the token was granted so recently that Drive refusing it may be a passing thing. */
  justGranted?: () => boolean;
  /** The waits before trying again. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * Applies a change to the state where the caller keeps it, and gives it as it then is, so that
   * what the run learns is kept at once and what the user does meanwhile is not lost.
   */
  keep?: (change: (state: SyncState) => SyncState) => SyncState;
  /** Told of each trip whose files on this device the run changed. */
  onLocalChange?: (id: TripId) => void;
}

/** How far the photos of one trip have got in one direction. */
export interface PhotoTransfer {
  trip: TripId;
  name: string;
  dir: "up" | "down";
  done: number;
  total: number;
}

export interface Skipped {
  id: TripId;
  /** "removal": the record that the trip was removed for good cannot be read. */
  reason: "busy" | "changed" | "invalid" | "newer-version" | "removal";
  detail: string;
}

export type SyncResult =
  | { kind: "synced"; skipped: Skipped[] }
  | { kind: "failed"; error: SyncErrorKind; detail: string }
  | { kind: "stopped" };

const ERROR_KINDS: readonly string[] = ["offline", "network", "unauthorized", "quota", "rate", "forbidden", "server"] satisfies SyncErrorKind[];
/** How often a call is made while Drive says it is busy or cannot be reached. */
const TRIES = 3;
/** The wait before a token just granted is tried again after Drive refused it. */
const REFUSED_WAIT_MS = 2000;
/** How many of a trip's photos move at once: enough to hide each request's wait, without flooding a phone. */
const AT_ONCE = 4;

class Stopped extends Error {}

class Failed extends Error {
  constructor(readonly kind: SyncErrorKind, detail: string) {
    super(detail);
  }
}

/** Read from the property, so a failure passed between pages keeps its kind. */
function kindOf(error: unknown): SyncErrorKind | undefined {
  const kind = (error as { kind?: unknown } | null)?.kind;
  return typeof kind === "string" && ERROR_KINDS.includes(kind) ? (kind as SyncErrorKind) : undefined;
}

/**
 * Runs `work` on each job, a few at once. After a failure no other job starts, those under way are
 * let finish, so nothing is left writing behind the run's back, and the first failure is thrown.
 */
async function several<T>(jobs: readonly T[], work: (job: T) => Promise<void>): Promise<void> {
  const failures: unknown[] = [];
  const queue = jobs.values();
  const worker = async () => {
    for (const job of queue) {
      try {
        await work(job);
      } catch (e) {
        failures.push(e);
      }
      if (failures.length > 0) return;
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
  if (failures.length > 0) throw failures[0];
}

const json = (text: string) => new Blob([text], { type: "application/json" });

/** What a photo's copy says of it, which its metadata has to match. */
const sameShot = (a: Photo, b: Photo) => canonicalText([a.time.instant, a.time.zone, a.coords]) === canonicalText([b.time.instant, b.time.zone, b.coords]);

const byHash = (contents: TripContents | undefined) => new Map(contents?.photos.map((p) => [p.contentHash, p]));

interface Version {
  file?: TripFile;
  deleted?: { deleted: Deleted; raw: Record<string, unknown> };
  texts: TripTexts;
}

type Checked = { ok: true; version: Version } | { ok: false; reason: "invalid" | "newer-version"; detail: string };

/** A trip's files checked as anything read back is; one refused is left as it is on both sides. */
function check(id: TripId, texts: TripTexts): Checked {
  const version: Version = { texts };
  if (texts.record !== undefined) {
    const read = readTripIn(id, texts.record);
    if (!read.ok) return read;
    version.file = read.file;
  }
  if (texts.deleted !== undefined) {
    const read = readDeletedFile(texts.deleted);
    if (!read.ok) return read;
    version.deleted = { deleted: read.deleted, raw: read.raw };
  }
  return { ok: true, version };
}

/** The one record of those copies: as it is when they agree, merged when they do not. */
function mergedRecord(versions: Version[]): string | undefined {
  const texts = new Set(versions.flatMap((v) => (v.texts.record === undefined ? [] : [v.texts.record])));
  if (texts.size <= 1) return [...texts][0];
  return writeTripFile(versions.flatMap((v) => (v.file ? [v.file] : [])).reduce(mergeTripFiles));
}

function mergedDeletion(versions: Version[]): { deleted: Deleted; text: string } | undefined {
  const held = versions.flatMap((v) => (v.deleted && v.texts.deleted !== undefined ? [{ ...v.deleted, text: v.texts.deleted }] : []));
  if (held.length === 0) return undefined;
  const deleted = held.map((h) => h.deleted).reduce(mergeDeleted);
  if (new Set(held.map((h) => h.text)).size === 1) return { deleted, text: held[0]?.text ?? "" };
  // Unknown fields of both, in an order that does not depend on which copy came first.
  const raw = Object.assign({}, ...held.map((h) => h.raw).sort((a, b) => (canonicalText(a) < canonicalText(b) ? -1 : 1))) as Record<string, unknown>;
  return { deleted, text: writeDeletedFile(deleted, raw) };
}

export async function syncTrips(store: TripStore, remote: SyncRemote, initial: SyncState, options: SyncOptions): Promise<{ state: SyncState; result: SyncResult }> {
  const { account, now, signal } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  let state = initial;
  const change = (f: (s: SyncState) => SyncState) => { state = options.keep ? options.keep(f) : f(state); };
  change((s) => s);

  const stopIfSignedOut = () => {
    if (signal?.aborted) throw new Stopped();
  };
  const call = async <T>(ask: () => Promise<T>): Promise<T> => {
    let refused = false;
    for (let attempt = 1; ; ) {
      stopIfSignedOut();
      try {
        return await ask();
      } catch (e) {
        const kind = kindOf(e);
        if (kind === undefined) throw e;
        if (kind === "unauthorized" && !refused && options.justGranted?.()) {
          refused = true;
          await sleep(REFUSED_WAIT_MS);
          continue;
        }
        if ((kind !== "rate" && kind !== "network") || attempt >= TRIES) throw new Failed(kind, e instanceof Error ? e.message : String(e));
        await sleep(attempt * 1000);
        attempt += 1;
      }
    }
  };
  const textOf = async (blob: Promise<Blob | undefined>) => (await blob)?.text();

  /** Trips dealt with, and how many there are, told with each step of a trip's photos. */
  let done = 0;
  let total = 0;
  const progress = (photos?: PhotoTransfer) => {
    if (photos) options.onProgress?.(done, total, photos);
    else options.onProgress?.(done, total);
  };

  const skipped: Skipped[] = [];
  /** Trips written to Drive, whose checksums there are known only once listed again. */
  const written: { id: TripId; local: string; record: string; deleted: string | undefined; binned: boolean }[] = [];

  /** The account with its first upload or download noted, from which the device has synced to it. */
  const exchanged = (s: SyncState) => ({ ...s.accounts, [account]: { ...s.accounts[account], exchanged: true as const } });
  /** Records, at once, that something of the trip went to Drive. */
  const wrote = (id?: TripId) => {
    change((s) => ({
      ...s,
      account,
      accounts: exchanged(s),
      ...(id !== undefined && { trips: { ...s.trips, [id]: { ...s.trips[id], account, uploaded: true } } }),
    }));
  };
  /** Records that the device and Drive hold the same of the trip, as after a download. */
  const agree = (id: TripId, agreed: Agreed, binned: boolean) => {
    change((s) => ({ ...s, account, accounts: exchanged(s), trips: { ...s.trips, [id]: { account, uploaded: true, agreed, ...(binned && { binned: true }) } } }));
  };
  const forget = (id: TripId) => {
    change((s) => {
      const trips = Object.fromEntries(Object.entries(s.trips).filter(([key]) => key !== id));
      return { ...s, trips, removals: s.removals.filter((r) => r.id !== id || r.account !== account) };
    });
  };

  /** Runs `work` holding the trip's lock, or skips the trip while other work has it. */
  const locked = async (id: TripId, work: () => Promise<void>) => {
    const release = options.lock ? options.lock(id) : () => undefined;
    if (!release) {
      skipped.push({ id, reason: "busy", detail: "work is running on the trip" });
      return;
    }
    try {
      await work();
    } finally {
      release();
    }
  };

  /** A trip removed for good, here or elsewhere: gone from both, unless this device never synced it. */
  const remove = async (id: TripId, inDrive: boolean, queue: TripId[]) => {
    const pending = state.removals.find((r) => r.id === id && r.account === account);
    const texts = await store.texts(id);
    if (texts.record !== undefined) {
      if (state.trips[id]?.uploaded) {
        stopIfSignedOut();
        await store.purge(id);
        options.onLocalChange?.(id);
      } else if (!isBinned(texts) && readTripIn(id, texts.record).ok) {
        // An import, or a trip made apart: kept under a new id, so the removal does not take it.
        const newId = options.newTripId();
        stopIfSignedOut();
        await store.keepUnder(id, newId, options.copySuffix);
        options.onLocalChange?.(id);
        queue.push(newId);
      } else {
        return;
      }
    }
    if (pending) {
      await call(() => remote.writeRemoval({ id, at: pending.at }));
      wrote();
    }
    if (inDrive) {
      await call(() => remote.removeTrip(id));
      wrote();
    }
    forget(id);
  };

  /** A trip whose 30 days in Recently deleted are over: recorded as removed, and gone from both. */
  const expire = async (id: TripId) => {
    await call(() => remote.writeRemoval({ id, at: changeTime(now()) }));
    wrote();
    await call(() => remote.removeTrip(id));
    stopIfSignedOut();
    await store.purge(id);
    forget(id);
    options.onLocalChange?.(id);
  };

  /** Brings one trip's copies, on the device and in Drive, to one. */
  const bring = async (id: TripId, copies: RemoteCopy[]) => {
    // Drive first and the device after, so an edit made while Drive answers is in what is merged.
    const theirTexts: TripTexts[] = [];
    for (const c of copies) {
      theirTexts.push({
        record: c.record && (await textOf(call(() => remote.readRecord(id, c.copy)))),
        deleted: c.deleted && (await textOf(call(() => remote.readDeleted(id, c.copy)))),
      });
    }
    const local = await store.texts(id);
    const versions: Version[] = [];
    for (const texts of [local, ...theirTexts]) {
      const checked = check(id, texts);
      if (!checked.ok) {
        skipped.push({ id, reason: checked.reason, detail: checked.detail });
        return;
      }
      versions.push(checked.version);
    }
    const [mine, ...theirs] = versions as [Version, ...Version[]];

    const deletion = mergedDeletion(versions);
    if (deletion && inRecentlyDeleted(deletion.deleted) && expired(deletion.deleted, now())) {
      await expire(id);
      return;
    }

    const record = mergedRecord(versions);
    if (record === undefined) return;
    const read = readTripIn(id, record);
    if (!read.ok) throw new Error(`the merged trip "${id}" does not read back (${read.detail})`);
    const merged = read.file.contents;

    const dir = `${id}/photos`;
    const localNames = await store.folder.list(dir);
    const mineBefore = byHash(mine.file?.contents);
    // The oldest copy is the one written to; any others are folded into it.
    const [target, ...extra] = copies;
    const targetRecord = theirs[0]?.texts.record;
    const driveBefore = byHash(theirs[0]?.file?.contents);

    /** Moves this trip's photos one way, a few at once, saying how many are done. */
    const transfer = async <T>(way: "up" | "down", jobs: readonly T[], work: (job: T) => Promise<void>) => {
      if (jobs.length === 0) return;
      let done = 0;
      const say = () => { progress({ trip: id, name: merged.trip.name, dir: way, done, total: jobs.length }); };
      say();
      await several(jobs, async (job) => {
        await work(job);
        done += 1;
        say();
      });
    };

    // Photos the device lacks, before the trip.json that names them.
    const lacked = merged.photos.flatMap((photo) => {
      if (findPhotoFiles(localNames, photo).length > 0) return [];
      const sources = copies.flatMap((c, i) => {
        const name = findPhotoFiles(c.photos, photo)[0];
        return name === undefined ? [] : [{ name, i, copy: c.copy }];
      });
      return sources.length > 0 ? [{ photo, sources }] : [];
    });
    await transfer("down", lacked, async ({ photo, sources }) => {
      for (const { name, i, copy: from } of sources) {
        const bytes = await call(() => remote.readPhoto(id, name, from));
        if (!bytes) continue;
        const theirsNow = byHash(theirs[i]?.file?.contents).get(photo.contentHash);
        const copy = theirsNow && !sameShot(theirsNow, photo) ? await options.rewriteCopy(bytes, photo) : bytes;
        stopIfSignedOut();
        await store.folder.write(`${dir}/${photoBaseName(photo)}.jpg`, copy);
        break;
      }
    });

    // Then Drive's photos: renamed to match, and sent where missing or changed, before its trip.json.
    // Listed again, so that what was just fetched from one copy can go to the one kept.
    const held = await store.folder.list(dir);
    const unsent: { photo: Photo; want: string; file: string }[] = [];
    for (const photo of merged.photos) {
      const want = `${photoBaseName(photo)}.jpg`;
      const have = findPhotoFiles(target?.photos ?? [], photo)[0];
      if (have !== undefined && have !== want) {
        await call(() => remote.renamePhoto(id, have, want));
        wrote(id);
      }
      const was = driveBefore.get(photo.contentHash);
      // One that Drive's record does not name yet, under the right name, was sent by a run cut short.
      if (have !== undefined && (record === targetRecord || (was ? sameShot(was, photo) : have === want))) continue;
      const file = findPhotoFiles(held, photo)[0];
      if (file !== undefined) unsent.push({ photo, want, file });
    }
    await transfer("up", unsent, async ({ photo, want, file }) => {
      const bytes = await store.folder.read(`${dir}/${file}`);
      if (!bytes) return;
      // This device's own copy may not have the merged time or place written into it yet.
      const before = mineBefore.get(photo.contentHash);
      const copy = before && !sameShot(before, photo) ? await options.rewriteCopy(bytes, photo) : bytes;
      await call(() => remote.writePhoto(id, want, copy));
      wrote(id);
    });

    let sent = false;
    if (record !== targetRecord) {
      if ((await call(() => remote.writeRecord(id, json(record), target?.record?.version))) === "changed") {
        skipped.push({ id, reason: "changed", detail: "another device wrote the trip meanwhile" });
        return;
      }
      wrote(id);
      sent = true;
    }
    if (deletion && deletion.text !== theirs[0]?.texts.deleted) {
      await call(() => remote.writeDeleted(id, json(deletion.text)));
      wrote(id);
      sent = true;
    }
    for (const c of extra) {
      await call(() => remote.removeCopy(id, c.copy));
      wrote(id);
      sent = true;
    }

    // Only photos a removal record names go, never a file that is merely unnamed.
    const kept = new Set(merged.photos.map((p) => p.contentHash));
    const removed = new Set(merged.removed?.filter((r) => r.kind === "photo").map((r) => r.id));
    const hashes = new Set([...removed].flatMap((photoId) => (photoId.startsWith("photo-") ? [photoId.slice("photo-".length)] : [])));
    for (const v of versions) for (const p of v.file?.contents.photos ?? []) if (removed.has(p.id)) hashes.add(p.contentHash);
    const gone = (names: string[]) => [...hashes].filter((h) => !kept.has(h)).flatMap((contentHash) => findPhotoFiles(names, { contentHash } as Photo));
    const goneThere = gone(target?.photos ?? []);
    if (goneThere.length > 0) {
      await call(() => remote.removePhotos(id, goneThere));
      wrote(id);
    }

    // The device last, and only if nothing changed it while Drive was written.
    const still = await store.texts(id);
    if (still.record !== local.record || still.deleted !== local.deleted) {
      skipped.push({ id, reason: "changed", detail: "the trip changed on this device meanwhile" });
      return;
    }
    stopIfSignedOut();
    const after: TripTexts = { record, deleted: deletion?.text };
    if (record !== local.record) await store.folder.write(`${id}/trip.json`, json(record));
    if (deletion && deletion.text !== local.deleted) await store.folder.write(`${id}/deleted.json`, json(deletion.text));
    await store.correctNames(merged);
    const names = await store.folder.list(dir);
    for (const photo of merged.photos) {
      const before = mineBefore.get(photo.contentHash);
      // A copy the device did not have was written with the merged time and place already.
      if (!before || sameShot(before, photo) || findPhotoFiles(localNames, photo).length === 0) continue;
      const name = findPhotoFiles(names, photo)[0];
      const copy = name === undefined ? undefined : await store.folder.read(`${dir}/${name}`);
      if (copy) await store.folder.write(`${dir}/${name ?? ""}`, await options.rewriteCopy(copy, photo));
    }
    for (const name of gone(names)) await store.folder.remove(`${dir}/${name}`);
    if (after.record !== local.record || after.deleted !== local.deleted) options.onLocalChange?.(id);

    const agreedLocal = await fingerprint(after);
    const binned = isBinned(after);
    if (sent) {
      written.push({ id, local: agreedLocal, record, deleted: deletion?.text, binned });
      return;
    }
    agree(id, {
      local: agreedLocal,
      ...(target?.record && { record: target.record.checksum }),
      ...(target?.deleted && { deleted: target.deleted.checksum }),
    }, binned);
  };

  const sync = async (id: TripId, copies: RemoteCopy[]) => {
    const entry = state.trips[id];
    const texts = await store.texts(id);
    const inDrive = copies.some((c) => c.record);
    if (texts.record === undefined && !inDrive) return;
    const binned = isBinned(texts);
    // In Recently deleted and never uploaded: it stays on this device alone.
    if (binned && !inDrive && !entry?.uploaded) return;
    const [only, ...more] = copies;
    const agreed = entry?.agreed;
    const unchanged =
      agreed !== undefined && more.length === 0 && only?.record?.checksum === agreed.record && only?.deleted?.checksum === agreed.deleted && agreed.local === (await fingerprint(texts));
    if (unchanged) {
      const read = texts.deleted === undefined ? undefined : readDeletedFile(texts.deleted);
      // Nothing changed, so what the device holds is what Drive does, and its 30 days are judged here.
      if (read?.ok && inRecentlyDeleted(read.deleted) && expired(read.deleted, now())) await locked(id, () => expire(id));
      return;
    }
    await locked(id, () => bring(id, copies));
  };

  try {
    // The removals after the trips, so a trip removed between the two is not taken for a new one.
    const listing = await call(() => remote.list());
    const removals = await call(() => remote.listRemovals());
    const copies = new Map<TripId, RemoteCopy[]>();
    for (const copy of listing) copies.set(copy.id, [...(copies.get(copy.id) ?? []), copy]);
    const local = new Set(await store.tripIds());
    const pending = state.removals.filter((r) => r.account === account).map((r) => r.id);
    const unreadable = new Map(removals.flatMap((r) => ("unreadable" in r ? [[r.id, r.unreadable] as const] : [])));
    const removed = new Set([...removals.flatMap((r) => ("unreadable" in r ? [] : [r.id])), ...pending]);
    const ids = [...new Set([...local, ...copies.keys(), ...pending])]
      // A trip the device holds as another account's, or keeps to itself, is left alone, this
      // account's copy of it too (spec/features/sync.md, "Signing in"). One it no longer holds is
      // this account's to bring.
      .filter((id) => !local.has(id) || (!state.trips[id]?.kept && (state.trips[id]?.account ?? account) === account))
      .sort();

    total = ids.length;
    progress();
    for (const id of ids) {
      change((s) => s);
      const unread = unreadable.get(id);
      if (unread !== undefined) {
        // The record may say the trip is gone, so it is neither uploaded nor downloaded.
        skipped.push({ id, reason: "removal", detail: unread });
      } else if (removed.has(id) || state.removals.some((r) => r.id === id && r.account === account)) {
        await locked(id, () => remove(id, copies.has(id), ids));
      } else {
        await sync(id, copies.get(id) ?? []);
      }
      done += 1;
      total = ids.length;
      progress();
    }

    if (written.length > 0) {
      // Read back, so that what is called agreed is what Drive holds, whatever another device did.
      const again = await call(() => remote.list());
      for (const w of written) {
        const [copy] = again.filter((c) => c.id === w.id);
        if (!copy?.record) continue;
        const record = await textOf(call(() => remote.readRecord(w.id)));
        const deleted = copy.deleted && (await textOf(call(() => remote.readDeleted(w.id))));
        if (record !== w.record || deleted !== w.deleted) continue;
        agree(w.id, { local: w.local, record: copy.record.checksum, ...(copy.deleted && { deleted: copy.deleted.checksum }) }, w.binned);
      }
    }

    stopIfSignedOut();
    // A device that has exchanged nothing with the account has not synced with it, so another
    // account is not asked about its trips.
    change((s) => ({ ...s, ...(s.accounts[account]?.exchanged && { account }), accounts: { ...s.accounts, [account]: { ...s.accounts[account], syncedAt: now() } } }));
    return { state, result: { kind: "synced", skipped } };
  } catch (e) {
    if (e instanceof Stopped) return { state, result: { kind: "stopped" } };
    if (e instanceof Failed) return { state, result: { kind: "failed", error: e.kind, detail: e.message } };
    throw e;
  }
}
