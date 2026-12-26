// A stand-in for Google Drive's v3 REST API, as `fetch` sees it, for the tests of `googleDrive` in
// src/providers (spec/drive-spike.md, "The app's space in Drive"; spec/implementation-guidelines.md,
// "Fakes are first-class": the contract tests run against the fake and against the real code, which
// here talks to this). It holds files in memory and answers the requests Drive answers, as Drive
// does, including what trips code up against the real service:
//
// - only `spaces=appDataFolder` lists anything, and a file is created there only with
//   `parents: ["appDataFolder"]` or a folder inside it;
// - a listing returns only the fields asked for in `fields` (`files(id,name,...)`,
//   `nextPageToken`), at most `pageSize` files a page and often fewer, in no particular order
//   unless `orderBy` names `createdTime`;
// - `q` understands `'<id>' in parents`, `name = '<x>'`, `mimeType = '<x>'`, `mimeType != '<x>'` and
//   `trashed = false`, joined by ` and `; anything else is a 400, as an expression Drive cannot
//   parse is;
// - uploads are `POST /upload/drive/v3/files?uploadType=multipart` (a `multipart/related` body:
//   the metadata as JSON, then the bytes) and `PATCH /upload/drive/v3/files/<id>?uploadType=media`
//   or `multipart`; metadata alone is `POST`/`PATCH /drive/v3/files[/<id>]` with a JSON body;
//   bytes are `GET /drive/v3/files/<id>?alt=media`; `DELETE /drive/v3/files/<id>` removes a file,
//   or a folder with everything in it;
// - every request needs `Authorization: Bearer <the current token>`, otherwise a 401;
// - errors are Drive's JSON bodies: `{ error: { code, message, errors: [{ domain, reason, message }] } }`.

import { createHash } from "node:crypto";

export const FOLDER = "application/vnd.google-apps.folder";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";

export interface MockFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  data: Uint8Array;
  createdTime: string;
  modifiedTime: string;
}

export interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  /** The body as text, for JSON and multipart bodies; bytes are not kept. */
  body: string;
}

/** What the next matching requests are answered with instead. */
export type Failure =
  | { status: number; reason: string; message?: string }
  /** The connection fails: fetch rejects, as it does offline. */
  | { network: true }
  /** The request is carried out, and its answer lost on the way back: fetch rejects all the same. */
  | { lost: true };

export interface DriveMock {
  fetch: typeof fetch;
  /** Every request so far, oldest first. */
  requests: Recorded[];
  /** The token Drive accepts; a request with another is refused with a 401. */
  token: string;
  /** Fails the next `times` requests (all from now on when left out) that `match` accepts. */
  fail(failure: Failure, options?: { times?: number; match?: (method: string, url: URL) => boolean }): void;
  heal(): void;
  /** Makes a folder as another device or an earlier run would, giving its id. */
  addFolder(name: string, parent?: string): string;
  addFile(name: string, parent: string, data: string | Uint8Array, mimeType?: string): string;
  /** Every file under the app's space by path ("<trip>/photos/<name>"); a folder by its path and "/". */
  paths(): string[];
  /** A file's text, by path; undefined when there is none. */
  text(path: string): string | undefined;
  /** The ids of the folders with this name directly in the app's space. */
  foldersNamed(name: string): string[];
  /** The id of the (first) folder at a path in the app's space, made with any folders on the way when missing. */
  folderAt(path: string): string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function errorBody(code: number, reason: string, message: string) {
  const domain = code === 403 && /rate|quota/i.test(reason) ? "usageLimits" : "global";
  return JSON.stringify({ error: { code, message, errors: [{ domain, reason, message }] } });
}

function respond(status: number, body: string | Uint8Array | undefined, type = "application/json"): Response {
  if (status === 204 || body === undefined) return new Response(null, { status: status === 200 ? 204 : status });
  return new Response(typeof body === "string" ? body : new Blob([body as BlobPart]), { status, headers: { "Content-Type": type } });
}

/** The fields a `fields` parameter asks of each file, and whether it asks for the next page's token. */
function wanted(fields: string | null): { files: string[]; next: boolean } {
  if (fields === null) return { files: ["kind", "id", "name", "mimeType"], next: true };
  const inside = /files\(([^)]*)\)/.exec(fields);
  const files = inside?.[1] ? inside[1].split(",").map((f) => f.trim()) : [];
  return { files, next: /(^|,)\s*nextPageToken\s*(,|$)/.test(fields) };
}

