import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Photo, TripId } from "../src/domain";
import { fakeRemoteTrips, type FakeRemoteTrips } from "../src/providers";
import { addTrip, allFiles, clock, contentsOf, DAY, device, driveFiles, logOf, photoOf, writesIn, type Device } from "./sync-devices";

// spec/implementation-guidelines.md, "Properties": "any sequence of edits, deletes and syncs across
// several devices, some offline, ends with every device in the same state once all have synced",
// here end to end through the files: each device a TripStore over its own folder, one fake Drive
// between them, runs that fail partway as some do, and Recently deleted, restores, Delete now and the
// removal after 30 days (spec/features/sync.md, "Deleting a trip"). The merge rules themselves are
// checked item by item in src/domain/sync-merge.test.ts; this checks the run brings every copy to
// them. A trip deleted before it was ever uploaded stays on its device alone (the user's decision on
// Recently deleted at a first sign-in). Copies' bytes may differ between devices (each writes a photo's metadata into its own copy),
// so photos are compared by name, records by their text.

type Op =
  | { kind: "create"; dev: number }
  | { kind: "add-log"; dev: number; pick: number }
  | { kind: "add-photo"; dev: number; pick: number }
  | { kind: "remove-log"; dev: number; pick: number; which: number }
  | { kind: "rename"; dev: number; pick: number; name: string }
  | { kind: "delete"; dev: number; pick: number }
  | { kind: "restore"; dev: number; pick: number }
  | { kind: "delete-now"; dev: number; pick: number }
  | { kind: "list"; dev: number }
  | { kind: "sync"; dev: number }
  | { kind: "sync-failing"; dev: number; after: number; error: "offline" | "server" | "quota" | "unauthorized" }
  | { kind: "time"; days: number };

const ops = (devices: number): fc.Arbitrary<Op[]> => {
  const dev = fc.nat(devices - 1);
  const pick = fc.nat(9);
  return fc.array(
    fc.oneof(
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("create" as const), dev }) },
      { weight: 3, arbitrary: fc.record({ kind: fc.constant("add-log" as const), dev, pick }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("add-photo" as const), dev, pick }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("remove-log" as const), dev, pick, which: fc.nat(5) }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("rename" as const), dev, pick, name: fc.constantFrom("Nara", "Kyoto", "Osaka") }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("delete" as const), dev, pick }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("restore" as const), dev, pick }) },
      { weight: 1, arbitrary: fc.record({ kind: fc.constant("delete-now" as const), dev, pick }) },
      { weight: 1, arbitrary: fc.record({ kind: fc.constant("list" as const), dev }) },
      { weight: 5, arbitrary: fc.record({ kind: fc.constant("sync" as const), dev }) },
      { weight: 2, arbitrary: fc.record({ kind: fc.constant("sync-failing" as const), dev, after: fc.nat(12), error: fc.constantFrom("offline" as const, "server" as const, "quota" as const, "unauthorized" as const) }) },
      { weight: 1, arbitrary: fc.record({ kind: fc.constant("time" as const), days: fc.constantFrom(1, 10, 31) }) },
    ),
    { minLength: 1, maxLength: 28 },
  );
};

/** A photo whose hash, and so its file name, is its own for each op. */
function freshPhoto(trip: string, log: string, n: number, minute: number): Photo {
  const base = photoOf(trip, log, 0, minute);
  const hash = n.toString(16).padStart(12, "0").padEnd(64, "a");
  return { ...base, id: `photo-${hash}` as Photo["id"], contentHash: hash };
}

