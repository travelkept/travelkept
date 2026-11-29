/**
 * What every `Folder` must do, as checks that run anywhere: in Vitest against the in-memory
 * folder, and in a real browser against the device folder (tests/e2e). One list, so the fake
 * cannot drift from the real one (spec/implementation-guidelines.md, "Fakes are first-class").
 */
import type { Folder } from "./trip-store";

const text = (data: string) => new Blob([data]);

function same(actual: unknown, expected: unknown, what: string): void {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}

export const folderContract: { name: string; check: (folder: Folder) => Promise<void> }[] = [
  {
    name: "reads back what it wrote",
    async check(f) {
      await f.write("a.txt", text("hello"));
      same(await (await f.read("a.txt"))?.text(), "hello", "a.txt");
    },
  },
  {
    name: "creates the folders on a path as it writes",
    async check(f) {
      await f.write("trip/photos/p.jpg", text("jpeg"));
      same(await f.list(""), ["trip"], "top");
      same(await f.list("trip"), ["photos"], "trip");
      same(await f.list("trip/photos"), ["p.jpg"], "trip/photos");
      same(await (await f.read("trip/photos/p.jpg"))?.text(), "jpeg", "p.jpg");
    },
  },
  {
    name: "replaces a file whole, leaving nothing of a longer old one",
    async check(f) {
      await f.write("trip.json", text("a much longer first version"));
      await f.write("trip.json", text("short"));
      same(await (await f.read("trip.json"))?.text(), "short", "trip.json");
    },
  },
  {
    name: "lists files and folders side by side",
    async check(f) {
      await f.write("trip/trip.json", text("{}"));
      await f.write("trip/photos/p.jpg", text("jpeg"));
      same((await f.list("trip")).sort(), ["photos", "trip.json"], "trip");
    },
  },
  {
    name: "gives nothing for what does not exist",
    async check(f) {
      same(await f.read("missing.txt"), undefined, "missing file");
      same(await f.read("missing/inside.txt"), undefined, "file in a missing folder");
      same(await f.list("missing"), [], "missing folder");
      same(await f.list(""), [], "empty top");
    },
  },
];
