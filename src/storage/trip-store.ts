/**
 * Trips kept as folders (spec/trip-format.md): `<trip id>/trip.json` and `<trip id>/photos/`.
 * The store works on any `Folder`, so the device, a test and later Drive share one layout.
 */
import { canonicalText, changeTime, copyName, expired, inRecentlyDeleted, keepPrivate, markDeleted, markRestored, mergeShared, renameTrip, stampChanges, tripSummary, type Deleted, type ChangeTime, type KeptHistory, type Photo, type PhotoId, type ShareChoices, type Trip, type TripContents, type TripId, type TripSummary } from "../domain";
import type { Folder } from "./folder";
import { findPhotoFile, findPhotoFiles, photoBaseName } from "./photo-names";
import { exportArchive, exportEstimate, exportShared, readArchive, writeNewTrip, writeOverTrip, type CheckedArchive, type Refusal, type ShareExport } from "./trip-archive";
import { UNKNOWN_REMOVAL, isId, readDeletedFile, readKeptHistory, readTripFile, readTripIn, writeDeletedFile, writeTripFile, type DeletedRead, type ReadResult, type TripFile } from "./trip-file";

export type { Folder } from "./folder";

/** A row of the trip list: a trip's summary, or why its file cannot be read (spec/features/trips.md, "Several trips"). */
export type ListedTrip = { id: TripId; summary: TripSummary } | { id: TripId; error: { reason: "invalid" | "newer-version"; detail: string } };

type Unread = { error: { reason: "invalid" | "newer-version"; detail: string } };

/** An entry of Recently deleted: the list's row, and when it was deleted or why that cannot be read. */
export type DeletedTrip = ListedTrip & { deleted: Deleted | Unread };

/**
 * What the device holds under an archive's trip id (spec/features/trips.md, "Exporting a trip"):
 * nothing, a folder that is not a trip, or a trip, readable or not. It decides what importing asks.
 */
type Held =
  | { existing: "none" }
  | { existing: "leftover" }
  /** `existingContents` is for counting what a replace removes; a trip in Recently deleted is not offered Merge. */
  | { existing: "readable"; existingSummary: TripSummary; existingContents: TripContents; recentlyDeleted: boolean }
  | { existing: "broken"; detail: string }
  | { existing: "newer-version"; detail: string };

/** A checked archive and what the device holds under its trip, ready for `importArchive`. */
export type ReadArchive = { ok: true; contents: TripContents; archive: CheckedArchive } & Held;

/** A trip's kept location history: read and checked, or why it cannot be. */
export type KeptRead = { ok: true; kept: KeptHistory } | { ok: false; error: unknown };

/** Beside the trips' folders, never inside one, so nothing that copies a trip's folder carries it. */
const keptPath = (id: TripId) => `.history/${id}.json`;

/** Whether two records ask the same of a photo's reduced copy: its name and metadata. */
const sameCopy = (a: Photo, b: Photo) => canonicalText([a.time, a.coords]) === canonicalText([b.time, b.coords]);

/** How many copies are rewritten at once when a correction renames photos. */
const REWRITE_AT_ONCE = 8;

export interface TripStoreOptions {
  /** The clock change times are read from (spec/features/sync.md, "Conflicts"). */
  now?: () => number;
  /**
   * Keeps the device's record of a trip removed for good, for sync to carry. Called before anything
   * is removed, so a record that cannot be kept stops the removal.
   */
  recordRemoval?: (id: TripId, at: ChangeTime) => void | Promise<void>;
  /**
   * Whether an account's Drive has had the trip. Another device may have restored such a trip since
   * this one last heard, so only the sync run removes it when its 30 days end.
   */
  inDrive?: (id: TripId) => boolean;
}

/** A trip's two files as they are on disk, each undefined when there is none. */
export interface TripTexts {
  record: string | undefined;
  deleted: string | undefined;
}