async function apply(devs: Device[], drive: FakeRemoteTrips, time: ReturnType<typeof clock>, op: Op, n: number): Promise<void> {
  if (op.kind === "time") {
    time.advance(op.days * DAY);
    return;
  }
  const dev = devs[op.dev];
  if (!dev) return;
  const live = (await dev.store.list()).filter((t) => "summary" in t).map((t) => t.id).sort();
  const binned = (await dev.store.recentlyDeleted()).map((t) => t.id).sort();
  const pickFrom = (ids: TripId[], pick: number) => (ids.length === 0 ? undefined : ids[pick % ids.length]);
  switch (op.kind) {
    case "create":
      await addTrip(dev, `${dev.name}-trip-${String(n)}`, "New trip");
      return;
    case "add-log":
    case "add-photo":
    case "remove-log":
    case "rename": {
      const id = pickFrom(live, op.pick);
      if (!id) return;
      if (op.kind === "rename") {
        await dev.store.rename(id, op.name);
        return;
      }
      const base = await contentsOf(dev, id);
      if (op.kind === "remove-log") {
        const gone = base.logs[op.which % Math.max(1, base.logs.length)];
        if (!gone) return;
        const photos = base.photos.filter((p) => p.logId === gone.id);
        await dev.store.saveRemovingPhotos({ contents: { ...base, logs: base.logs.filter((l) => l.id !== gone.id), photos: base.photos.filter((p) => p.logId !== gone.id) }, unknown: new Map() }, photos, base);
        return;
      }
      const log = logOf(id, `log-${String(n)}`, n * 7);
      if (op.kind === "add-log") {
        await dev.store.save({ contents: { ...base, logs: [...base.logs, log] }, unknown: new Map() }, base);
        return;
      }
      const photo = freshPhoto(id, log.id, n, n * 7);
      await dev.store.savePhoto(photo, new Blob([`jpeg ${String(n)}`]));
      await dev.store.save({ contents: { ...base, logs: [...base.logs, log], photos: [...base.photos, photo] }, unknown: new Map() }, base);
      return;
    }
    case "delete": {
      const id = pickFrom(live, op.pick);
      if (id) await dev.store.moveToRecentlyDeleted(id);
      return;
    }
    case "restore": {
      const id = pickFrom(binned, op.pick);
      if (id) await dev.store.restore(id);
      return;
    }
    case "delete-now": {
      const id = pickFrom(binned, op.pick);
      if (id) await dev.store.removeForGood(id);
      return;
    }
    case "list":
      // The app removes trips 30 days deleted whenever it lists trips (spec/features/trips.md).
      await dev.store.removeExpired();
      return;
    case "sync":
      expect((await dev.sync(drive)).kind).toBe("synced");
      return;
    case "sync-failing":
      drive.fail(op.error, { after: op.after, times: 1 });
      await dev.sync(drive);
      drive.heal();
      return;
  }
}

/** What must agree: each trip's records by their text, and its photos by name. */
function agreed(files: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    if (path.startsWith(".") || path.startsWith("removed/")) continue;
    out[path] = /\/(trip|deleted)\.json$/.test(path) ? text : "a photo";
  }
  return out;
}

