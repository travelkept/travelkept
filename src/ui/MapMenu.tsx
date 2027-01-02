import type { Map as MapLibre } from "maplibre-gl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useWords } from "./language-context";
import { longPress, SLOP_PX } from "./long-press";
import { readFloatInsets, type LatLng } from "./map-parts";
import { useMenuSlot } from "./Menu";

/**
 * How soon after a long press opened the menu the browser's own contextmenu for that same press
 * may still arrive, as Android's does, and is taken as the same press rather than a second one.
 */
const SAME_PRESS_MS = 1000;
/** Room kept between the point and the menu, in pixels, so the menu does not hide the point. */
const GAP = 12;
/** Half the menu's height, in pixels: one item and its padding (app.css). */
const MENU_HALF_HEIGHT = 28;

/** Where the menu is open: the point under the pointer, and which side of it the menu is on. */
interface Spot {
  x: number;
  y: number;
  lean: "start" | "end";
  at: LatLng;
}

const onMarker = (target: EventTarget | null) => target instanceof Element && target.closest(".marker") !== null;

/**
 * The map's menu (spec/features/map.md, "Adding a place on the map"): a right-click, or a long
 * press on a touch screen, on the map but not on a marker, opens a small menu at that spot with
 * "Add a place here". It is one of the app's menus (spec/features/trips.md, "Menus"): one open at
 * a time, kept clear of what covers the map, and closed by a choice, a tap outside, Escape, a wheel
 * over it or the map moving; after a choice or Escape, focus returns to the map. A right-drag is
 * not a right-click: it opens nothing.
 * Without `onAddHere` it is not offered at all.
 */
export function MapMenu({ map, onAddHere }: { map: MapLibre | undefined; onAddHere: ((at: LatLng) => void) | undefined }) {
  const words = useWords();
  const { isOpen, open, close } = useMenuSlot(useId());
  const menu = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>();
  const latest = useRef(onAddHere);
  useLayoutEffect(() => { latest.current = onAddHere; });
  const offered = onAddHere !== undefined;

  useEffect(() => {
    if (!map || !offered) {
      close();
      return;
    }
    const container = map.getContainer();
    const gestures = map.getCanvasContainer();
    const openAt = (clientX: number, clientY: number) => {
      const box = container.getBoundingClientRect();
      const [x, y] = [clientX - box.left, clientY - box.top];
      const at = map.unproject([x, y]).wrap();
      // Clear of what covers the map (the title, the trip's buttons, the timeline's edge), as a
      // pin's card keeps inside the map: the insets say where those are at each size.
      const insets = readFloatInsets(container);
      const top = insets.top + MENU_HALF_HEIGHT, bottom = box.height - insets.bottom - MENU_HALF_HEIGHT;
      setSpot({
        x,
        y: Math.max(top, Math.min(y, bottom)),
        lean: x > box.width / 2 ? "end" : "start",
        at: { lat: at.lat, lng: at.lng },
      });
      open(() => menu.current);
    };

    // After a press opened the menu, the finger's lift must not also act as a tap on the map.
    let swallowClick = false;
    let pressedAt = -Infinity;
    const press = longPress((clientX, clientY) => {
      pressedAt = performance.now();
      swallowClick = true;
      openAt(clientX, clientY);
    });
    // A mouse's right button, from going down to coming up. Some systems send the contextmenu as
    // it goes down, others as it comes up; either way the menu opens only for a right-click, never
    // for a right-drag (spec/features/map.md, "Adding a place on the map").
    let right: { x: number; y: number; down: boolean; moved: boolean; pending?: { x: number; y: number } | undefined } | undefined;
    const onDown = (e: PointerEvent) => {
      swallowClick = false;
      if (e.pointerType === "mouse") {
        right = e.button === 2 ? { x: e.clientX, y: e.clientY, down: true, moved: false } : undefined;
        return;
      }
      // A press that starts on a marker is the marker's.
      if (!onMarker(e.target)) press.down(e.pointerId, e.clientX, e.clientY);
    };
    const onWindowMove = (e: PointerEvent) => {
      if (right?.down && Math.hypot(e.clientX - right.x, e.clientY - right.y) > SLOP_PX) right.moved = true;
    };
    const onWindowUp = () => {
      if (!right?.down) return;
      right.down = false;
      if (right.pending && !right.moved) openAt(right.pending.x, right.pending.y);
      right.pending = undefined;
    };
    const onMove = (e: PointerEvent) => { press.move(e.pointerId, e.clientX, e.clientY); };
    const onUp = (e: PointerEvent) => { press.up(e.pointerId); };
    const onContextMenu = (e: MouseEvent) => {
      if (onMarker(e.target)) return;
      // The browser's own menu or callout would cover this one.
      e.preventDefault();
      if (right) {
        if (right.moved) return;
        if (right.down) right.pending = { x: e.clientX, y: e.clientY };
        else openAt(e.clientX, e.clientY);
        return;
      }
      // A touch browser's contextmenu for a press already handled, or for fingers that panned or pinched.
      if (press.spoiled() || performance.now() - pressedAt < SAME_PRESS_MS) return;
      press.cancel();
      swallowClick = true;
      openAt(e.clientX, e.clientY);
    };
    const onClick = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onMapMove = () => {
      press.cancel();
      close();
    };
    const onWheel = () => { press.cancel(); };

    gestures.addEventListener("pointerdown", onDown);
    gestures.addEventListener("pointermove", onMove);
    gestures.addEventListener("pointerup", onUp);
    gestures.addEventListener("pointercancel", onUp);
    gestures.addEventListener("contextmenu", onContextMenu);
    gestures.addEventListener("click", onClick, true);
    window.addEventListener("pointermove", onWindowMove);
    window.addEventListener("pointerup", onWindowUp);
    map.on("movestart", onMapMove);
    map.on("wheel", onWheel);
    return () => {
      press.cancel();
      gestures.removeEventListener("pointerdown", onDown);
      gestures.removeEventListener("pointermove", onMove);
      gestures.removeEventListener("pointerup", onUp);
      gestures.removeEventListener("pointercancel", onUp);
      gestures.removeEventListener("contextmenu", onContextMenu);
      gestures.removeEventListener("click", onClick, true);
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowUp);
      map.off("movestart", onMapMove);
      map.off("wheel", onWheel);
    };
  }, [map, offered, open, close]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      map?.getCanvas().focus();
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [isOpen, map, close]);

  if (!isOpen || !spot) return null;
  return (
    <div
      ref={menu}
      className={`add-menu map-menu ${spot.lean}`}
      // A wheel over the menu is meant for the map under it: the map would move, so the menu closes.
      onWheel={close}
      style={{ left: `${String(spot.lean === "start" ? spot.x + GAP : spot.x - GAP)}px`, top: `${String(spot.y)}px` }}
    >
      <button
        type="button"
        onClick={() => {
          close();
          map?.getCanvas().focus();
          latest.current?.(spot.at);
        }}
      >
        {words.pinCard.addHere}
      </button>
    </div>
  );
}
