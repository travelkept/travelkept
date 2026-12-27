/**
 * `RemoteTrips` in the user's own Google Drive, in the app's hidden space (spec/features/sync.md,
 * "What is stored in Drive"; spec/drive-spike.md, "The app's space in Drive"), over Drive's v3 REST
 * API: `<trip id>/trip.json`, `deleted.json` and `photos/`, and `removed/<trip id>.json`.
 */
import type { TripId } from "../domain";
import { giveUpAfter } from "./give-up";
import { readRemoval, removalText, RemoteError, type RemoteErrorKind, type RemoteTrip, type RemoteTrips, type TripRemoval, type UnreadableRemoval } from "./remote-trips";

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
const ROOT = "appDataFolder";
const FIELDS = "id,name,mimeType,parents,md5Checksum,modifiedTime,createdTime";
/** Longer than a service's usual wait, since a photo can be a large upload on a slow line. */
const TIMEOUT_MS = 60_000;

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  md5Checksum?: string;
  modifiedTime: string;
  createdTime: string;
}

const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const oldestFirst = (a: DriveFile, b: DriveFile) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id);
const versionOf = (file: DriveFile) => `${file.id}:${file.modifiedTime}`;
const isTripName = (name: string) => /^[A-Za-z0-9_-]{1,100}$/.test(name) && name !== "removed";

async function kindOf(response: Response): Promise<{ kind: RemoteErrorKind; detail: string }> {
  const detail = await response.text().catch(() => "");
  let reason: string | undefined;
  try {
    reason = (JSON.parse(detail) as { error?: { errors?: { reason?: string }[] } }).error?.errors?.[0]?.reason;
  } catch {
    reason = undefined;
  }
  const kind = (): RemoteErrorKind => {
    if (response.status === 401) return "unauthorized";
    if (response.status === 429) return "rate";
    if (response.status !== 403) return "server";
    if (reason === "storageQuotaExceeded") return "quota";
    return reason === "userRateLimitExceeded" || reason === "rateLimitExceeded" ? "rate" : "forbidden";
  };
  return { kind: kind(), detail: `${String(response.status)} ${detail}` };
}

/**
 * The request never got an answer. Only a browser that says it has no connection is offline; with
 * one, the failure is told with its error and request, since that is all there is to go on.
 */
function unreached(e: unknown, method: string, url: URL): RemoteError {
  const what = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return new RemoteError((navigator as { onLine?: boolean }).onLine === false ? "offline" : "network", `${what} (${method} ${url.href})`);
}

