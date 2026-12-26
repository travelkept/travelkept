/**
 * Where synced trips are kept (spec/features/sync.md, "What is stored in Drive"): each trip's
 * record, its deletion and its photos, and a record of each trip removed for good. Named for what it
 * does rather than after Drive (spec/implementation-guidelines.md, "Structure"). The in-memory fake
 * is here too, and needs no browser, so tests outside the page can use it.
 */
import { changeTime, type ChangeTime, type SyncErrorKind, type TripId } from "../domain";

export type RemoteErrorKind = SyncErrorKind;

/** Every failure of a `RemoteTrips` call. Callers read `kind`, which also survives being passed between pages. */
export class RemoteError extends Error {
  constructor(readonly kind: RemoteErrorKind, message: string) {
    super(message);
    this.name = "RemoteError";
  }
}

/** A file as listed: equal bytes give an equal `checksum`, and any write gives a new `version`. */
export interface RemoteFile {
  checksum: string;
  version: string;
}

/** One copy of a trip. A trip held twice, as two first uploads at once can leave it, is two entries. */
export interface RemoteTrip {
  id: TripId;
  copy: string;
  record?: RemoteFile;
  deleted?: RemoteFile;
  /** The names of the photo copies, not read. */
  photos: string[];
}

export interface TripRemoval {
  id: TripId;
  at: ChangeTime;
}

/** A removal record that cannot be read, naming its trip by its file's name. */
export interface UnreadableRemoval {
  id: TripId;
  unreadable: string;
}

/** Reads take a `copy` to choose one; without it, and for every write, the oldest copy is used. */
export interface RemoteTrips {
  /** Every trip, a trip's copies oldest first. */
  list(): Promise<RemoteTrip[]>;
  readRecord(id: TripId, copy?: string): Promise<Blob | undefined>;
  /**
   * Writes the record only over the `expected` version, undefined for none, and says "changed"
   * with nothing written when another device wrote meanwhile.
   */
  writeRecord(id: TripId, data: Blob, expected: string | undefined): Promise<"written" | "changed">;
  readDeleted(id: TripId, copy?: string): Promise<Blob | undefined>;
  writeDeleted(id: TripId, data: Blob): Promise<void>;
  readPhoto(id: TripId, name: string, copy?: string): Promise<Blob | undefined>;
  writePhoto(id: TripId, name: string, data: Blob): Promise<void>;
  renamePhoto(id: TripId, from: string, to: string): Promise<void>;
  removePhotos(id: TripId, names: string[]): Promise<void>;
  /** Removes the trip's record, deletion and photos from every copy, never its originals. */
  removeTrip(id: TripId): Promise<void>;
  removeCopy(id: TripId, copy: string): Promise<void>;
  listRemovals(): Promise<(TripRemoval | UnreadableRemoval)[]>;
  writeRemoval(removal: TripRemoval): Promise<void>;
}

// ---- The fake ----

type Op = keyof RemoteTrips;

export interface FakeRemoteTrips extends RemoteTrips {
  /** Every file, "<trip>/trip.json", "<trip>/photos/<name>", "removed/<trip>.json", once per copy, sorted. */
  paths(): string[];
  /** A file of the oldest copy. */
  read(path: string): Blob | undefined;
  /** Writes as another device would, never failing. */
  put(path: string, data: Blob | string): void;
  drop(path: string): void;
  /** A second folder for the trip, made after the first. */
  addCopy(id: TripId, files: Record<string, Blob | string>): void;
  /** Fails calls (of `op`, all when left out) from now on, or the `times` next, after letting `after` through. */
  fail(kind: RemoteErrorKind, options?: { op?: Op; times?: number; after?: number }): void;
  heal(): void;
  /** Runs `run` once, before the next call of `op`. */
  before(op: Op, run: () => void | Promise<void>): void;
  /** "<op> <trip id>[ <photo name>]" for each call, oldest first. */
  calls: string[];
}

interface FakeFile {
  data: Blob;
  version: number;
}

interface FakeCopy {
  key: string;
  top: string;
  files: Map<string, FakeFile>;
}

/** The record of a removal as it is kept (spec/trip-format.md, "Removed trips"). */
export function removalText({ id, at }: TripRemoval): string {
  return `${JSON.stringify({ schemaVersion: 1, id, at: new Date(at).toISOString() }, null, 2)}\n`;
}

/** The record in the file named for the trip `id`, or why it cannot be read. */
export function readRemoval(id: TripId, text: string): TripRemoval | UnreadableRemoval {
  const unreadable = (why: string): UnreadableRemoval => ({ id, unreadable: `removed/${id}.json: ${why}` });
  let file: { schemaVersion?: unknown; id?: unknown; at?: unknown } | null;
  try {
    file = JSON.parse(text) as typeof file;
  } catch {
    return unreadable("not JSON");
  }
  // A newer version is never read partly (spec/trip-format.md, "Changing the format").
  if (file?.schemaVersion !== 1) return unreadable(`schemaVersion ${JSON.stringify(file?.schemaVersion)}, but this app reads 1`);
  if (file.id !== id) return unreadable("id does not match the file's name");
  const time = typeof file.at === "string" ? Date.parse(file.at) : NaN;
  return Number.isNaN(time) ? unreadable("at is not an instant") : { id, at: changeTime(time) };
}