async function converges(devices: number, sequence: Op[]) {
  const time = clock();
  const drive = fakeRemoteTrips();
  const devs = Array.from({ length: devices }, (_, i) => device(`d${String(i)}`, time));
  for (const [n, op] of sequence.entries()) await apply(devs, drive, time, op, n);

  // Everyone online, syncing in turn until all have seen everyone's changes.
  for (let round = 0; round < 3; round++) for (const dev of devs) expect(await dev.sync(drive)).toEqual({ kind: "synced", skipped: [] });

  const [lead, ...rest] = devs;
  if (!lead) throw new Error("no device");
  // A trip deleted before it was ever uploaded stays on its device only, in Recently deleted (the
  // user's decision); every other trip is in Drive and on every device.
  const inDrive = new Set(drive.paths().map((p) => p.split("/")[0]));
  for (const dev of devs) {
    // Listing removes a trip past its 30 days that no Drive has had, as the app does whenever it
    // lists trips (spec/features/trips.md, "Deleting a trip").
    await dev.store.removeExpired();
    const binnedHere = (await dev.store.recentlyDeleted()).map((t) => t.id);
    for (const id of await dev.store.tripIds()) if (!inDrive.has(id)) expect(binnedHere, `${dev.name} holds ${id}, not in Drive`).toContain(id);
  }
  const shared = (files: Record<string, string>) => Object.fromEntries(Object.entries(agreed(files)).filter(([p]) => inDrive.has(p.split("/")[0])));
  const first = shared(await allFiles(lead.folder));
  for (const dev of rest) expect(shared(await allFiles(dev.folder)), dev.name).toEqual(first);
  // Drive holds the same trips, records and photo names.
  expect(agreed(await driveFiles(drive))).toEqual(first);
  // Every trip held is readable.
  for (const id of await lead.store.tripIds()) expect((await lead.store.load(id))?.ok, id).toBe(true);
  // A trip removed for good is gone from every device and from Drive.
  for (const { id } of await drive.listRemovals()) {
    for (const dev of devs) expect(await dev.store.tripIds(), `${dev.name} still holds ${id}`).not.toContain(id);
    expect(drive.paths().filter((p) => p.startsWith(`${id}/`) && !p.includes("/originals/"))).toEqual([]);
  }
  // Once agreed, a sync changes nothing more.
  drive.calls.length = 0;
  for (const dev of devs) await dev.sync(drive);
  expect(writesIn(drive.calls)).toEqual([]);
}

describe("devices syncing through Drive", () => {
  it("end in the same state, two devices, whatever was edited, deleted and synced in between", async () => {
    await fc.assert(fc.asyncProperty(ops(2), (sequence) => converges(2, sequence)), { numRuns: 60 });
  });

  it("end in the same state, three devices, whatever was edited, deleted and synced in between", async () => {
    await fc.assert(fc.asyncProperty(ops(3), (sequence) => converges(3, sequence)), { numRuns: 40 });
  });

  // A deletion one device made while another restored, and Delete now against a later edit: the
  // cases the plan calls out, as fixed sequences, so they run on every test run.
  it.each<[string, Op[]]>([
    ["a delete against a restore", [{ kind: "create", dev: 0 }, { kind: "sync", dev: 0 }, { kind: "sync", dev: 1 }, { kind: "delete", dev: 0, pick: 0 }, { kind: "sync", dev: 0 }, { kind: "sync", dev: 1 }, { kind: "restore", dev: 1, pick: 0 }, { kind: "delete", dev: 0, pick: 0 }, { kind: "sync", dev: 1 }]],
    ["Delete now against a later edit", [{ kind: "create", dev: 0 }, { kind: "sync", dev: 0 }, { kind: "sync", dev: 1 }, { kind: "delete", dev: 0, pick: 0 }, { kind: "delete-now", dev: 0, pick: 0 }, { kind: "add-log", dev: 1, pick: 0 }, { kind: "sync", dev: 1 }, { kind: "sync", dev: 0 }]],
    ["30 days passing while one device is away", [{ kind: "create", dev: 0 }, { kind: "add-photo", dev: 0, pick: 0 }, { kind: "sync", dev: 0 }, { kind: "sync", dev: 1 }, { kind: "delete", dev: 1, pick: 0 }, { kind: "sync", dev: 1 }, { kind: "time", days: 31 }, { kind: "list", dev: 0 }, { kind: "sync", dev: 0 }]],
    ["a run failing partway, then another", [{ kind: "create", dev: 0 }, { kind: "add-photo", dev: 0, pick: 0 }, { kind: "add-photo", dev: 0, pick: 0 }, { kind: "sync-failing", dev: 0, after: 2, error: "server" }, { kind: "sync", dev: 1 }, { kind: "sync-failing", dev: 0, after: 4, error: "offline" }]],
    ["30 days passing over a trip never uploaded", [{ kind: "create", dev: 0 }, { kind: "delete", dev: 0, pick: 0 }, { kind: "time", days: 31 }, { kind: "rename", dev: 0, pick: 0, name: "Nara" }]],
  ])("end in the same state after %s", async (_what, sequence) => {
    await converges(2, sequence);
  });
});
