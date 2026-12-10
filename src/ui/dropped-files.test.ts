import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { filesFromDrop } from "./dropped-files";

// spec/features/photo-import.md, "Choosing photos": "Photos and folders can be dragged onto the trip
// screen ... and together. ... A folder brings its photos and those of every folder inside it,
// however deep. ... A folder that cannot be read shows its error, and what was read from the rest
// still imports." A page cannot build folder entries for a drop, so the end-to-end tests drop plain
// files (tests/e2e/both-drop-photos.spec.ts) and the walk through folders is checked here, through
// the module's export, on stand-ins shaped as the browser's own:
//
//   filesFromDrop(items): Promise<{ files: File[]; errors: unknown[] }>
//
// where `items` is the drop's DataTransferItemList, or anything shaped as one: `length` and
// indexed items, each with `kind`, `webkitGetAsEntry()` (null when the browser gives no entry) and
// `getAsFile()`. A file entry has `isFile`, `isDirectory`, `name` and `file(success, failure)`; a
// folder entry has `createReader()`, whose `readEntries(success, failure)` gives the next batch of
// what the folder holds and an empty batch once it has given everything. The browser invalidates
// the list once the drop event has been handled, so every item is taken before the first wait.
// Which files are photos is decided later, by the photo reader; this only gathers files.

type Fail = (error: unknown) => void;

interface FileEntry {
  isFile: true;
  isDirectory: false;
  name: string;
  fullPath: string;
  file(success: (file: File) => void, failure?: Fail): void;
}

interface DirEntry {
  isFile: false;
  isDirectory: true;
  name: string;
  fullPath: string;
  createReader(): { readEntries(success: (entries: Entry[]) => void, failure?: Fail): void };
}

type Entry = FileEntry | DirEntry;

interface Item {
  kind: string;
  type: string;
  webkitGetAsEntry(): Entry | null;
  getAsFile(): File | null;
}

/** The browser calls back later, never inside the call. */
const later = (f: () => void) => {
  setTimeout(f, 0);
};

function fileEntry(file: File, path = `/${file.name}`, error?: unknown): FileEntry {
  return {
    isFile: true,
    isDirectory: false,
    name: file.name,
    fullPath: path,
    file(success, failure) {
      later(() => {
        if (error === undefined) success(file);
        else failure?.(error);
      });
    },
  };
}

/**
 * A folder entry giving `children` `batch` at a time, as Chromium gives at most 100 per call, then
 * an empty batch. With `error`, the read fails after `failAfter` batches.
 */
function dirEntry(name: string, children: Entry[], { batch = 100, error, failAfter = 0 }: { batch?: number; error?: unknown; failAfter?: number } = {}): DirEntry {
  return {
    isFile: false,
    isDirectory: true,
    name,
    fullPath: `/${name}`,
    createReader() {
      let at = 0;
      let calls = 0;
      return {
        readEntries(success, failure) {
          later(() => {
            if (error !== undefined && calls >= failAfter) {
              failure?.(error);
              return;
            }
            calls += 1;
            const next = children.slice(at, at + batch);
            at += next.length;
            success(next);
          });
        },
      };
    },
  };
}

const itemFor = (entry: Entry | null, file: File | null = null): Item => ({ kind: "file", type: file?.type ?? "", webkitGetAsEntry: () => entry, getAsFile: () => file });
const stringItem: Item = { kind: "string", type: "text/plain", webkitGetAsEntry: () => null, getAsFile: () => null };

/**
 * The items as the browser hands them to a drop handler: once the handler's synchronous part has
 * run, the list is empty and its items give nothing, as Chromium's protected list does.
 */
function dropList(items: Item[]): ArrayLike<Item> {
  let alive = true;
  queueMicrotask(() => {
    alive = false;
  });
  const list: Record<number, Item> & { readonly length: number } = {
    get length() {
      return alive ? items.length : 0;
    },
  };
  items.forEach((item, i) => {
    Object.defineProperty(list, i, {
      get: () =>
        alive
          ? item
          : { kind: "", type: "", webkitGetAsEntry: () => null, getAsFile: () => null },
    });
  });
  return list;
}

const photo = (name: string) => new File([name], name, { type: "image/jpeg" });
const names = (files: File[]) => files.map((f) => f.name).sort();

