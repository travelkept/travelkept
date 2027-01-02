/**
 * The expanded group's name by its day's heading (spec/features/timeline.md, "A group in the
 * timeline", "The expanded group's name"): which groups are named now, and the controls beside
 * the name.
 */
import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { GroupId } from "../domain";
import { GroupMenu, type GroupChanges } from "./GroupCard";
import { useWords } from "./language-context";

/** The card in a phone's row nearest its middle: a log's, or a group's. */
export function cardInMiddle(row: HTMLElement): HTMLElement | undefined {
  const box = row.getBoundingClientRect();
  let best: { el: HTMLElement; distance: number } | undefined;
  for (const el of row.querySelectorAll<HTMLElement>("[data-log-id], [data-group-id]")) {
    const r = el.getBoundingClientRect();
    const distance = Math.abs(r.left + r.width / 2 - (box.left + box.width / 2));
    if (!best || distance < best.distance) best = { el, distance };
  }
  return best?.el;
}

/** On a phone, the group whose card or stop is in the middle of the row, if it is expanded. */
function namedInRow(row: HTMLElement, middle?: HTMLElement): GroupId[] {
  const card = middle ?? cardInMiddle(row);
  const id = card?.closest<HTMLElement>("[data-stops]")?.dataset.stops ?? card?.dataset.groupId;
  return id !== undefined && row.querySelector(`[data-stops="${id}"]`) ? [id as GroupId] : [];
}

/** On a desktop, in each day the first expanded group with a stop in view below the sticky lines. */
function namedInList(list: HTMLElement): GroupId[] {
  const box = list.getBoundingClientRect();
  return [...list.querySelectorAll<HTMLElement>(".day")].flatMap((day) => {
    const covered = [...day.querySelectorAll<HTMLElement>(":scope > .day-head, :scope > .group-line")].reduce((sum, el) => sum + el.offsetHeight, 0);
    const inView = [...day.querySelectorAll<HTMLElement>("[data-stops]")].find((stops) =>
      [...stops.querySelectorAll("[data-log-id]")].some((card) => {
        const r = card.getBoundingClientRect();
        return r.bottom > box.top + covered && r.top < box.bottom;
      }));
    return inView ? [inView.dataset.stops as GroupId] : [];
  });
}

/**
 * The groups to name now. Read from where the cards are: after each render, since expanding and
 * editing move them, and by `update`, which the timeline calls as it scrolls.
 */
export function useNamedGroups(timeline: RefObject<HTMLElement | null>, list: boolean): { named: ReadonlySet<GroupId>; update: (middle?: HTMLElement) => void } {
  const [named, setNamed] = useState<ReadonlySet<GroupId>>(new Set());
  // `middle` is the card in the middle of a phone's row, when the caller has just found it.
  const update = useCallback((middle?: HTMLElement) => {
    const el = timeline.current;
    const next = !el ? [] : list ? namedInList(el) : namedInRow(el, middle);
    setNamed((was) => (was.size === next.length && next.every((id) => was.has(id)) ? was : new Set(next)));
  }, [timeline, list]);
  useLayoutEffect(() => { update(); });
  useEffect(() => {
    const onResize = () => { update(); };
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("resize", onResize); };
  }, [update]);
  return { named, update };
}

/**
 * The chevron that collapses the group and its menu, beside its name. Both are named for
 * assistive technology without text of their own, so the heading reads as the spec words it.
 */
export function GroupHeadingControls({ name, list, onCollapse, changes }: {
  name: string;
  /** A desktop's list, whose chevron points up; a phone's points back to the group's card. */
  list: boolean;
  /** Absent while the group cannot be collapsed. */
  onCollapse: (() => void) | undefined;
  changes: GroupChanges | undefined;
}) {
  const words = useWords().groups;
  return (
    <span className="head-controls">
      <button type="button" className="head-button" aria-label={words.hideStops} disabled={!onCollapse} onClick={onCollapse}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d={list ? "M5 15l7-7 7 7" : "M15 5l-7 7 7 7"} /></svg>
      </button>
      {changes && <GroupMenu name={name} changes={changes} className="head-menu" buttonClassName="head-button" itemsClassName="add-menu head-menu-items" />}
    </span>
  );
}
