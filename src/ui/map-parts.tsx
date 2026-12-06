import type { CSSProperties } from "react";
import type { Place, PlaceId } from "../domain";
import { dayColor, withAlpha } from "./format";

/** A place on the map, with what its pin shows (spec/features/map.md, "Overview"). */
export interface MapPin {
  place: Place;
  /** The pin's accessible name. */
  name: string;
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

/** The map's insets, from the stylesheet, which knows what overlaps the map at each size. */
export function readInsets(el: Element): Insets {
  const style = getComputedStyle(el);
  const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  return { top: px("--fit-top"), right: px("--fit-side"), bottom: px("--fit-bottom"), left: px("--fit-side") };
}

/**
 * A round pin with the cover of the first log at its place, ringed in that log's day color; the
 * current one stands out with a thicker ring and a stronger halo, the others stay as they are. It
 * carries no estimate mark: a place always comes from photos with coordinates.
 */
export function PinButton({ pin, current, pulse = false, style, onSelect }: {
  pin: MapPin;
  current: boolean;
  /** The map has just arrived at the place. */
  pulse?: boolean;
  style?: CSSProperties;
  onSelect: (id: PlaceId) => void;
}) {
  const color = dayColor(pin.day);
  return (
    <button
      type="button"
      className={`pin${current ? " current" : ""}${pulse ? " arrived" : ""}${pin.cover ? "" : " no-photo"}`}
      style={{ ...style, backgroundImage: pin.cover ? `url("${pin.cover}")` : undefined, borderColor: color, boxShadow: current ? `0 0 0 7px ${withAlpha(color, 0.5)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
      aria-label={pin.name}
      aria-current={current ? "location" : undefined}
      onClick={() => { onSelect(pin.place.id); }}
    />
  );
}