describe("filesFromDrop", () => {
  it("takes plain files the browser gives without an entry", async () => {
    const [a, b] = [photo("a.jpg"), photo("b.jpg")];

    const { files, errors } = await filesFromDrop(dropList([itemFor(null, a), itemFor(null, b)]));

    expect(names(files)).toEqual(["a.jpg", "b.jpg"]);
    expect(files).toContain(a);
    expect(errors).toEqual([]);
  });

  it("reads a file entry's file", async () => {
    const a = photo("a.jpg");

    const { files, errors } = await filesFromDrop(dropList([itemFor(fileEntry(a), a)]));

    expect(files).toEqual([a]);
    expect(errors).toEqual([]);
  });

  it("brings the files of a folder and of every folder inside it, however deep", async () => {
    const deepest = photo("deepest.jpg");
    const tree = dirEntry("trip", [
      fileEntry(photo("top.jpg")),
      dirEntry("day 1", [fileEntry(photo("one.jpg")), dirEntry("phone", [fileEntry(photo("two.jpg")), dirEntry("burst", [dirEntry("more", [fileEntry(deepest)])])])]),
      dirEntry("empty", []),
    ]);

    const { files, errors } = await filesFromDrop(dropList([itemFor(tree)]));

    expect(names(files)).toEqual(["deepest.jpg", "one.jpg", "top.jpg", "two.jpg"]);
    expect(files).toContain(deepest);
    expect(errors).toEqual([]);
  });

  it("keeps reading a folder until it gives an empty batch", async () => {
    const many = Array.from({ length: 250 }, (_, i) => fileEntry(photo(`p${String(i)}.jpg`)));

    const { files } = await filesFromDrop(dropList([itemFor(dirEntry("big", many, { batch: 100 }))]));

    expect(files).toHaveLength(250);
    expect(new Set(files.map((f: File) => f.name)).size).toBe(250);
  });

  it("takes files and folders dropped together, every item of the drop", async () => {
    const loose = photo("loose.jpg");
    const items = [
      itemFor(fileEntry(loose), loose),
      itemFor(dirEntry("a", [fileEntry(photo("a1.jpg")), fileEntry(photo("a2.jpg"))])),
      itemFor(dirEntry("b", [fileEntry(photo("b1.jpg"))])),
      itemFor(null, photo("plain.jpg")),
    ];

    const { files, errors } = await filesFromDrop(dropList(items));

    expect(names(files)).toEqual(["a1.jpg", "a2.jpg", "b1.jpg", "loose.jpg", "plain.jpg"]);
    expect(errors).toEqual([]);
  });

  it("passes over dragged text, which is not a file", async () => {
    const a = photo("a.jpg");

    const { files, errors } = await filesFromDrop(dropList([stringItem, itemFor(fileEntry(a), a)]));

    expect(files).toEqual([a]);
    expect(errors).toEqual([]);
  });

  it("keeps a file whatever it is: telling photos from other files is the reader's job", async () => {
    const notes = new File(["Day 1"], "notes.txt", { type: "text/plain" });
    const clip = new File(["...."], "clip.mp4", { type: "video/mp4" });

    const { files } = await filesFromDrop(dropList([itemFor(dirEntry("trip", [fileEntry(notes), fileEntry(clip)]))]));

    expect(names(files)).toEqual(["clip.mp4", "notes.txt"]);
  });

  it("reports a folder that cannot be read and keeps everything else", async () => {
    const denied = new DOMException("The folder could not be read (test)", "NotReadableError");
    const items = [itemFor(dirEntry("locked", [fileEntry(photo("hidden.jpg"))], { error: denied })), itemFor(dirEntry("open", [fileEntry(photo("ok.jpg"))]))];

    const { files, errors } = await filesFromDrop(dropList(items));

    expect(names(files)).toEqual(["ok.jpg"]);
    expect(errors).toEqual([denied]);
  });

  it("reports a folder that fails partway and keeps what it gave before", async () => {
    const denied = new DOMException("Lost the folder (test)", "NotFoundError");
    const children = Array.from({ length: 5 }, (_, i) => fileEntry(photo(`p${String(i)}.jpg`)));
    const items = [itemFor(dirEntry("flaky", children, { batch: 2, error: denied, failAfter: 1 })), itemFor(null, photo("other.jpg"))];

    const { files, errors } = await filesFromDrop(dropList(items));

    expect(names(files)).toEqual(["other.jpg", "p0.jpg", "p1.jpg"]);
    expect(errors).toEqual([denied]);
  });

  it("reports a file that cannot be read and keeps the others", async () => {
    const gone = new DOMException("The file was moved (test)", "NotFoundError");
    const tree = dirEntry("trip", [fileEntry(photo("gone.jpg"), "/trip/gone.jpg", gone), fileEntry(photo("ok.jpg"))]);

    const { files, errors } = await filesFromDrop(dropList([itemFor(tree)]));

    expect(names(files)).toEqual(["ok.jpg"]);
    expect(errors).toEqual([gone]);
  });

  it("gives nothing, and no error, for an empty folder", async () => {
    const { files, errors } = await filesFromDrop(dropList([itemFor(dirEntry("empty", []))]));

    expect(files).toEqual([]);
    expect(errors).toEqual([]);
  });

  // "A folder brings its photos and those of every folder inside it, however deep", whatever the
  // shape of the folders and however the browser batches what they hold.
  it("brings every file of any tree of folders exactly once, however the folders are read in batches", async () => {
    interface Tree {
      files: number;
      folders: Tree[];
    }
    const { tree } = fc.letrec<{ tree: Tree }>((t) => ({
      tree: fc.record({
        files: fc.nat({ max: 4 }),
        folders: fc.oneof({ maxDepth: 4, depthIdentifier: "tree" }, fc.constant<Tree[]>([]), fc.array(t("tree"), { maxLength: 3, depthIdentifier: "tree" })),
      }),
    }));
    await fc.assert(
      fc.asyncProperty(fc.array(tree, { minLength: 1, maxLength: 3 }), fc.integer({ min: 1, max: 5 }), fc.nat({ max: 3 }), async (roots, batch, looseCount) => {
        let n = 0;
        const all: File[] = [];
        const build = (t: Tree, name: string): DirEntry => {
          const files = Array.from({ length: t.files }, () => {
            const f = photo(`f${String(n++)}.jpg`);
            all.push(f);
            return fileEntry(f);
          });
          return dirEntry(name, [...files, ...t.folders.map((sub, i) => build(sub, `${name}-${String(i)}`))], { batch });
        };
        const items = roots.map((r, i) => itemFor(build(r, `root${String(i)}`)));
        for (let i = 0; i < looseCount; i++) {
          const f = photo(`loose${String(i)}.jpg`);
          all.push(f);
          items.push(itemFor(null, f));
        }

        const { files, errors } = await filesFromDrop(dropList(items));

        expect(errors).toEqual([]);
        expect(files).toHaveLength(all.length);
        expect(new Set(files)).toEqual(new Set(all));
      }),
      { numRuns: 60 },
    );
  });
});
