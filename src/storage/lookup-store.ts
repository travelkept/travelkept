/**
 * The place lookups kept on this device (spec/trip-format.md, "Where the folders live"): one JSON
 * file per kind in `.lookups/`, beside the trips' folders and never inside one, so nothing that
 * copies a trip's folder carries it.
 */
import { KEPT_FOR_MS, type LookupKind, type LookupMemory, type TripId } from "../domain";
import type { Folder } from "./folder";

/** At most this many of a kind, the one written longest ago dropped first. */
const MOST = 1000;
const KINDS: readonly LookupKind[] = ["poi", "circle", "city"];
const path = (kind: LookupKind) => `.lookups/${kind}.json`;

interface Entry {
  value?: unknown;
  writtenAt: number;
  /** The trips that asked, so removing the last of them for good removes the answer. */
  trips: string[];
}
type Entries = Map<string, Entry>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isEntry = (v: unknown): v is Entry =>
  isObject(v) && typeof v.writtenAt === "number" && Array.isArray(v.trips) && v.trips.every((t) => typeof t === "string");

/** The entries in a file's text. A file that fails the check holds nothing: it is only a cache. */
function entriesIn(text: string): Entries {
  try {
    const file: unknown = JSON.parse(text);
    if (!isObject(file) || !isObject(file.entries)) return new Map();
    const entries = Object.entries(file.entries);
    return entries.every((e): e is [string, Entry] => isEntry(e[1])) ? new Map<string, Entry>(entries) : new Map<string, Entry>();
  } catch {
    return new Map();
  }
}

export function lookupStore(folder: Folder, { now }: { now: () => number }): LookupMemory {
  /** Everything in the kind's file. Read afresh each time, so a failed write leaves nothing to undo. */
  async function all(kind: LookupKind): Promise<Entries> {
    const blob = await folder.read(path(kind));
    return blob ? entriesIn(await blob.text()) : new Map<string, Entry>();
  }

  /** The kind's answers still in date, which the next write of the file is made from. */
  async function load(kind: LookupKind): Promise<Entries> {
    const entries = await all(kind);
    const oldest = now() - KEPT_FOR_MS[kind];
    for (const [key, { writtenAt }] of entries) if (writtenAt < oldest) entries.delete(key);
    return entries;
  }

  async function save(kind: LookupKind, entries: Entries): Promise<void> {
    const kept = [...entries].sort(([, a], [, b]) => a.writtenAt - b.writtenAt).slice(-MOST);
    await folder.write(path(kind), new Blob([JSON.stringify({ entries: Object.fromEntries(kept) })], { type: "application/json" }));
  }

  // One at a time, so no two writes of a file start from the same read.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const done = last.then(run);
    last = done.catch(() => undefined);
    return done;
  };

  /** Rewrites each kind `change` changes. A trip's tags are cleared whether or not an answer is in date. */
  const changeEach = (change: (entries: Entries) => boolean) => inTurn(async () => {
    for (const kind of KINDS) {
      const entries = await all(kind);
      if (change(entries)) await save(kind, entries);
    }
  });

  return {
    get: (kind, key, trip) => inTurn(async () => {
      const entries = await load(kind);
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (!entry.trips.includes(trip)) {
        entry.trips.push(trip);
        await save(kind, entries);
      }
      return { value: entry.value, writtenAt: entry.writtenAt };
    }),
    list: (kind) => inTurn(async () => [...(await load(kind))].map(([key, { value, writtenAt }]) => ({ key, value, writtenAt }))),
    put: (kind, key, value, trip) => inTurn(async () => {
      const entries = await load(kind);
      const trips = new Set([...(entries.get(key)?.trips ?? []), trip]);
      entries.set(key, { value, writtenAt: now(), trips: [...trips] });
      await save(kind, entries);
    }),
    forget: (kind, key) => inTurn(async () => {
      const entries = await load(kind);
      if (entries.delete(key)) await save(kind, entries);
    }),
    dropTrip: (trip: TripId) => changeEach((entries) => {
      let changed = false;
      for (const [key, entry] of entries) {
        if (!entry.trips.includes(trip)) continue;
        changed = true;
        entry.trips = entry.trips.filter((t) => t !== trip);
        if (entry.trips.length === 0) entries.delete(key);
      }
      return changed;
    }),
    retag: (from, to) => changeEach((entries) => {
      let changed = false;
      for (const entry of entries.values()) {
        if (!entry.trips.includes(from)) continue;
        changed = true;
        entry.trips = [...new Set(entry.trips.map((t) => (t === from ? to : t)))];
      }
      return changed;
    }),
  };
}
