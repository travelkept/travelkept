import type { Folder } from "./folder";

/** `FileSystemFileHandle.move` is in all three engines for private storage but not in TypeScript's DOM lib. */
type MovableFileHandle = FileSystemFileHandle & { move(newName: string): Promise<void> };

/**
 * A folder in the browser's private file storage for the app. The platform hands over the top
 * directory; this only walks paths inside it.
 */
export function deviceFolder(top: FileSystemDirectoryHandle): Folder {
  async function dir(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | undefined> {
    let d = top;
    for (const name of parts) {
      try {
        d = await d.getDirectoryHandle(name, { create });
      } catch (e) {
        if (e instanceof DOMException && e.name === "NotFoundError") return undefined;
        throw e;
      }
    }
    return d;
  }
  const split = (path: string) => {
    const parts = path.split("/");
    return { parents: parts.slice(0, -1), name: parts.at(-1) ?? "" };
  };

  return {
    async list(path) {
      const d = await dir(path === "" ? [] : path.split("/"), false);
      if (!d) return [];
      const names: string[] = [];
      for await (const name of d.keys()) names.push(name);
      return names;
    },
    async read(path) {
      const { parents, name } = split(path);
      try {
        return await (await (await dir(parents, false))?.getFileHandle(name))?.getFile();
      } catch (e) {
        if (e instanceof DOMException && e.name === "NotFoundError") return undefined;
        throw e;
      }
    },
    async write(path, data) {
      const { parents, name } = split(path);
      const d = await dir(parents, true);
      if (!d) throw new Error(`could not create the folder for ${path}`);
      // A writable stream writes to a temporary file and swaps it in on close, so a write that
      // fails halfway leaves the old file whole.
      const stream = await (await d.getFileHandle(name, { create: true })).createWritable();
      await stream.write(data);
      await stream.close();
    },
    async rename(from, to) {
      const { parents, name } = split(from);
      try {
        const handle = await (await dir(parents, false))?.getFileHandle(name);
        // No copy fallback: renaming moves no data (spec/trip-format.md). A browser without `move`
        // throws, and the caller leaves the name stale, which the hash still finds.
        await (handle as MovableFileHandle | undefined)?.move(split(to).name);
      } catch (e) {
        if (e instanceof DOMException && e.name === "NotFoundError") return;
        throw e;
      }
    },
    async remove(path) {
      const { parents, name } = split(path);
      try {
        await (await dir(parents, false))?.removeEntry(name, { recursive: true });
      } catch (e) {
        if (e instanceof DOMException && e.name === "NotFoundError") return;
        throw e;
      }
    },
  };
}