export function googleDrive(getToken: () => string, deps: { fetch?: typeof fetch } = {}): RemoteTrips {
  const request = deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const never = new AbortController().signal;
  // The ids of folders by parent and name, so each photo does not look its trip's folder up again.
  // Emptied by each listing, since another device may have changed them.
  let folders = new Map<string, string>();
  // Lookups under way, so that calls made at once make one folder between them.
  const asking = new Map<string, Promise<string | undefined>>();
  // What each folder held at the last listing, and was given since, oldest first. Photos are looked
  // up here, their absence too, rather than with a query each. Everything another device may write
  // meanwhile and that must not be doubled or lost (a trip's folder, trip.json, deleted.json,
  // removal records) is still asked for afresh.
  let listed = new Map<string, DriveFile[]>();

  /** One request, its answer read before the time is up, failures as their kind. */
  const send = async <T>(url: URL, init: RequestInit, read: (response: Response) => Promise<T>): Promise<T> => {
    try {
      return await giveUpAfter("Google Drive", TIMEOUT_MS, never, async (signal) => {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${getToken()}`);
        let response: Response;
        try {
          response = await request(url.href, { ...init, headers, signal });
        } catch (e) {
          throw unreached(e, init.method ?? "GET", url);
        }
        if (!response.ok) {
          const { kind, detail } = await kindOf(response);
          throw new RemoteError(kind, detail);
        }
        try {
          return await read(response);
        } catch (e) {
          // A connection lost partway through the answer, as a fetch throws.
          if (e instanceof TypeError) throw unreached(e, init.method ?? "GET", url);
          throw e;
        }
      });
    } catch (e) {
      if (e instanceof RemoteError) throw e;
      throw new RemoteError("server", e instanceof Error ? e.message : String(e));
    }
  };

  const json = <T>(url: URL, init: RequestInit = {}) => send(url, init, async (r) => (await r.json()) as T);
  const urlOf = (base: string, params: Record<string, string>) => {
    const url = new URL(base);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url;
  };

  /** Every file a query matches in the app's space, over as many pages as Drive gives. */
  const query = async (q: string | undefined): Promise<DriveFile[]> => {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = { spaces: ROOT, pageSize: "1000", fields: `nextPageToken,files(${FIELDS})`, ...(q !== undefined && { q }), ...(pageToken !== undefined && { pageToken }) };
      const page = await json<{ files: DriveFile[]; nextPageToken?: string }>(urlOf(API, params));
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return files;
  };

  const childrenOf = (parent: string, name?: string) =>
    query(`${quoted(parent)} in parents and trashed = false${name === undefined ? "" : ` and name = ${quoted(name)}`}`).then((f) => f.sort(oldestFirst));

  /**
   * Does a write in `folder`, forgetting what is indexed of it if it fails: one that failed may yet
   * have reached Drive, so a next try has to look.
   */
  const writing = async <T>(folder: string | undefined, write: () => Promise<T>): Promise<T> => {
    try {
      return await write();
    } catch (e) {
      listed.delete(folder ?? "");
      throw e;
    }
  };

  const added = (parent: string, id: string, name: string, mimeType: string) => {
    listed.get(parent)?.push({ id, name, mimeType, parents: [parent], createdTime: "", modifiedTime: "" });
  };

  /**
   * The oldest folder `name` in `parent`, made when `create`. `indexed` takes the listing's word,
   * except for a trip's own folder: one another device made since would be made again.
   */
  const folderIn = async (parent: string, name: string, create: boolean, indexed: boolean): Promise<string | undefined> => {
    const key = `${parent}/${name}`;
    const known = folders.get(key);
    if (known !== undefined) return known;
    const waiting = asking.get(key);
    if (waiting) {
      const found = await waiting;
      return found !== undefined || !create ? found : folderIn(parent, name, create, indexed);
    }
    const look = async () => {
      const held = (indexed && parent !== ROOT ? listed.get(parent) : undefined) ?? (await childrenOf(parent, name));
      let id = held.find((f) => f.name === name && f.mimeType === FOLDER)?.id;
      if (id === undefined) {
        if (!create) return undefined;
        id = (await writing(parent, () => json<DriveFile>(urlOf(API, { fields: "id" }), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }),
        }))).id;
        added(parent, id, name, FOLDER);
        listed.set(id, []);
      }
      folders.set(key, id);
      return id;
    };
    const asked = look().finally(() => asking.delete(key));
    asking.set(key, asked);
    return asked;
  };

  /** The oldest folder at `path` (names from the app's space down), made on the way when `create`. */
  const folderAt = async (path: string[], create: boolean, indexed: boolean, from: string = ROOT): Promise<string | undefined> => {
    let parent: string | undefined = from;
    for (const name of path) {
      parent = await folderIn(parent, name, create, indexed);
      if (parent === undefined) return undefined;
    }
    return parent;
  };

  const isPhoto = (path: string[]) => path.length === 3 && path[1] === "photos";

  /** The file `name` in a folder, by the listing's word for a photo. */
  const fileIn = async (folder: string, name: string, indexed: boolean): Promise<DriveFile | undefined> => {
    const held = (indexed ? listed.get(folder) : undefined) ?? (await childrenOf(folder, name));
    return held.find((f) => f.name === name && f.mimeType !== FOLDER);
  };

  /** The file at `path` in the trip's copy, or in its oldest one. */
  const find = async (path: string[], copy?: string): Promise<DriveFile | undefined> => {
    const parents = copy === undefined ? path.slice(0, -1) : path.slice(1, -1);
    const parent = await folderAt(parents, false, isPhoto(path), copy ?? ROOT);
    return parent === undefined ? undefined : fileIn(parent, path.at(-1) ?? "", isPhoto(path));
  };

  const download = async (path: string[], copy?: string): Promise<Blob | undefined> => {
    const file = await find(path, copy);
    return file && send(urlOf(`${API}/${file.id}`, { alt: "media" }), {}, (r) => r.blob());
  };

  /**
   * Writes a file over the one there, or makes it, with the folders on its path. `looked` is what
   * the caller just found there, so it is not asked for twice.
   */
  const upload = async (path: string[], data: Blob, type: string, looked?: { file: DriveFile | undefined }): Promise<void> => {
    const overwrite = async ({ id, parents }: DriveFile) => {
      await writing(parents?.[0], () => send(urlOf(`${UPLOAD}/${id}`, { uploadType: "media" }), { method: "PATCH", headers: { "Content-Type": type }, body: data }, () => Promise.resolve()));
    };
    if (looked?.file) return overwrite(looked.file);
    const name = path.at(-1) ?? "";
    // The folders first, so that a trip with none yet is asked for once, not again to make it.
    const parent = await folderAt(path.slice(0, -1), true, isPhoto(path));
    if (parent === undefined) throw new Error(`no folder was made for ${path.join("/")}`);
    const held = looked ? undefined : await fileIn(parent, name, isPhoto(path));
    if (held) return overwrite(held);
    const boundary = `travelkept-${crypto.randomUUID()}`;
    const metadata = JSON.stringify({ name, parents: [parent] });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
      data,
      `\r\n--${boundary}--`,
    ]);
    const made = await writing(parent, () => json<{ id: string }>(urlOf(UPLOAD, { uploadType: "multipart", fields: "id" }), { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body }));
    added(parent, made.id, name, type);
  };

  const remove = async (id: string) => {
    await send(urlOf(`${API}/${id}`, {}), { method: "DELETE" }, () => Promise.resolve());
    for (const [folder, files] of listed) listed.set(folder, files.filter((f) => f.id !== id));
    listed.delete(id);
  };

  /** Removes what the app keeps of a trip in one folder, and the folder when nothing else is left, as originals would be. */
  const strip = async (folder: string) => {
    const children = await childrenOf(folder);
    const ours = children.filter((f) => f.name === "trip.json" || f.name === "deleted.json" || f.name === "photos");
    for (const child of ours) await remove(child.id);
    if (ours.length === children.length) await remove(folder);
  };

  return {
    async list() {
      const files = await query("trashed = false");
      const ids = new Set(files.map((f) => f.id));
      const children = new Map<string, DriveFile[]>();
      // The app's space is listed under an id of its own, so a parent not listed is the space.
      const roots: DriveFile[] = [];
      for (const file of files.sort(oldestFirst)) {
        const parent = file.parents?.[0];
        if (parent === undefined || !ids.has(parent)) roots.push(file);
        else children.set(parent, [...(children.get(parent) ?? []), file]);
      }
      folders = new Map();
      listed = new Map([[ROOT, roots]]);
      for (const file of files) if (file.mimeType === FOLDER) listed.set(file.id, [...(children.get(file.id) ?? [])]);
      const trips: RemoteTrip[] = [];
      for (const folder of roots) {
        if (folder.mimeType !== FOLDER || !isTripName(folder.name)) continue;
        const inside = children.get(folder.id) ?? [];
        const about = (name: string) => {
          const file = inside.find((f) => f.name === name && f.mimeType !== FOLDER);
          return file && { checksum: file.md5Checksum ?? versionOf(file), version: versionOf(file) };
        };
        const record = about("trip.json");
        const deleted = about("deleted.json");
        const photos = inside.filter((f) => f.name === "photos" && f.mimeType === FOLDER).flatMap((f) => children.get(f.id) ?? []).map((f) => f.name);
        trips.push({ id: folder.name as TripId, copy: folder.id, photos, ...(record && { record }), ...(deleted && { deleted }) });
      }
      return trips;
    },

    readRecord: (id, copy) => download([id, "trip.json"], copy),
    // NOTE: Drive has no write on condition, so another device can still write between the look and
    // the upload, and its write is replaced. It holds its own copy, so its next run merges it back;
    // the cost is that until then the other devices do not see it, and it is lost if that device
    // never runs again.
    async writeRecord(id, data, expected) {
      const held = await find([id, "trip.json"]);
      if ((held && versionOf(held)) !== expected) return "changed";
      await upload([id, "trip.json"], data, "application/json", { file: held });
      return "written";
    },
    readDeleted: (id, copy) => download([id, "deleted.json"], copy),
    writeDeleted: (id, data) => upload([id, "deleted.json"], data, "application/json"),
    readPhoto: (id, name, copy) => download([id, "photos", name], copy),
    writePhoto: (id, name, data) => upload([id, "photos", name], data, "image/jpeg"),
    async renamePhoto(id, from, to) {
      const file = await find([id, "photos", from]);
      if (!file) return;
      await writing(file.parents?.[0], () => send(urlOf(`${API}/${file.id}`, {}), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: to }) }, () => Promise.resolve()));
      file.name = to;
    },
    async removePhotos(id, names) {
      for (const name of names) {
        const file = await find([id, "photos", name]);
        if (file) await writing(file.parents?.[0], () => remove(file.id));
      }
    },
    async removeTrip(id) {
      for (const folder of await childrenOf(ROOT, id)) if (folder.mimeType === FOLDER) await strip(folder.id);
      folders = new Map();
    },
    async removeCopy(_id, copy) {
      await strip(copy);
      folders = new Map();
    },
    async listRemovals() {
      const dir = await folderAt(["removed"], false, false);
      if (dir === undefined) return [];
      const removals: (TripRemoval | UnreadableRemoval)[] = [];
      for (const file of await childrenOf(dir)) {
        if (!file.name.endsWith(".json")) continue;
        const text = await send(urlOf(`${API}/${file.id}`, { alt: "media" }), {}, (r) => r.text());
        removals.push(readRemoval(file.name.slice(0, -".json".length) as TripId, text));
      }
      return removals;
    },
    writeRemoval: (removal) => upload(["removed", `${removal.id}.json`], new Blob([removalText(removal)]), "application/json"),
  };
}
