/**
 * Merging two copies of a trip as read from their files: the contents by the domain's rule, and the
 * fields this app does not know with the item they came with (spec/trip-format.md, "Changing the
 * format").
 */
import { canonicalText, compareVersions, mergeTrip, type ChangeTime } from "../domain";
import { UNKNOWN_REMOVAL, type TripFile } from "./trip-file";

const CLOCK = "trip.cameraClock:";

type Fields = [string, Record<string, unknown>][];
interface Version {
  changedAt?: ChangeTime;
}

/** The unknown fields kept for one thing: under its key and everything below it. */
const fieldsOf = (file: TripFile, key: string): Fields => [...file.unknown].filter(([k]) => k === key || k.startsWith(`${key}.`));

const textOf = (fields: Fields) => canonicalText([...fields].sort(([a], [b]) => (a < b ? -1 : 1)));

/**
 * The fields of the copy whose item won. When the items are the same one, the fields' text picks, so
 * the result does not depend on which copy comes first.
 */
function winner(a: Version | undefined, b: Version | undefined, mine: Fields, theirs: Fields): Fields {
  if (!b) return mine;
  if (!a) return theirs;
  const order = compareVersions(a, b);
  if (order !== 0) return order > 0 ? mine : theirs;
  return textOf(mine) >= textOf(theirs) ? mine : theirs;
}

export function mergeTripFiles(a: TripFile, b: TripFile): TripFile {
  const contents = mergeTrip(a.contents, b.contents);
  const unknown: TripFile["unknown"] = new Map();
  const keep = (fields: Fields) => {
    for (const [key, value] of fields) unknown.set(key, value);
  };

  // A camera's correction is merged apart from the trip, and its fields go with it.
  const tripFields = (file: TripFile) => [...fieldsOf(file, "trip"), ...fieldsOf(file, "file")].filter(([key]) => !key.startsWith(CLOCK));
  keep(winner(a.contents.trip, b.contents.trip, tripFields(a), tripFields(b)));
  const clock = (file: TripFile, camera: string) => file.contents.trip.cameraClocks?.find((c) => c.camera === camera);
  // By the exact key: a camera's name may hold the dot that sets apart the fields below a key.
  const clockFields = (file: TripFile, camera: string): Fields => [...file.unknown].filter(([key]) => key === `${CLOCK}${camera}`);
  const tripOrder = compareVersions(a.contents.trip, b.contents.trip);
  for (const { camera } of contents.trip.cameraClocks ?? []) {
    const [mine, theirs] = [clock(a, camera), clock(b, camera)];
    const [myFields, theirFields] = [clockFields(a, camera), clockFields(b, camera)];
    // Of two entries that say the same, the fields of the copy whose trip won.
    if (mine && theirs && tripOrder !== 0 && compareVersions(mine, theirs) === 0) keep(tripOrder > 0 ? myFields : theirFields);
    else keep(winner(mine, theirs, myFields, theirFields));
  }

  const items = (kind: string, of: (file: TripFile) => readonly ({ id: string } & Version)[], merged: readonly { id: string }[]) => {
    const [mine, theirs] = [new Map(of(a).map((i) => [i.id, i])), new Map(of(b).map((i) => [i.id, i]))];
    for (const { id } of merged) {
      const key = `${kind}:${id}`;
      keep(winner(mine.get(id), theirs.get(id), fieldsOf(a, key), fieldsOf(b, key)));
    }
  };
  items("place", (f) => f.contents.places, contents.places);
  items("log", (f) => f.contents.logs, contents.logs);
  items("photo", (f) => f.contents.photos, contents.photos);
  items("group", (f) => f.contents.groups ?? [], contents.groups ?? []);

  // A removal record's time is its change time.
  const record = (file: TripFile, kind: string, id: string) => {
    const found = file.contents.removed?.find((r) => r.kind === kind && r.id === id);
    return found && { changedAt: found.at };
  };
  for (const { kind, id } of contents.removed ?? []) {
    const key = `removed:${kind}:${id}`;
    keep(winner(record(a, kind, id), record(b, kind, id), fieldsOf(a, key), fieldsOf(b, key)));
  }

  // Records of unknown kinds are all kept; of two for one item the later one, set last.
  const unknownRemovals = [...a.unknown, ...b.unknown].filter(([key]) => key.startsWith(UNKNOWN_REMOVAL));
  const when = (r: Record<string, unknown>) => Date.parse(String(r.at));
  for (const [key, value] of unknownRemovals.sort(([, x], [, y]) => when(x) - when(y) || (canonicalText(x) < canonicalText(y) ? -1 : 1))) unknown.set(key, value);

  return { contents, unknown: new Map([...unknown].sort(([x], [y]) => (x < y ? -1 : 1))) };
}