export class TripStore {
  private readonly now: () => number;
  private readonly recordRemoval: TripStoreOptions["recordRemoval"];
  private readonly inDrive: TripStoreOptions["inDrive"];
  private readonly listeners = new Set<() => void>();

  constructor(
    /** Read and written directly only by the sync run, which carries files as they are. */
    readonly folder: Folder,
    { now = Date.now, recordRemoval, inDrive }: TripStoreOptions = {},
  ) {
    this.now = now;
    this.recordRemoval = recordRemoval;
    this.inDrive = inDrive;
  }

  /** Calls `listener` after each change the user makes to a trip, until the returned function is called. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /** The trip's files as text; an empty trip.json, a save that stopped partway, is none. */
  async texts(id: TripId): Promise<TripTexts> {
    const record = await this.folder.read(`${id}/trip.json`);
    const deleted = await this.folder.read(`${id}/deleted.json`);
    return { record: record && record.size > 0 ? await record.text() : undefined, deleted: deleted && (await deleted.text()) };
  }

  async tripIds(): Promise<TripId[]> {
    return (await this.folder.list("")).filter(isId) as TripId[];
  }

  /**
   * Every trip not in Recently deleted, readable or not, unordered. A folder that is not a trip is
   * left out (spec/trip-format.md).
   */
  async list(): Promise<ListedTrip[]> {
    const listed: ListedTrip[] = [];
    for (const id of await this.tripIds()) {
      if (await this.binned(id)) continue;
      const row = await this.row(id);
      if (row) listed.push(row);
    }
    return listed;
  }

  /** The trips in Recently deleted, unordered. One past its 30 days is left out, removed or not yet. */
  async recentlyDeleted(): Promise<DeletedTrip[]> {
    const entries: DeletedTrip[] = [];
    for (const id of await this.tripIds()) {
      const bin = await this.binned(id);
      if (!bin || bin.expired) continue;
      const row = await this.row(id);
      if (row) entries.push({ ...row, deleted: bin.deleted });
    }
    return entries;
  }

  /**
   * Moves a trip, readable or not, to Recently deleted (spec/features/trips.md, "Deleting a
   * trip"). Only deleted.json is written: the trip itself, and its kept history, stay as they are.
   */
  async moveToRecentlyDeleted(id: TripId): Promise<void> {
    if (!(await this.load(id))) throw new Error(`this device does not hold the trip "${id}"`);
    const read = await this.deletion(id);
    if (read && !read.ok && read.reason === "newer-version") throw new Error(`the trip "${id}" was deleted by a newer version of the app (${read.detail})`);
    const deleted = markDeleted(read?.ok ? read.deleted : undefined, this.now());
    await this.writeWhole(`${id}/deleted.json`, writeDeletedFile(deleted, read?.ok ? read.raw : {}));
    this.changed();
  }

  /** Brings a trip back from Recently deleted. A deleted.json that cannot be read is written anew. */
  async restore(id: TripId): Promise<void> {
    const read = await this.deletion(id);
    if (!read) return;
    // The app never rewrites a file from a newer version (spec/trip-format.md, "Changing the format").
    if (!read.ok && read.reason === "newer-version") throw new Error(`the trip "${id}" was deleted by a newer version of the app (${read.detail})`);
    const now = this.now();
    const restored = markRestored(read.ok ? read.deleted : { deletedAt: changeTime(now) }, now);
    await this.writeWhole(`${id}/deleted.json`, writeDeletedFile(restored, read.ok ? read.raw : {}));
    this.changed();
  }

