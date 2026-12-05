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
 * current one haloed, the others dimmed while one is current. It carries no estimate mark: a place
 * always comes from photos with coordinates.
 */
export function PinButton({ pin, current, dim, style, onSelect }: {
  pin: MapPin;
  current: boolean;
  dim: boolean;
  style?: CSSProperties;
  onSelect: (id: PlaceId) => void;
}) {
  const color = dayColor(pin.day);
  return (
    <button
      type="button"
      className={`pin${current ? " current" : ""}${dim ? " dim" : ""}${pin.cover ? "" : " no-photo"}`}
      style={{ ...style, backgroundImage: pin.cover ? `url("${pin.cover}")` : undefined, borderColor: color, boxShadow: current ? `0 0 0 6px ${withAlpha(color, 0.35)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
      aria-label={pin.name}
      aria-current={current ? "location" : undefined}
      onClick={() => { onSelect(pin.place.id); }}
    />
  );
}
