import type { CSSProperties } from "react";
import type { LogId, Place, PlaceId } from "../domain";
import { dayColor, withAlpha } from "./format";
import type { Language } from "./language";
import { useWords } from "./language-context";
import type { Rect } from "./map-fit";
import { wordsFor } from "./words";

/** One log at a place, as its pin's card lists it, in the timeline's own words. */
export interface PinVisit {
  logId: LogId;
  day: number;
  /** The log's date, shifted and marked as the timeline shows it: "Thu 22 Oct · -1". */
  date: string;
  /** The log's time, as its card shows it. */
  time: string;
}

/** A place on the map, with what its pin shows (spec/features/map.md, "Overview"). */
export interface MapPin {
  place: Place;
  /** The place's name. The pin's accessible name adds how many visits it has. */
  name: string;
  /** Every log at the place, in time order: never empty, since a pin comes from its first log. */
  visits: PinVisit[];
  /** The cover photo of the first log at the place. */
  cover: string | undefined;
  /** The first log's day number, for the ring's color. */
  day: number;
  /** The first log's date, as its card shows it. */
  date: string;
}

/** Space kept clear at each edge of the map when showing places, in pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The map's insets for fitting and centring places, from the stylesheet, which knows what spans the map at each size. */
export function readInsets(el: Element): Insets {
  return insetsNamed(el, "fit");
}

/** The insets a pin's card and the map's menu keep inside: clear of the corner buttons too. */
export function readFloatInsets(el: Element): Insets {
  return insetsNamed(el, "float");
}

/** What floats over the map and hides it: the visible parts of the trip's bar, the corner buttons, the credit, the row of cards and a bar over it. */
const COVERS = ".back-button, .trip-title, .trip-bar-actions > *, .todo-button, .trip-tools, .share-button, .add-fab, .lasso-button, .maplibregl-ctrl-attrib, .strip, .merge-bar";

/**
 * What covers the map where it shows, as rectangles from the map's top left: where a pin's card
 * can be seen. The map's float insets keep a card clear of every corner at once, across the map's
 * width; these say what is really there, so a card away from a corner can use the map it sees.
 */
export function coversOf(map: Element): Rect[] {
  const area = map.getBoundingClientRect();
  const found = map.closest(".trip")?.querySelectorAll(COVERS) ?? [];
  return [...found].flatMap((el) => {
    const b = el.getBoundingClientRect();
    const rect = { left: b.left - area.left, top: b.top - area.top, right: b.right - area.left, bottom: b.bottom - area.top };
    const onMap = b.width > 0 && b.height > 0 && rect.left < area.width && rect.right > 0 && rect.top < area.height && rect.bottom > 0;
    return onMap ? [rect] : [];
  });
}

/** The buttons and credit in the map's corners, as rectangles from the map's top left. */
export function cornersOf(map: Element): Rect[] {
  const area = map.getBoundingClientRect();
  const found = map.closest(".trip")?.querySelectorAll(".trip-tools, .share-button, .add-fab, .lasso-button, .maplibregl-ctrl-attrib") ?? [];
  return [...found].flatMap((el) => {
    const b = el.getBoundingClientRect();
    const rect = { left: b.left - area.left, top: b.top - area.top, right: b.right - area.left, bottom: b.bottom - area.top };
    const onMap = b.width > 0 && rect.left < area.width && rect.right > 0 && rect.top < area.height && rect.bottom > 0;
    // Only the right-hand corners hold buttons; a phone's folded credit at the left is not one.
    return onMap && (rect.left + rect.right) / 2 > area.width / 2 ? [rect] : [];
  });
}

function insetsNamed(el: Element, kind: "fit" | "float"): Insets {
  const style = getComputedStyle(el);
  const px = (name: string) => {
    const value = style.getPropertyValue(name).trim();
    if (value === "" || /^-?[\d.]+(px)?$/.test(value)) return parseFloat(value) || 0;
    // A calculation, such as one that adds the bar's measured height, is measured as a height.
    const probe = document.createElement("div");
    Object.assign(probe.style, { position: "absolute", visibility: "hidden", height: value });
    el.appendChild(probe);
    const height = probe.offsetHeight;
    probe.remove();
    return height;
  };
  return { top: px(`--${kind}-top`), right: px("--fit-side"), bottom: px(`--${kind}-bottom`), left: px("--fit-side") };
}

/** "Day 2 · Thu 22 Oct · -1 · 19:00": a visit as a pin's card lists it. */
export const visitText = (v: PinVisit, language: Language) => {
  const words = wordsFor(language);
  return words.pinCard.visit(words.timeline.day(v.day), v.date, v.time);
};

/**
 * A round pin with the cover of the first log at its place, ringed in that log's day color; the
 * current one stands out with a thicker ring and a stronger halo, the others stay as they are. It
 * carries no estimate mark: a place always comes from photos with coordinates. A place visited
 * more than once shows how many times on a badge, which its name says for a screen reader; one
 * visited once has nothing inside it.
 */
