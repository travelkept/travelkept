import { useEffect, useState, type RefObject } from "react";
import { lassoRun, type LogId, type PlaceId } from "../domain";
import { dayColor } from "./format";
import { cardInMiddle } from "./GroupHeading";
import { useLanguage, useWords } from "./language-context";
import type { LassoOnMap } from "./LassoLayer";
import type { Card } from "./log-parts";
import type { Spot } from "./map-drawing";
import { loopWords, refusalWords } from "./merge-words";

/** A loop that caught logs, as long as the choice it made lasts. */
export interface DrawnLoop {
  loop: readonly Spot[];
  /** The day it was drawn for, whose color it keeps. */
  day: number;
  caught: ReadonlySet<LogId>;
  /** The logs ticked for lying between those caught, which carry the "in between" tag. */
  between: ReadonlySet<LogId>;
}

/** Why a tap after a loop did nothing (domain's `runTap`). */
export type Refused = "inner" | "far";

/** The part of choosing logs that drawing around places changes. */
export interface LoopChoice {
  drawn: DrawnLoop | undefined;
  /** Ticks or unticks a log; after a loop only the run's ends change, and it says why not. */
  toggle: (id: LogId) => Refused | undefined;
  /** Replaces what is ticked with the run a loop made. */
  take: (ticked: readonly LogId[], drawn: DrawnLoop) => void;
  /** Unticks every log and removes the loop. */
  clear: () => void;
}

/** On a desktop, the day of the heading at the top of the list: of the first day still showing more than its heading. */
function topDay(list: HTMLElement): number {
  const top = list.getBoundingClientRect().top;
  const headingHeight = 40;
  const day = [...list.querySelectorAll<HTMLElement>("[data-day-number]")].find((el) => el.getBoundingClientRect().bottom - top > headingHeight);
  return Number(day?.dataset.dayNumber ?? 1);
}

/** On a phone, the day of the card in the middle of the row. */
function middleDay(row: HTMLElement, cards: readonly Card[]): number {
  const middle = cardInMiddle(row);
  // A group's card has no log of its own: its day is the one it stands under.
  const under = middle?.closest<HTMLElement>("[data-day-number]")?.dataset.dayNumber;
  return cards.find((c) => c.entry.log.id === middle?.dataset.logId)?.day.number ?? Number(under ?? 1);
}

/**
 * Drawing around places to choose logs (spec/features/timeline.md, "Drawing around places"): whether
 * it is on, what the bar says, and what the map is given.
 */
export function useLasso({ choice, chosen, cards, timeline, isList, onStart, onCaught }: {
  choice: LoopChoice | undefined;
  /** The ticked logs; undefined when not choosing. */
  chosen: readonly LogId[] | undefined;
  cards: readonly Card[];
  timeline: RefObject<HTMLElement | null>;
  isList: boolean;
  onStart: () => void;
  /** A loop ticked these logs, in timeline order. */
  onCaught: (ticked: readonly LogId[]) => void;
}) {
  // While drawing: a phone's day, taken as drawing starts, and the day the last loop found nothing of.
  const [on, setOn] = useState<{ day: number | undefined; nothing?: number }>();
  const [refused, setRefused] = useState<Refused>();
  const language = useLanguage();
  const words = useWords();
  const choosing = chosen !== undefined;
  const drawing = choosing && on !== undefined;
  const stop = () => { setOn(undefined); };
  // Drawing stops when the window crosses between the arrangements.
  useEffect(() => { setOn(undefined); }, [isList]);
  useEffect(() => {
    if (choosing) return;
    setOn(undefined);
    setRefused(undefined);
  }, [choosing]);

  const start = () => {
    const row = timeline.current;
    onStart();
    setOn({ day: isList || !row ? undefined : middleDay(row, cards) });
  };
  const begin: LassoOnMap["begin"] = () => {
    const day = on?.day ?? (timeline.current ? topDay(timeline.current) : 1);
    return {
      color: dayColor(day),
      finish: (inside, loop) => {
        const here = new Set(cards.filter((c) => c.place && inside.has(c.place.id)).map((c) => c.entry.log.id));
        const run = lassoRun(cards.map((c) => ({ id: c.entry.log.id, day: c.day.number })), day, here);
        if (run.ticked.length === 0) {
          setOn((was) => was && { ...was, nothing: day });
          return;
        }
        const between = new Set(run.between);
        const caught = new Set(run.ticked.filter((id) => !between.has(id)));
        choice?.take(run.ticked, { loop, day, caught, between });
        setRefused(undefined);
        stop();
        onCaught(run.ticked);
      },
    };
  };

  const drawn = choice?.drawn;
  const ringed: ReadonlySet<PlaceId> = new Set(
    cards.flatMap((c) => (c.place && drawn?.caught.has(c.entry.log.id) && chosen?.includes(c.entry.log.id) ? [c.place.id] : [])),
  );
  const onMap: LassoOnMap | undefined = choice && choosing ? {
    drawing,
    onToggle: drawing ? stop : start,
    begin,
    kept: drawn && { loop: drawn.loop, color: dayColor(drawn.day) },
    ringed,
  } : undefined;

  return {
    drawing,
    stop,
    onMap,
    /** What a card stands as while choosing. */
    choiceOf: (id: LogId) => (!chosen?.includes(id) ? "off" : drawn?.between.has(id) ? "between" : "on"),
    toggle: (id: LogId) => { setRefused(choice?.toggle(id)); },
    /** A tap that ticks nothing, such as one that only opens a group, ends the refusal's line. */
    forgetRefusal: () => { setRefused(undefined); },
    clear: () => {
      setRefused(undefined);
      choice?.clear();
    },
    line: refused ? refusalWords(refused, language) : drawn && chosen ? loopWords(chosen.length, chosen.filter((id) => drawn.between.has(id)).length, language) : undefined,
    /** The loop's line says to choose more, so Merge's own line saying so is not shown. */
    saysChooseMore: !refused && drawn !== undefined && chosen?.length === 1,
    hint: on?.nothing === undefined ? words.choosing.drawHint : words.choosing.nothingInside(on.nothing),
  };
}
