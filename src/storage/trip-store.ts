/**
 * Trips kept as folders (spec/trip-format.md): `<trip id>/trip.json` and `<trip id>/photos/`.
 * The store works on any `Folder`, so the device, a test and later Drive share one layout.
 */
import type { Photo, Trip, TripId } from "../domain";
import { findPhotoFile, photoBaseName } from "./photo-names";
import { readTripFile, writeTripFile, type ReadResult, type TripFile } from "./trip-file";

/** The few file operations the store needs. Paths are relative, separated by "/". */
export interface Folder {
  /** Names directly inside `dir` ("" for the top); empty when it does not exist. */
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<Blob | undefined>;
  /** Creates missing folders on the way, and replaces the file whole or not at all. */
  write(path: string, data: Blob): Promise<void>;
}

export class TripStore {
  constructor(private readonly folder: Folder) {}

  async tripIds(): Promise<TripId[]> {
    return (await this.folder.list("")) as TripId[];
  }

  /** Undefined when there is no such trip; otherwise the checked file or why it was refused. */
  async load(id: TripId): Promise<ReadResult | undefined> {
    const blob = await this.folder.read(`${id}/trip.json`);
    if (!blob) return undefined;
    const result = readTripFile(await blob.text());
    // Saving would write to the folder the file names, leaving the photos here behind.
    if (result.ok && result.file.contents.trip.id !== id) {
      return { ok: false, reason: "invalid", detail: `trip.id: "${result.file.contents.trip.id}" does not match its folder "${id}"` };
    }
    return result;
  }

  /** Saves a new trip, empty (spec/features/trips.md). Refuses a folder already there, so no trip is overwritten. */
  async create(trip: Trip): Promise<void> {
    if ((await this.folder.list("")).includes(trip.id)) throw new Error(`a trip folder "${trip.id}" already exists`);
    await this.save({ contents: { trip, places: [], logs: [], photos: [] }, unknown: new Map() });
  }

  async save(file: TripFile): Promise<void> {
    const text = writeTripFile(file);
    await this.folder.write(`${file.contents.trip.id}/trip.json`, new Blob([text], { type: "application/json" }));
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
  };
}
