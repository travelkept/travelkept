import { photoOf, type LogId, type TripContents, type Day } from "../domain";
import type { AddedPhoto } from "./edit-draft";
import { formatTime } from "./format";

// The words under the edit form's photos (spec/features/timeline.md, "Adding photos").

/** What Save will do with one chosen photo, in the words of the form's note. */
export function addedLine(a: AddedPhoto, where: string | undefined, contents: TripContents, days: Day[], logId: LogId): string {
  const fate = a.fate;
  const here = where ?? "this log";
  const there = (from: string) => {
    const day = days.find((d) => d.entries.some((e) => e.log.id === from))?.number ?? 1;
    const log = contents.logs.find((l) => l.id === from);
    const place = contents.places.find((p) => p.id === log?.placeId);
    return { day, place: place ? (place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`) : undefined };
  };
  switch (fate.kind) {
    case "new": {
      const photo = photoOf(a.reading, contents.trip, logId);
      const to = where === undefined ? "this log" : `${where} (place chosen by you)`;
      const time = formatTime(photo);
      return photo.timeSource === "file"
        ? `${a.name} will be added to ${to}. No time in the photo, so it shows the file's time ${time}.`
        : `${a.name} will be added to ${to}. It keeps its own time ${time}.`;
    }
    case "here":
      return `${a.name} is already in this log.`;
    case "twice":
      return `${a.name} is chosen twice, so it is added once.`;
    case "moves": {
      const { day, place } = there(fate.from);
      return `${a.name} is already in this trip, ${place === undefined ? "in a log without a place" : `at ${place}`} on Day ${String(day)}. It will move to ${here}.`;
    }
    case "refused": {
      const { day, place } = there(fate.from);
      return `${a.name} is the only photo left in its log, ${place === undefined ? "a log without a place" : `at ${place}`} on Day ${String(day)}. A log keeps at least one photo, so move it from there.`;
    }
  }
}
