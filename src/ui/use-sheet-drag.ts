import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { sheetDragOutcome } from "./viewer-gesture";

/** A touch moves this far, in pixels, before it is read as a drag or a scroll. */
const SLOP = 8;
/** How long a click is swallowed after a drag, so letting go over the photo does not open it. */
const CLICK_AFTER_DRAG_MS = 400;
const SPRING_MS = 200;

/**
 * Dragging a phone's sheet down to close it (spec/features/timeline.md, "Layout", "On a phone"):
 * from its handle at any time, and from its content when that is scrolled to the top and the drag
 * starts downward, otherwise the content scrolls. The sheet follows the finger; let go, it closes
 * or springs back by `sheetDragOutcome`. Not while `enabled` is false: "does not close by
 * dragging" while its edit form is open.
 *
 * Native listeners, since a drag must stop the browser scrolling and React's touch listeners are
 * passive, which cannot.
 */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, enabled: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });

  useEffect(() => {
    const el = sheet.current;
    if (!el || !enabled) return;
    let touch: { x: number; y: number; at: number; fromHandle: boolean; scrolled: boolean } | undefined;
    let dragging = false;
    let moved = 0;
    let swallowUntil = 0;

    const springBack = () => {
      el.style.transition = `transform ${String(SPRING_MS)}ms ease-out`;
      el.style.transform = "";
      window.setTimeout(() => { el.style.transition = ""; }, SPRING_MS);
    };

    const start = (e: TouchEvent) => {
      const first = e.touches[0];
      touch = e.touches.length === 1 && first ? {
        x: first.clientX,
        y: first.clientY,
        at: e.timeStamp,
        fromHandle: e.target instanceof Element && e.target.closest(".sheet-handle") !== null,
        scrolled: (el.querySelector(".sheet-body")?.scrollTop ?? 0) > 0,
      } : undefined;
      dragging = false;
      moved = 0;
      el.style.transition = "";
    };

    const move = (e: TouchEvent) => {
      const first = e.touches[0];
      if (!touch || !first) return;
      const [dx, dy] = [first.clientX - touch.x, first.clientY - touch.y];
      if (!dragging) {
        if (Math.hypot(dx, dy) < SLOP) return;
        // The content drags the sheet only from its top and downward; anything else is a scroll.
        if (!touch.fromHandle && (touch.scrolled || dy <= 0 || Math.abs(dx) > Math.abs(dy))) {
          touch = undefined;
          return;
        }
        dragging = true;
      }
      if (e.cancelable) e.preventDefault();
      moved = Math.max(0, dy);
      el.style.transform = `translateY(${String(moved)}px)`;
    };

    const end = (e: TouchEvent) => {
      if (!touch || !dragging) return;
      const at = touch.at;
      touch = undefined;
      dragging = false;
      swallowUntil = performance.now() + CLICK_AFTER_DRAG_MS;
      if (e.type === "touchend" && sheetDragOutcome(moved, Math.max(1, e.timeStamp - at), el.offsetHeight) === "close") close.current();
      else springBack();
    };

    const swallowClick = (e: MouseEvent) => {
      if (performance.now() >= swallowUntil) return;
      e.preventDefault();
      e.stopPropagation();
    };

    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("click", swallowClick, true);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("click", swallowClick, true);
      el.style.transform = "";
    };
  }, [sheet, enabled]);
}
