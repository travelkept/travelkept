import { describe, expect, it, vi } from "vitest";
import { createDropFlow } from "./drop-flow";
import type { DroppedFiles, DroppedItem } from "./dropped-files";

// A drop's folders take a while to walk. That wait is work running (spec/features/photo-import.md,
// "Choosing photos"): adding waits, a second drop is ignored, and the import starts only if the
// screen can still take it, so it never imports into a trip that changed during the walk.

const items: ArrayLike<DroppedItem> = { length: 0 };
const found: DroppedFiles = { files: [new File(["x"], "a.jpg")], errors: [] };

/** A read that ends when `finish` is called. */
function slowRead() {
  let finish: (f: DroppedFiles) => void = () => undefined;
  let fail: (e: unknown) => void = () => undefined;
  const read = vi.fn(() => new Promise<DroppedFiles>((resolve, reject) => { finish = resolve; fail = reject; }));
  return { read, finish: (f: DroppedFiles) => { finish(f); }, fail: (e: unknown) => { fail(e); } };
}

describe("createDropFlow", () => {
  it("counts the walk as work running from the drop until it ends, then starts the import", async () => {
    const slow = slowRead();
    const reading: boolean[] = [];
    const start = vi.fn();
    const drop = createDropFlow({ canTake: () => true, setReading: (r) => reading.push(r), start, read: slow.read });

    const done = drop(items);
    expect(reading).toEqual([true]);
    expect(start).not.toHaveBeenCalled();
    slow.finish(found);
    await done;

    expect(reading).toEqual([true, false]);
    expect(start).toHaveBeenCalledWith(found);
  });

  it("ignores a second drop while the first is being walked", async () => {
    const slow = slowRead();
    const start = vi.fn();
    const drop = createDropFlow({ canTake: () => true, setReading: () => undefined, start, read: slow.read });

    const first = drop(items);
    await drop(items);
    slow.finish(found);
    await first;

    expect(slow.read).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("does not start the import when the screen can no longer take it after the walk", async () => {
    const slow = slowRead();
    let canTake = true;
    const start = vi.fn();
    const drop = createDropFlow({ canTake: () => canTake, setReading: () => undefined, start, read: slow.read });

    const done = drop(items);
    canTake = false;
    slow.finish(found);
    await done;

    expect(start).not.toHaveBeenCalled();
  });

  it("does nothing for a drop the screen cannot take", async () => {
    const read = vi.fn();
    const drop = createDropFlow({ canTake: () => false, setReading: () => undefined, start: vi.fn(), read });

    await drop(items);

    expect(read).not.toHaveBeenCalled();
  });

  it("shows a read that fails as an error of the drop, and takes the next drop", async () => {
    const slow = slowRead();
    const failure = new Error("the folder vanished (test)");
    const start = vi.fn();
    const drop = createDropFlow({ canTake: () => true, setReading: () => undefined, start, read: slow.read });

    const first = drop(items);
    slow.fail(failure);
    await first;
    expect(start).toHaveBeenCalledWith({ files: [], errors: [failure] });

    const second = drop(items);
    slow.finish(found);
    await second;
    expect(start).toHaveBeenLastCalledWith(found);
  });
});