export function PinButton({ pin, current, pulse = false, style, onSelect }: {
  pin: MapPin;
  current: boolean;
  /** The map has just arrived at the place. */
  pulse?: boolean;
  style?: CSSProperties;
  onSelect: (id: PlaceId) => void;
}) {
  const words = useWords();
  const color = dayColor(pin.day);
  const count = pin.visits.length;
  return (
    <button
      type="button"
      className={`pin${current ? " current" : ""}${pulse ? " arrived" : ""}${pin.cover ? "" : " no-photo"}`}
      style={{ ...style, backgroundImage: pin.cover ? `url("${pin.cover}")` : undefined, borderColor: color, boxShadow: current ? `0 0 0 7px ${withAlpha(color, 0.5)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
      aria-label={count > 1 ? words.map.visits(pin.name, count) : pin.name}
      aria-current={current ? "location" : undefined}
      onClick={() => { onSelect(pin.place.id); }}
    >
      {count > 1 && <span className="pin-count" aria-hidden="true">{count}</span>}
    </button>
  );
}

/**
 * A group shown as one marker (spec/features/map.md, "Groups on the map"): a rounded square, told
 * apart from a place's round pin, with the group's cover and ringed in its first stop's day color.
 */
export function GroupPin({ name, stops, day, cover, current, pulse, onSelect }: {
  name: string;
  stops: number;
  day: number;
  cover: string | undefined;
  current: boolean;
  pulse: boolean;
  onSelect: () => void;
}) {
  const words = useWords();
  const color = dayColor(day);
  return (
    <button
      type="button"
      className={`group-pin${current ? " current" : ""}${pulse ? " arrived" : ""}`}
      style={{ backgroundImage: cover ? `url("${cover}")` : undefined, borderColor: color, boxShadow: current ? `0 0 0 7px ${withAlpha(color, 0.5)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
      aria-label={words.map.stops(name, stops)}
      aria-current={current ? "location" : undefined}
      onClick={onSelect}
    />
  );
}

/**
 * The tag under a group's marker. It is apart from the marker so it can be drawn above place pins
 * (spec/features/map.md, "Groups on the map"). A tap on it opens the group, as the marker does,
 * unless a place's pin lies under that very point: that pin gets the tap, so it stays in reach.
 * It only repeats the marker's name, so a screen reader is not told it twice.
 */
export function GroupTag({ name, stops, onSelect }: { name: string; stops: number; onSelect: () => void }) {
  return (
    <span
      className="group-tag"
      aria-hidden="true"
      onClick={(event) => {
        // Dealt with here: the map below would take the click as a tap on the map, which closes a pin's card.
        event.stopPropagation();
        const under = document.elementsFromPoint(event.clientX, event.clientY).find((el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains("pin"));
        if (under) under.click();
        else onSelect();
      }}
    >
      {`${name} · ${String(stops)}`}
    </span>
  );
}

/**
 * A place being added, shown on the map while its confirm step is open (spec/features/map.md,
 * "Adding a place"): the one thing on the map the timeline does not show. `clearOf` is the panel
 * over the map, which the point is kept clear of.
 */
export interface Preview {
  lat: number;
  lng: number;
  clearOf: Element | null;
  /**
   * Told where the preview was dragged to, on the drawn map (spec/features/map.md, "Moving the
   * preview"). Without it the preview stays put, as while the place is being saved.
   */
  onMove?: ((to: LatLng) => void) | undefined;
  /**
   * The map goes to the point at once instead of gliding there: for a pin the user is about to
   * hold and drag, as when points are checked one after another, which must not move under a hand.
   */
  instant?: boolean | undefined;
  /** A tap on the bare drawn map moves the preview too, through `onMove` (spec/features/map.md, "Picking a point"). */
  tapMoves?: boolean | undefined;
  /**
   * The point is where the user's own tap or drag put it, so the map does not fly to it; it only
   * moves down enough to bring a pin tapped just under `clearOf` out from behind it.
   */
  still?: boolean | undefined;
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** What a tap on the map picks while picking (spec/features/map.md, "Adding a place on the map", "From the panel"): a point, or a place's marker. */
export type Picked = { kind: "point"; lat: number; lng: number } | { kind: "place"; id: PlaceId };

/** Room left around a point placed on the map: a pin's width and some margin. */
const PREVIEW_ROOM = 60;

/**
 * The map's insets grown to keep clear of `cover` where it overlaps the map, at the edge it sits
 * against: a sheet at the bottom on a phone. The top gives way when too little room is left.
 */
export function insetsClearOf(map: Element, insets: Insets, cover: Element | null): Insets {
  if (!cover) return insets;
  const m = map.getBoundingClientRect(), c = cover.getBoundingClientRect();
  if (Math.min(m.right, c.right) <= Math.max(m.left, c.left) || Math.min(m.bottom, c.bottom) <= Math.max(m.top, c.top)) return insets;
  const gap = 16;
  const sides: [keyof Insets, number][] = [
    ["bottom", m.bottom - c.top + gap],
    ["top", c.bottom - m.top + gap],
    ["left", c.right - m.left + gap],
    ["right", m.right - c.left + gap],
  ];
  const [side, size] = sides.reduce((a, b) => (b[1] < a[1] ? b : a));
  const clear = { ...insets, [side]: Math.max(insets[side], size) };
  const room = m.height - clear.top - clear.bottom;
  if (room < PREVIEW_ROOM) clear.top = Math.max(0, clear.top - (PREVIEW_ROOM - room));
  return clear;
}

/** The preview's marker: a point, not a place, so it is an image rather than a button. */
export function PreviewMark({ style }: { style?: CSSProperties }) {
  const words = useWords();
  return <span className="preview-mark" role="img" aria-label={words.newPlace.beingAdded} style={style} />;
}
