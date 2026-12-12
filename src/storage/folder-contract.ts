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
  {
    name: "removes a file, leaving the rest of its folder",
    async check(f) {
      await f.write("trip/trip.json", text("{}"));
      await f.write("trip/photos/p.jpg", text("jpeg"));
      await f.remove("trip/trip.json");
      same(await f.read("trip/trip.json"), undefined, "trip.json");
      same(await f.list("trip"), ["photos"], "trip");
      same(await (await f.read("trip/photos/p.jpg"))?.text(), "jpeg", "p.jpg");
    },
  },
  {
    name: "removes a folder with everything in it, leaving the folders beside it",
    async check(f) {
      await f.write("trip/trip.json", text("{}"));
      await f.write("trip/photos/p.jpg", text("jpeg"));
      await f.write("other/trip.json", text("other"));
      await f.remove("trip");
      same(await f.list(""), ["other"], "top");
      same(await f.list("trip"), [], "removed folder");
      same(await f.read("trip/photos/p.jpg"), undefined, "file in the removed folder");
      same(await (await f.read("other/trip.json"))?.text(), "other", "other/trip.json");
    },
  },
  {
    name: "does nothing when asked to remove what does not exist",
    async check(f) {
      await f.write("trip/trip.json", text("{}"));
      await f.remove("missing");
      await f.remove("missing/inside.txt");
      await f.remove("trip/missing.jpg");
      same(await f.list(""), ["trip"], "top");
      same(await (await f.read("trip/trip.json"))?.text(), "{}", "trip.json");
    },
  },
  {
    name: "writes again where something was removed",
    async check(f) {
      await f.write("trip/photos/p.jpg", text("first"));
      await f.remove("trip");
      await f.write("trip/photos/p.jpg", text("second"));
      same(await (await f.read("trip/photos/p.jpg"))?.text(), "second", "p.jpg");
    },
  },
  // spec/trip-format.md, "Names follow edits": "Renaming moves no data, in Drive or on the device."
  {
    name: "renames a file in its folder, keeping its content and leaving nothing under the old name",
    async check(f) {
      await f.write("trip/photos/old.jpg", text("jpeg"));
      await f.write("trip/photos/other.jpg", text("other"));
      await f.rename("trip/photos/old.jpg", "trip/photos/new.jpg");
      same((await f.list("trip/photos")).sort(), ["new.jpg", "other.jpg"], "trip/photos");
      same(await f.read("trip/photos/old.jpg"), undefined, "old.jpg");
      same(await (await f.read("trip/photos/new.jpg"))?.text(), "jpeg", "new.jpg");
      same(await (await f.read("trip/photos/other.jpg"))?.text(), "other", "other.jpg");
    },
  },
  {
    name: "does nothing when asked to rename what does not exist",
    async check(f) {
      await f.write("trip/photos/p.jpg", text("jpeg"));
      await f.rename("trip/photos/missing.jpg", "trip/photos/q.jpg");
      await f.rename("missing/photos/missing.jpg", "missing/photos/q.jpg");
      same(await f.list(""), ["trip"], "top");
      same(await f.list("trip/photos"), ["p.jpg"], "trip/photos");
      same(await (await f.read("trip/photos/p.jpg"))?.text(), "jpeg", "p.jpg");
    },
  },
];
