import { photoOf, type LogId, type TripContents, type Day } from "../domain";
import type { AddedPhoto } from "./edit-draft";
import { formatTime } from "./format";
import type { Language } from "./language";
import { placeName } from "./log-parts";
import { wordsFor } from "./words";

// The words under the edit form's photos (spec/features/timeline.md, "Adding photos").

/** What Save will do with one chosen photo, in the words of the form's note. */
export function addedLine(a: AddedPhoto, where: string | undefined, contents: TripContents, days: Day[], logId: LogId, language: Language): string {
  const fate = a.fate;
  const { edit } = wordsFor(language);
  const here = where ?? edit.thisLog;
  const there = (from: string) => {
    const day = days.find((d) => d.entries.some((e) => e.log.id === from))?.number ?? 1;
    const log = contents.logs.find((l) => l.id === from);
    const place = contents.places.find((p) => p.id === log?.placeId);
    return { day, place: place && placeName(place, language) };
  };
  switch (fate.kind) {
    case "new": {
      const photo = photoOf(a.reading, contents.trip, logId);
      const to = where === undefined ? edit.thisLog : edit.chosenPlace(where);
      const time = formatTime(language, photo);
      return (photo.timeSource === "file" ? edit.addedFileTime : edit.addedOwnTime)(a.name, to, time);
    }
    case "here":
      return edit.alreadyHere(a.name);
    case "moves": {
      const { day, place } = there(fate.from);
      return place === undefined ? edit.movesFromNoPlace(a.name, day, here) : edit.movesFrom(a.name, place, day, here);
    }
    case "refused": {
      const { day, place } = there(fate.from);
      return place === undefined ? edit.refusedNoPlace(a.name, day) : edit.refused(a.name, place, day);
    }
  }
}