function shown(file: MockFile, fields: string[]): Record<string, unknown> {
  const all: Record<string, unknown> = {
    kind: "drive#file",
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    parents: file.parents,
    createdTime: file.createdTime,
    modifiedTime: file.modifiedTime,
    size: file.mimeType === FOLDER ? undefined : String(file.data.length),
    md5Checksum: file.mimeType === FOLDER ? undefined : createHash("md5").update(file.data).digest("hex"),
  };
  const out: Record<string, unknown> = {};
  for (const f of fields.includes("*") ? Object.keys(all) : fields) if (all[f] !== undefined) out[f] = all[f];
  return out;
}

/** The clauses of a `q` Drive understands, or undefined for one it does not. */
function parseQuery(q: string | null): ((f: MockFile) => boolean) | undefined {
  if (q === null || q.trim() === "") return () => true;
  const tests: ((f: MockFile) => boolean)[] = [];
  for (const raw of q.split(/\s+and\s+/i)) {
    const clause = raw.trim().replace(/^\((.*)\)$/, "$1");
    let m: RegExpExecArray | null;
    if ((m = /^'([^']+)'\s+in\s+parents$/.exec(clause))) {
      const parent = m[1] ?? "";
      tests.push((f) => f.parents.includes(parent));
    } else if ((m = /^name\s*=\s*'((?:[^'\\]|\\.)*)'$/.exec(clause))) {
      const name = (m[1] ?? "").replace(/\\(.)/g, "$1");
      tests.push((f) => f.name === name);
    } else if ((m = /^mimeType\s*(!?=)\s*'([^']+)'$/.exec(clause))) {
      const [, op, type] = m;
      tests.push((f) => (op === "=" ? f.mimeType === type : f.mimeType !== type));
    } else if (/^trashed\s*=\s*false$/.test(clause)) {
      tests.push(() => true);
    } else return undefined;
  }
  return (f) => tests.every((t) => t(f));
}

/** The metadata and bytes of a `multipart/related` upload body. */
function parseMultipart(contentType: string, body: Uint8Array): { metadata: Record<string, unknown>; data: Uint8Array } | undefined {
  const boundary = /boundary="?([^";]+)"?/.exec(contentType)?.[1];
  if (boundary === undefined) return undefined;
  // Bytes are kept as latin1 so a binary part comes back exactly.
  const text = Buffer.from(body).toString("latin1");
  const parts = text.split(`--${boundary}`).slice(1, -1);
  if (parts.length !== 2) return undefined;
  const split = (part: string) => {
    const at = part.indexOf("\r\n\r\n");
    return at < 0 ? undefined : { head: part.slice(0, at), body: part.slice(at + 4).replace(/\r\n$/, "") };
  };
  const meta = split(parts[0] ?? "");
  const media = split(parts[1] ?? "");
  if (!meta || !media || !/application\/json/i.test(meta.head)) return undefined;
  return { metadata: JSON.parse(Buffer.from(meta.body, "latin1").toString("utf8")) as Record<string, unknown>, data: new Uint8Array(Buffer.from(media.body, "latin1")) };
}

async function bodyBytes(init: RequestInit | undefined): Promise<Uint8Array> {
  const body = init?.body;
  if (body === undefined || body === null) return new Uint8Array();
  if (typeof body === "string") return encoder.encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  return new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
}