  /**
   * Removes for good the trips that have been in Recently deleted for 30 days, but for those Drive
   * has had, which stay hidden until a sync judges them.
   */
  async removeExpired(): Promise<void> {
    const failures: unknown[] = [];
    for (const id of await this.tripIds()) {
      // One that cannot be removed does not keep the others.
      try {
        if ((await this.binned(id))?.expired && !this.inDrive?.(id)) await this.removeForGood(id);
      } catch (e) {
        failures.push(e);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  /** The cover photo's copy for the trip's row, undefined when it has none or it cannot be read. */
  async cover(id: TripId): Promise<Blob | undefined> {
    // NOTE: reads trip.json again after list() did. A list holds a few dozen trips at most; keep
    // the record in memory if that ever shows.
    const result = await this.load(id);
    if (!result?.ok) return undefined;
    const { contents } = result.file;
    const coverId = tripSummary(contents).coverPhotoId;
    const photo = contents.photos.find((p) => p.id === coverId);
    return photo && this.photo(photo);
  }

  /**
   * Removes a trip with its photos for good (spec/features/trips.md, "Deleting a trip"). Its kept location
   * history goes first, so none is ever left for a trip that is gone; then trip.json, so a delete that stops halfway leaves a folder that is not a trip, never a trip without
   * its photos. A trip that cannot be read is removed the same way.
   */
  async removeForGood(id: TripId): Promise<void> {
    await this.recordRemoval?.(id, changeTime(this.now()));
    await this.purge(id);
    this.changed();
  }

  /** `removeForGood` without the record, for sync, which has its own. */
  async purge(id: TripId): Promise<void> {
    await this.forgetHistory(id);
    await this.folder.remove(`${id}/trip.json`);
    await this.folder.remove(id);
  }

  /** Undefined when nothing is kept for the trip; a file that cannot be read is an error, never that. */
  async keptHistory(id: TripId): Promise<KeptRead | undefined> {
    try {
      const blob = await this.folder.read(keptPath(id));
      return blob && { ok: true, kept: readKeptHistory(await blob.text()) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async keepHistory(id: TripId, kept: KeptHistory): Promise<void> {
    await this.writeWhole(keptPath(id), JSON.stringify(kept));
  }

  async forgetHistory(id: TripId): Promise<void> {
    await this.folder.remove(keptPath(id));
  }

  /**
   * Undefined when there is no such trip; otherwise the checked file or why it was refused. An
   * empty trip.json is a save that stopped partway, so it is no trip either (spec/trip-format.md).
   */
  async load(id: TripId): Promise<ReadResult | undefined> {
    const blob = await this.folder.read(`${id}/trip.json`);
    if (!blob || blob.size === 0) return undefined;
    return readTripIn(id, await blob.text());
  }

  /** Saves a new trip, empty (spec/features/trips.md). Refuses a folder already there, so no trip is overwritten. */
  async create(trip: Trip): Promise<TripContents> {
    if ((await this.folder.list("")).includes(trip.id)) throw new Error(`a trip folder "${trip.id}" already exists`);
    return this.save({ contents: { trip, places: [], logs: [], photos: [] }, unknown: new Map() }, undefined);
  }

  /**
   * Writes trip.json with what changed since `base` stamped, and gives the contents as written,
   * which are the base of the next edit. `base` is the version this edit started from, not what is
   * on disk, so two saves from one version never read each other's additions as deletions; it is
   * undefined only for a trip with no earlier version.
   */
  async save(file: TripFile, base: TripContents | undefined): Promise<TripContents> {
    // Here, so that every path that moves photos keeps private ones private.
    const contents = stampChanges(base, base ? keepPrivate(base, file.contents) : file.contents, this.now());
    const text = writeTripFile({ ...file, contents });
    await this.folder.write(`${contents.trip.id}/trip.json`, new Blob([text], { type: "application/json" }));
    this.changed();
    return contents;
  }

  /**
   * Saves the trip without `photos`, then removes their files (spec/trip-format.md, "Deleting
   * photos"). trip.json goes first, so a stop between the two leaves files no record names, which
   * are ignored. A file is kept when a photo in the saved trip has the same hash, as one imported
   * again meanwhile does; a removal that fails is left, not reported.
   */
  async saveRemovingPhotos(file: TripFile, photos: Photo[], base: TripContents | undefined): Promise<TripContents> {
    const contents = await this.save(file, base);
    if (photos.length === 0) return contents;
    const dir = `${file.contents.trip.id}/photos`;
    const kept = new Set(file.contents.photos.map((p) => p.contentHash));
    const names = await this.folder.list(dir).catch((): string[] => []);
    for (const photo of photos) {
      if (kept.has(photo.contentHash)) continue;
      for (const name of findPhotoFiles(names, photo)) await this.folder.remove(`${dir}/${name}`).catch(() => undefined);
    }
    return contents;
  }

  /**
   * Gives a trip a new name (spec/features/trips.md, "Renaming a trip"): one save of trip.json,
   * unknown fields kept. A trip not held, or one the app cannot read, is refused with nothing
   * written, since the app never rewrites a file it cannot read.
   */
  async rename(id: TripId, name: string): Promise<void> {
    const result = await this.load(id);
    if (!result) throw new Error(`this device does not hold the trip "${id}"`);
    if (!result.ok) throw new Error(`the trip "${id}" cannot be read (${result.detail})`);
    await this.save({ ...result.file, contents: renameTrip(result.file.contents, name) }, result.file.contents);
  }

  /** Stores a photo's reduced copy under its name. The photo's record goes in with the next save. */
  async savePhoto(photo: Photo, jpeg: Blob): Promise<void> {
    await this.folder.write(`${photo.tripId}/photos/${photoBaseName(photo)}.jpg`, jpeg);
  }

  async photo(photo: Photo): Promise<Blob | undefined> {
    const dir = `${photo.tripId}/photos`;
    const name = findPhotoFile(await this.folder.list(dir), photo);
    return name === undefined ? undefined : this.folder.read(`${dir}/${name}`);
  }

  /**
   * Gives each photo's reduced copy the name its record asks for (spec/trip-format.md, "Names
   * follow edits"): an interrupted rename, or an archive imported with its own names, leaves names
   * that disagree with trip.json, and the hash still finds the files. A stale twin of a correctly
   * named file is removed, since `photo` takes the first match and export copies every file.
   * Files no record names are left alone.
   */
  async correctNames(contents: TripContents): Promise<void> {
    // TODO: when Drive keeps originals, correct `originals/` the same way, keeping each file's own
    // extension (spec/trip-format.md, "Layout"); the device never holds them.
    const dir = `${contents.trip.id}/photos`;
    // NOTE: a listing, rename or removal that fails is left for the next open. The name is only
    // stale, the photo is still found by its hash, so it must not turn a loaded trip into a failed open.
    const names = await this.folder.list(dir).catch((): string[] => []);
    for (const photo of contents.photos) {
      const want = `${photoBaseName(photo)}.jpg`;
      try {
        const found = findPhotoFiles(names, photo).filter((n) => n.endsWith(".jpg"));
        const keep = found.includes(want) ? want : found[0];
        if (keep === undefined) continue;
        if (keep !== want) await this.folder.rename(`${dir}/${keep}`, `${dir}/${want}`);
        for (const name of found) if (name !== keep) await this.folder.remove(`${dir}/${name}`);
      } catch {
        continue;
      }
    }
  }

  /**
   * Saves the trip, then brings the files of the photos `photoIds` names into line with their
   * records: each reduced copy renamed to its new time and its metadata rewritten by `rewrite`
   * (spec/features/photo-import.md, "Correcting a camera's clock", "The photos' files").
   * trip.json goes first, so a correction cut short leaves names `correctNames` fixes on the next open.
   */
  async saveWithPhotoTimes(file: TripFile, photoIds: PhotoId[], rewrite: (copy: Blob, photo: Photo) => Promise<Blob>, base: TripContents | undefined): Promise<TripContents> {
    const contents = await this.save(file, base);
    await this.rewritePhotoFiles(contents, photoIds, rewrite);
    return contents;
  }

  private async rewritePhotoFiles(contents: TripContents, photoIds: PhotoId[], rewrite: (copy: Blob, photo: Photo) => Promise<Blob>): Promise<void> {
    // TODO: when Drive keeps originals, rewrite and rename `originals/` the same way, keeping each
    // file's own extension (spec/trip-format.md, "Layout"); the device never holds them.
    const dir = `${contents.trip.id}/photos`;
    const wanted = new Set(photoIds);
    // NOTE: a failure past this point is left for the next open, like `correctNames`: the
    // correction is saved, the files still carry their hash, and the photo is found by it. The
    // correction is not reported as failed for that, though a copy keeps its old name and
    // metadata until the trip is opened again.
    const names = await this.folder.list(dir).catch((): string[] => []);
    // Every new file is written before any old one goes, so a photo is never without a copy, and
    // the old names go together, in one short burst: a reader listing the folder meanwhile finds
    // every name it was told of, bar the few moments of that burst.
    const stale: string[] = [];
    const rewriteOne = async (photo: Photo): Promise<void> => {
      const want = `${photoBaseName(photo)}.jpg`;
      try {
        const found = findPhotoFiles(names, photo).filter((n) => n.endsWith(".jpg"));
        const keep = found.includes(want) ? want : found[0];
        if (keep === undefined) return;
        const copy = await this.folder.read(`${dir}/${keep}`);
        if (!copy) return;
        await this.folder.write(`${dir}/${want}`, await rewrite(copy, photo));
        stale.push(...found.filter((n) => n !== want));
      } catch {
        // Left for the next open, as above.
      }
    };
    const named = contents.photos.filter((p) => wanted.has(p.id));
    // A few at once: each copy is held in memory while it is rewritten.
    for (let i = 0; i < named.length; i += REWRITE_AT_ONCE) await Promise.all(named.slice(i, i + REWRITE_AT_ONCE).map(rewriteOne));
    await Promise.all(stale.map((name) => this.folder.remove(`${dir}/${name}`).catch(() => undefined)));
  }

  /** The trip's folder as one zip (spec/trip-format.md, "Where the folders live"). */
  exportArchive(id: TripId): Promise<Blob> {
    return exportArchive(this.folder, id);
  }

  /** The trip as the export sheet chose it (spec/features/trips.md, "Exporting a trip"). */
  exportShared(id: TripId, options: ShareExport): Promise<Blob> {
    return exportShared(this.folder, id, options);
  }

  exportEstimate(id: TripId, choices: ShareChoices): Promise<{ photos: number; bytes: number }> {
    return exportEstimate(this.folder, id, choices);
  }

  /**
   * Checks a zip made by `exportArchive` or rezipped by hand, and tells what the device holds under
   * its trip, so the user can choose before anything is written. Writes nothing.
   */
  async readArchive(zip: Blob): Promise<ReadArchive | Refusal> {
    const read = await readArchive(zip);
    if (!read.ok) return read;
    const { contents } = read.archive;
    return { ok: true, contents, archive: read.archive, ...(await this.held(contents.trip.id)) };
  }

  /**
   * Writes a read archive (spec/features/trips.md, "Exporting a trip"): as a trip the device does
   * not hold ("new"), in place of the device's version ("replace"), beside it under `newId`
   * ("copy"), or into it, item by item ("merge"), `rewrite` writing the copies of photos whose
   * time or point the merge changed. Gives the id of the trip written. What the device holds is
   * checked again, since it may have changed while the user chose.
   */
  async importArchive(read: ReadArchive, mode: "new" | "replace"): Promise<TripId>;
  async importArchive(read: ReadArchive, mode: "copy", newId: TripId): Promise<TripId>;
  async importArchive(read: ReadArchive, mode: "merge", rewrite: (copy: Blob, photo: Photo) => Promise<Blob>): Promise<TripId>;
  async importArchive(read: ReadArchive, mode: "new" | "replace" | "copy" | "merge", extra?: TripId | ((copy: Blob, photo: Photo) => Promise<Blob>)): Promise<TripId> {
    const { archive } = read;
    const id = archive.contents.trip.id;
    const held = await this.load(id);
    switch (mode) {
      case "new": {
        if (held) throw new Error(`this device already holds the trip "${id}"`);
        // A full archive's trip.json goes in byte for byte; a share export's loses its sharing fields.
        const json = archive.shared ? tripBlob(this.imported(archive)) : new Blob([archive.json], { type: "application/json" });
        await writeNewTrip(this.folder, id, archive, json);
        this.changed();
        return id;
      }
      case "replace": {
        // The app never rewrites a file it cannot read (spec/trip-format.md, "Changing the format").
        if (held && !held.ok && held.reason === "newer-version") throw new Error(`the trip "${id}" on this device was saved by a newer version of the app (${held.detail})`);
        const deletion = await this.deletion(id);
        if (deletion && !deletion.ok && deletion.reason === "newer-version") throw new Error(`the trip "${id}" on this device was deleted by a newer version of the app (${deletion.detail})`);
        await writeOverTrip(this.folder, archive, this.replacement(archive, held?.ok ? held.file.contents : undefined));
        // After trip.json, so a stop between the two leaves the new trip whole, still in Recently deleted.
        if (await this.binned(id)) await this.restore(id);
        this.changed();
        return id;
      }
      case "copy": {
        if (typeof extra !== "string") throw new Error("a copy needs a new trip id");
        const name = copyName(archive.contents.trip.name, await this.takenNames());
        let json: Blob;
        if (archive.shared) {
          const file = this.imported(archive);
          json = tripBlob({ ...file, contents: { ...file.contents, trip: { ...file.contents.trip, id: extra, name } } });
        } else json = renamed(archive.json, extra, name);
        await writeNewTrip(this.folder, extra, archive, json);
        this.changed();
        return extra;
      }
      case "merge": {
        if (typeof extra !== "function") throw new Error("a merge needs a way to rewrite copies");
        if (!held?.ok) throw new Error(`the trip "${id}" on this device cannot be read, so there is nothing to merge into`);
        if (await this.binned(id)) throw new Error(`the trip "${id}" is in Recently deleted, so it is not merged into`);
        await this.merge(archive, held.file, extra);
        return id;
      }
    }
  }

  /**
   * Merges an archive into the device's readable version (spec/trip-format.md, "Where the folders
   * live", "Merging"): the photo files the device does not have, then trip.json in one write, then
   * the copies of photos whose time or point changed. No photo file is lost and nothing is stamped.
   */
  private async merge(archive: CheckedArchive, device: TripFile, rewrite: (copy: Blob, photo: Photo) => Promise<Blob>): Promise<void> {
    const file = readArchived(archive);
    const contents = mergeShared(device.contents, file.contents, archive.shared?.partial ?? false);
    const dir = `${contents.trip.id}/photos`;
    const names = await this.folder.list(dir);
    const mine = new Map(device.contents.photos.map((p) => [p.contentHash, p]));
    const theirs = new Map(file.contents.photos.map((p) => [p.contentHash, p]));
    const changed: PhotoId[] = [];
    for (const photo of contents.photos) {
      let before = mine.get(photo.contentHash);
      if (findPhotoFile(names, photo) === undefined) {
        const from = findPhotoFile([...archive.photos.keys()], photo);
        const data = from === undefined ? undefined : archive.photos.get(from);
        if (data) {
          await this.folder.write(`${dir}/${photoBaseName(photo)}.jpg`, new Blob([data]));
          before = theirs.get(photo.contentHash);
        }
      }
      if (before && !sameCopy(before, photo)) changed.push(photo.id);
    }
    await this.folder.write(`${contents.trip.id}/trip.json`, tripBlob({ contents, unknown: mergedUnknown(device, file) }));
    await this.rewritePhotoFiles(contents, changed, rewrite);
    this.changed();
  }

  /** A share export's trip as it goes to the device: where it came from set, which is not an edit. */
  private imported(archive: CheckedArchive): TripFile {
    const { contents, unknown } = readArchived(archive);
    const sharedBy = archive.shared?.sharedBy;
    const importedFrom = { ...(sharedBy !== undefined && { sharedBy }), at: this.now() };
    return { contents: { ...contents, trip: { ...contents.trip, importedFrom } }, unknown };
  }

  /**
   * Moves a readable trip, with its photos and kept history, under `newId` as "<name> (copy)": for a
   * trip that was removed for good elsewhere while this device held it unsynced.
   */
  async keepUnder(id: TripId, newId: TripId): Promise<void> {
    const result = await this.load(id);
    if (!result?.ok) throw new Error(`the trip "${id}" cannot be read`);
    const name = copyName(result.file.contents.trip.name, await this.takenNames());
    for (const photo of await this.folder.list(`${id}/photos`)) {
      const copy = await this.folder.read(`${id}/photos/${photo}`);
      if (copy) await this.folder.write(`${newId}/photos/${photo}`, copy);
    }
    const kept = await this.folder.read(keptPath(id));
    if (kept) await this.folder.write(keptPath(newId), kept);
    // Last, so a stop before it leaves the old trip whole and no half of the new one listed.
    const json = new Uint8Array(await (await this.folder.read(`${id}/trip.json`))?.arrayBuffer() ?? new ArrayBuffer(0));
    await this.folder.write(`${newId}/trip.json`, renamed(json, newId, name));
    await this.purge(id);
  }

  private async takenNames(): Promise<string[]> {
    return [...(await this.list()), ...(await this.recentlyDeleted())].flatMap((t) => ("summary" in t ? [t.summary.name] : []));
  }

  /**
   * The archive's trip.json stamped as an edit of the device's version, so that the user's
   * "Replace" still holds after a sync (spec/trip-format.md, "Replacing"). With no version that can
   * be read, everything in it is new.
   */
  private replacement(archive: CheckedArchive, device: TripContents | undefined): Blob {
    const file = archive.shared ? this.imported(archive) : readArchived(archive);
    return tripBlob({ ...file, contents: stampChanges(device, file.contents, this.now()) });
  }

  private async row(id: TripId): Promise<ListedTrip | undefined> {
    const result = await this.load(id);
    if (!result) return undefined;
    return result.ok ? { id, summary: tripSummary(result.file.contents) } : { id, error: { reason: result.reason, detail: result.detail } };
  }

  private async deletion(id: TripId): Promise<DeletedRead | undefined> {
    const blob = await this.folder.read(`${id}/deleted.json`);
    return blob && readDeletedFile(await blob.text());
  }

  /**
   * Undefined for a trip not in Recently deleted. One whose deleted.json cannot be read is in it,
   * with no time to count from, so it never expires (spec/trip-format.md, "deleted.json").
   */
  private async binned(id: TripId): Promise<{ deleted: Deleted | Unread; expired: boolean } | undefined> {
    const read = await this.deletion(id);
    if (!read) return undefined;
    if (!read.ok) return { deleted: { error: { reason: read.reason, detail: read.detail } }, expired: false };
    if (!inRecentlyDeleted(read.deleted)) return undefined;
    return { deleted: read.deleted, expired: expired(read.deleted, this.now()) };
  }

  /**
   * Writes a JSON file. A first write that fails can leave an empty file, which would read as one
   * that cannot be read though nothing was ever written, so it is removed.
   */
  private async writeWhole(path: string, text: string): Promise<void> {
    const before = await this.folder.read(path);
    try {
      await this.folder.write(path, new Blob([text], { type: "application/json" }));
    } catch (error) {
      if (!before) await this.folder.remove(path).catch(() => undefined);
      throw error;
    }
  }

  private async held(id: TripId): Promise<Held> {
    const result = await this.load(id);
    if (!result) return (await this.tripIds()).includes(id) ? { existing: "leftover" } : { existing: "none" };
    // Replacing would have to write restoredAt into a file from a newer version, so it is not offered.
    const deletion = await this.deletion(id);
    if (deletion && !deletion.ok && deletion.reason === "newer-version") return { existing: "newer-version", detail: deletion.detail };
    if (result.ok) return { existing: "readable", existingSummary: tripSummary(result.file.contents), existingContents: result.file.contents, recentlyDeleted: (await this.binned(id)) !== undefined };
    return result.reason === "newer-version" ? { existing: "newer-version", detail: result.detail } : { existing: "broken", detail: result.detail };
  }
}

/** An archive's trip.json as read, without the share export's own fields, which are never kept. */
function readArchived(archive: CheckedArchive): TripFile {
  const read = readTripFile(new TextDecoder().decode(archive.json));
  if (!read.ok) throw new Error(`the archive's trip.json no longer reads (${read.detail})`);
  return { contents: read.file.contents, unknown: read.file.unknown };
}

const tripBlob = (file: TripFile) => new Blob([writeTripFile(file)], { type: "application/json" });

/**
 * The unknown fields after a merge from a file: the device's, which a share export may have dropped,
 * overlaid with the file's for what the file adds or changed later. The file's removal records are
 * not taken, since a merge never deletes.
 */
function mergedUnknown(device: TripFile, file: TripFile): TripFile["unknown"] {
  const stamps = ({ contents }: TripFile) =>
    new Map<string, number>([
      ["trip", contents.trip.changedAt ?? -Infinity],
      ...contents.places.map((p): [string, number] => [`place:${p.id}`, p.changedAt ?? -Infinity]),
      ...contents.logs.map((l): [string, number] => [`log:${l.id}`, l.changedAt ?? -Infinity]),
      ...contents.photos.map((p): [string, number] => [`photo:${p.id}`, p.changedAt ?? -Infinity]),
      ...(contents.groups ?? []).map((g): [string, number] => [`group:${g.id}`, g.changedAt ?? -Infinity]),
    ]);
  const [mine, theirs] = [stamps(device), stamps(file)];
  const unknown = new Map(device.unknown);
  for (const [key, value] of file.unknown) {
    if (key.startsWith("removed:") || key.startsWith(UNKNOWN_REMOVAL) || key === "trip.importedFrom") continue;
    const item = /^(?:(?:place|log|photo|group):[^.]+|trip)/.exec(key)?.[0];
    const before = item === undefined ? undefined : mine.get(item);
    const newer = before === undefined || (theirs.get(item ?? "") ?? -Infinity) > before;
    unknown.set(key, newer ? { ...unknown.get(key), ...value } : { ...value, ...unknown.get(key) });
  }
  return unknown;
}

/**
 * trip.json with only `trip.id` and `trip.name` changed (spec/trip-format.md, "Keeping both"). It
 * edits the file as JSON rather than writing the record again, so everything else, unknown fields
 * included, stays exactly as the archive had it.
 */
function renamed(json: Uint8Array, id: TripId, name: string): Blob {
  const file = JSON.parse(new TextDecoder().decode(json)) as { trip: Record<string, unknown> };
  file.trip.id = id;
  file.trip.name = name;
  return new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: "application/json" });
}

/** A folder held in memory, for tests. Data in it is gone on reload, so the app never uses it. */
export function fakeFolder(): Folder {
  const files = new Map<string, Blob>();
  return {
    list(dir) {
      const prefix = dir === "" ? "" : `${dir}/`;
      const names = [...files.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length).split("/")[0] ?? "");
      return Promise.resolve([...new Set(names)]);
    },
    read: (path) => Promise.resolve(files.get(path)),
    write(path, data) {
      files.set(path, data);
      return Promise.resolve();
    },
    remove(path) {
      for (const p of [...files.keys()]) if (p === path || p.startsWith(`${path}/`)) files.delete(p);
      return Promise.resolve();
    },
    rename(from, to) {
      const data = files.get(from);
      if (data) {
        files.delete(from);
        files.set(to, data);
      }
      return Promise.resolve();
    },
  };
}