async function checksumOf(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await data.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function fakeRemoteTrips(): FakeRemoteTrips {
  // Oldest first. The removal records live in the folder "removed", as in Drive.
  const copies: FakeCopy[] = [];
  let made = 0;
  let version = 0;
  let failures: { kind: RemoteErrorKind; op?: Op; left: number; after: number }[] = [];
  let hooks: { op: Op; run: () => void | Promise<void> }[] = [];
  const calls: string[] = [];

  const newCopy = (top: string): FakeCopy => {
    const copy = { key: `copy-${String((made += 1))}`, top, files: new Map<string, FakeFile>() };
    copies.push(copy);
    return copy;
  };
  const copyOf = (top: string, key?: string) => copies.find((c) => c.top === top && (key === undefined || c.key === key));
  const split = (path: string) => {
    const [top = "", ...rest] = path.split("/");
    return { top, rest: rest.join("/") };
  };
  const fileAt = (top: string, rest: string, key?: string) => copyOf(top, key)?.files.get(rest);
  const set = (top: string, rest: string, data: Blob) => {
    (copyOf(top) ?? newCopy(top)).files.set(rest, { data, version: (version += 1) });
  };
  const asBlob = (data: Blob | string) => (typeof data === "string" ? new Blob([data]) : data);

  const call = async (op: Op, ...about: string[]) => {
    calls.push([op, ...about].join(" "));
    const hook = hooks.find((h) => h.op === op);
    if (hook) {
      hooks = hooks.filter((h) => h !== hook);
      await hook.run();
    }
    for (const failure of failures) {
      if (failure.op !== undefined && failure.op !== op) continue;
      if (failure.after > 0) failure.after -= 1;
      else if (failure.left > 0) {
        failure.left -= 1;
        throw new RemoteError(failure.kind, `${failure.kind} (fake)`);
      }
    }
  };

  /** A trip's files a removal takes: all but its originals. */
  const strip = (copy: FakeCopy) => {
    for (const rest of [...copy.files.keys()]) if (!rest.startsWith("originals/")) copy.files.delete(rest);
    if (copy.files.size === 0) copies.splice(copies.indexOf(copy), 1);
  };

  return {
    calls,
    paths: () => copies.flatMap((c) => [...c.files.keys()].map((rest) => `${c.top}/${rest}`)).sort(),
    read: (path) => {
      const { top, rest } = split(path);
      return fileAt(top, rest)?.data;
    },
    put(path, data) {
      const { top, rest } = split(path);
      set(top, rest, asBlob(data));
    },
    drop(path) {
      const { top, rest } = split(path);
      copyOf(top)?.files.delete(rest);
    },
    addCopy(id, files) {
      const copy = newCopy(id);
      for (const [rest, data] of Object.entries(files)) copy.files.set(rest, { data: asBlob(data), version: (version += 1) });
    },
    fail(kind, { op, times = Infinity, after = 0 } = {}) {
      failures.push({ kind, left: times, after, ...(op !== undefined && { op }) });
    },
    heal() {
      failures = [];
    },
    before(op, run) {
      hooks.push({ op, run });
    },

    async list() {
      await call("list");
      const listed: RemoteTrip[] = [];
      for (const copy of copies) {
        if (copy.top === "removed" || copy.top.startsWith(".")) continue;
        const entry: RemoteTrip = { id: copy.top as TripId, copy: copy.key, photos: [] };
        const about = async (file: FakeFile | undefined) => file && { checksum: await checksumOf(file.data), version: String(file.version) };
        const record = await about(copy.files.get("trip.json"));
        const deleted = await about(copy.files.get("deleted.json"));
        if (record) entry.record = record;
        if (deleted) entry.deleted = deleted;
        entry.photos = [...copy.files.keys()].filter((rest) => rest.startsWith("photos/")).map((rest) => rest.slice("photos/".length));
        listed.push(entry);
      }
      return listed;
    },
    async readRecord(id, copy) {
      await call("readRecord", id);
      return fileAt(id, "trip.json", copy)?.data;
    },
    async writeRecord(id, data, expected) {
      await call("writeRecord", id);
      const held = fileAt(id, "trip.json");
      // None may arrive as null from a caller in another page, where arguments pass as JSON.
      if ((held ? String(held.version) : null) !== (expected ?? null)) return "changed";
      set(id, "trip.json", data);
      return "written";
    },
    async readDeleted(id, copy) {
      await call("readDeleted", id);
      return fileAt(id, "deleted.json", copy)?.data;
    },
    async writeDeleted(id, data) {
      await call("writeDeleted", id);
      set(id, "deleted.json", data);
    },
    async readPhoto(id, name, copy) {
      await call("readPhoto", id, name);
      return fileAt(id, `photos/${name}`, copy)?.data;
    },
    async writePhoto(id, name, data) {
      await call("writePhoto", id, name);
      set(id, `photos/${name}`, data);
    },
    async renamePhoto(id, from, to) {
      await call("renamePhoto", id, from);
      const files = copyOf(id)?.files;
      const file = files?.get(`photos/${from}`);
      if (!files || !file) return;
      files.delete(`photos/${from}`);
      files.set(`photos/${to}`, file);
    },
    async removePhotos(id, names) {
      await call("removePhotos", id);
      for (const name of names) copyOf(id)?.files.delete(`photos/${name}`);
    },
    async removeTrip(id) {
      await call("removeTrip", id);
      for (const copy of copies.filter((c) => c.top === id)) strip(copy);
    },
    async removeCopy(id, key) {
      await call("removeCopy", id);
      const copy = copyOf(id, key);
      if (copy) strip(copy);
    },
    async listRemovals() {
      await call("listRemovals");
      const removals: (TripRemoval | UnreadableRemoval)[] = [];
      for (const [name, file] of copies.filter((c) => c.top === "removed").flatMap((c) => [...c.files])) {
        if (name.endsWith(".json")) removals.push(readRemoval(name.slice(0, -".json".length) as TripId, await file.data.text()));
      }
      return removals;
    },
    async writeRemoval(removal) {
      await call("writeRemoval", removal.id);
      set("removed", `${removal.id}.json`, new Blob([removalText(removal)]));
    },
  };
}