export function driveMock({ pageSize = 3 }: { pageSize?: number } = {}): DriveMock {
  const files = new Map<string, MockFile>();
  const requests: Recorded[] = [];
  let failures: { failure: Failure; left: number; match: (method: string, url: URL) => boolean }[] = [];
  let next = 0;
  let clock = Date.UTC(2026, 11, 1);
  const stamp = () => new Date((clock += 1000)).toISOString();
  const newId = () => `id${String((next += 1)).padStart(4, "0")}`;

  const inSpace = (parent: string): boolean => parent === "appDataFolder" || (files.get(parent)?.mimeType === FOLDER && files.get(parent)?.parents.every(inSpace) === true);

  const make = (name: string, parents: string[], data: Uint8Array, mimeType: string) => {
    const at = stamp();
    const file: MockFile = { id: newId(), name, mimeType, parents, data, createdTime: at, modifiedTime: at };
    files.set(file.id, file);
    return file;
  };

  const remove = (id: string) => {
    for (const f of [...files.values()]) if (f.parents.includes(id)) remove(f.id);
    files.delete(id);
  };

  const pathOf = (file: MockFile): string => {
    const parent = file.parents[0];
    const above = parent === undefined || parent === "appDataFolder" ? undefined : files.get(parent);
    return above ? `${pathOf(above)}/${file.name}` : file.name;
  };

  const handle = async (method: string, url: URL, init: RequestInit | undefined): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const bytes = await bodyBytes(init);
    requests.push({ method, url, headers, body: decoder.decode(bytes) });

    const failing = failures.find((f) => f.left > 0 && f.match(method, url));
    if (failing) {
      failing.left -= 1;
      if ("lost" in failing.failure) {
        answer(method, url, headers, bytes);
        throw new TypeError("Failed to fetch (test, answer lost)");
      }
      if ("network" in failing.failure) throw new TypeError("Failed to fetch (test)");
      const { status, reason, message } = failing.failure;
      return respond(status, errorBody(status, reason, message ?? `${reason} (test)`));
    }
    return answer(method, url, headers, bytes);
  };

  const answer = (method: string, url: URL, headers: Headers, bytes: Uint8Array): Response => {
    if (headers.get("Authorization") !== `Bearer ${mock.token}`) return respond(401, errorBody(401, "authError", "Invalid Credentials"));

    const upload = url.href.startsWith(UPLOAD);
    const base = upload ? UPLOAD : API;
    if (!url.href.startsWith(base)) return respond(404, errorBody(404, "notFound", `No such endpoint: ${url.href}`));
    const rest = url.pathname.replace(/^\/(upload\/)?drive\/v3\/files\/?/, "");
    const id = rest === "" ? undefined : decodeURIComponent(rest);
    const p = url.searchParams;

    if (method === "GET" && id === undefined) {
      if (p.get("spaces") !== "appDataFolder") return respond(200, JSON.stringify({ files: [] }));
      const test = parseQuery(p.get("q"));
      if (!test) return respond(400, errorBody(400, "invalid", `Invalid Value: q=${p.get("q") ?? ""}`));
      const asked = Math.min(Number(p.get("pageSize") ?? "100") || 100, 1000);
      const size = Math.min(asked, pageSize);
      let all = [...files.values()].filter((f) => f.parents.every(inSpace)).filter(test);
      all = /createdTime/.test(p.get("orderBy") ?? "") ? all.sort((a, b) => a.createdTime.localeCompare(b.createdTime)) : all.reverse();
      const start = Number(p.get("pageToken") ?? "0");
      const page = all.slice(start, start + size);
      const { files: fields, next: wantsNext } = wanted(p.get("fields"));
      const more = start + size < all.length;
      return respond(200, JSON.stringify({ files: page.map((f) => shown(f, fields)), ...(more && wantsNext ? { nextPageToken: String(start + size) } : {}) }));
    }

    const file = id === undefined ? undefined : files.get(id);
    if (id !== undefined && !file) return respond(404, errorBody(404, "notFound", `File not found: ${id}`));

    if (method === "GET" && file) {
      if (p.get("alt") === "media") return respond(200, file.data, "application/octet-stream");
      return respond(200, JSON.stringify(shown(file, wanted(p.get("fields") === null ? null : `files(${p.get("fields") ?? ""})`).files)));
    }

    if (method === "DELETE" && file) {
      remove(file.id);
      return respond(204, undefined);
    }

    if (method === "POST" && id === undefined) {
      let metadata: Record<string, unknown>;
      let data: Uint8Array = new Uint8Array();
      if (upload) {
        if (p.get("uploadType") !== "multipart") return respond(400, errorBody(400, "invalid", "Only multipart uploads create files here"));
        const parsed = parseMultipart(headers.get("Content-Type") ?? "", bytes);
        if (!parsed) return respond(400, errorBody(400, "badContent", "Malformed multipart body"));
        ({ metadata, data } = parsed);
      } else metadata = JSON.parse(decoder.decode(bytes) || "{}") as Record<string, unknown>;
      const parents = (metadata.parents as string[] | undefined) ?? [];
      if (parents.length !== 1 || !inSpace(parents[0] ?? "")) return respond(403, errorBody(403, "insufficientPermissions", "The file must be created in the app's space (parents: appDataFolder)"));
      const made = make(typeof metadata.name === "string" ? metadata.name : "Untitled", parents, data, typeof metadata.mimeType === "string" ? metadata.mimeType : "application/octet-stream");
      return respond(200, JSON.stringify(shown(made, wanted(p.get("fields") === null ? null : `files(${p.get("fields") ?? ""})`).files)));
    }

    if (method === "PATCH" && file) {
      if (upload) {
        const type = p.get("uploadType");
        if (type === "media") file.data = bytes;
        else if (type === "multipart") {
          const parsed = parseMultipart(headers.get("Content-Type") ?? "", bytes);
          if (!parsed) return respond(400, errorBody(400, "badContent", "Malformed multipart body"));
          file.data = parsed.data;
          if (typeof parsed.metadata.name === "string") file.name = parsed.metadata.name;
        } else return respond(400, errorBody(400, "invalid", "uploadType must be media or multipart"));
      } else {
        const metadata = JSON.parse(decoder.decode(bytes) || "{}") as Record<string, unknown>;
        if (typeof metadata.name === "string") file.name = metadata.name;
      }
      file.modifiedTime = stamp();
      return respond(200, JSON.stringify(shown(file, wanted(p.get("fields") === null ? null : `files(${p.get("fields") ?? ""})`).files)));
    }

    return respond(400, errorBody(400, "invalid", `Unsupported: ${method} ${url.href}`));
  };

  const mock: DriveMock = {
    token: "ya29.test-token",
    requests,
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      return handle(method, url, init);
    },
    fail(failure, { times = Infinity, match = () => true } = {}) {
      failures.push({ failure, left: times, match });
    },
    heal() {
      failures = [];
    },
    addFolder(name, parent = "appDataFolder") {
      return make(name, [parent], new Uint8Array(), FOLDER).id;
    },
    addFile(name, parent, data, mimeType = "application/octet-stream") {
      return make(name, [parent], typeof data === "string" ? encoder.encode(data) : data, mimeType).id;
    },
    paths() {
      return [...files.values()].map((f) => (f.mimeType === FOLDER ? `${pathOf(f)}/` : pathOf(f))).sort();
    },
    text(path) {
      const file = [...files.values()].find((f) => f.mimeType !== FOLDER && pathOf(f) === path);
      return file && decoder.decode(file.data);
    },
    folderAt(path) {
      let at = "appDataFolder";
      for (const dir of path.split("/").filter(Boolean)) {
        const found = [...files.values()].filter((f) => f.mimeType === FOLDER && f.name === dir && f.parents[0] === at).sort((a, b) => a.createdTime.localeCompare(b.createdTime))[0];
        at = found ? found.id : make(dir, [at], new Uint8Array(), FOLDER).id;
      }
      return at;
    },
    foldersNamed(name) {
      return [...files.values()].filter((f) => f.mimeType === FOLDER && f.name === name && f.parents[0] === "appDataFolder").map((f) => f.id);
    },
  };
  return mock;
}
