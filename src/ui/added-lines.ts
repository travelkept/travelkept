import { photoOf, type LogId, type TripContents, type Day } from "../domain";
import type { AddedPhoto } from "./edit-draft";
import { formatTime } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

// The words under the edit form's photos (spec/features/timeline.md, "Adding photos").

/** What Save will do with one chosen photo, in the words of the form's note. */
export function addedLine(a: AddedPhoto, where: string | undefined, contents: TripContents, days: Day[], logId: LogId, language: Language): string {
  const words = wordsFor(language).addedPhoto;
  const fate = a.fate;
  const here = where ?? words.thisLog;
  const there = (from: string) => {
    const day = days.find((d) => d.entries.some((e) => e.log.id === from))?.number ?? 1;
    const log = contents.logs.find((l) => l.id === from);
    const place = contents.places.find((p) => p.id === log?.placeId);
    return { day, place: place ? (place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`) : undefined };
  };
  switch (fate.kind) {
    case "new": {
      const photo = photoOf(a.reading, contents.trip, logId);
      const to = where === undefined ? words.thisLog : words.chosenByYou(where);
      const time = formatTime(language, photo);
      return photo.timeSource === "file" ? words.fileTime(a.name, to, time) : words.ownTime(a.name, to, time);
    }
    case "here":
      return words.here(a.name);
    case "moves": {
      const { day, place } = there(fate.from);
      return place === undefined ? words.movesFromUnplaced(a.name, day, here) : words.movesFrom(a.name, place, day, here);
    }
    case "refused": {
      const { day, place } = there(fate.from);
      return place === undefined ? words.lastOfUnplaced(a.name, day) : words.lastOfPlace(a.name, place, day);
    }
  }
}
