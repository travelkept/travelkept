import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { clampZoom, doubleTapZoom, swipeOutcome, type Offset, type Size, type Zoom } from "./viewer-gesture";

const WHOLE: Zoom = { scale: 1, x: 0, y: 0 };
/** A touch that moves less than this far, in pixels, and ends within this long, is a tap. */
const TAP_SLOP = 10;
const TAP_MS = 300;
/** Two taps within this long and this close, in pixels, are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 30;

type Gesture =
  | { kind: "none" }
  | { kind: "one"; id: number; from: Offset; at: number; zoom: Zoom }
  | { kind: "pinch"; ids: [number, number]; distance: number; middle: Offset; zoom: Zoom };

/** Where a pointer is, relative to the centre of `box`. */
const centred = (e: { clientX: number; clientY: number }, box: DOMRect): Offset => ({ x: e.clientX - (box.left + box.width / 2), y: e.clientY - (box.top + box.height / 2) });

/**
 * The phone's touch gestures on the viewer's stage (spec/features/timeline.md, "Layout", "On a
 * phone"): pinch and double-tap zoom, one finger moving a zoomed photo, and swipes between photos
 * or down to close. Only touch pointers are read, so a mouse on a narrow window does none of this.
 * The photo is moved by `--zoom-*` on the stage, which the stylesheet turns into its transform.
 * Moving to another photo shows it whole.
 */
export function useViewerTouch({ enabled, index, last, onShow, onClose }: { enabled: boolean; index: number; last: number; onShow: (i: number) => void; onClose: () => void }) {
  const [kept, setKept] = useState({ index, zoom: WHOLE });
  const zoom = kept.index === index ? kept.zoom : WHOLE;
  const setZoom = (z: Zoom) => { setKept({ index, zoom: z }); };
  // How far a swipe has moved the photo, and whether it is springing back.
  const [swipe, setSwipe] = useState<Offset>({ x: 0, y: 0 });
  const [spring, setSpring] = useState(false);
  const fingers = useRef(new Map<number, Offset>());
  const gesture = useRef<Gesture>({ kind: "none" });
  const lastTap = useRef<{ at: number; where: Offset } | undefined>(undefined);

  const sizes = (stage: HTMLElement): { box: DOMRect; photo: Size } => {
    const photo = stage.querySelector<HTMLElement>(".large-photo");
    return { box: stage.getBoundingClientRect(), photo: { width: photo?.offsetWidth ?? 0, height: photo?.offsetHeight ?? 0 } };
  };

  const down = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || e.pointerType !== "touch") return;
    const { box } = sizes(e.currentTarget);
    fingers.current.set(e.pointerId, centred(e, box));
    setSpring(false);
    setSwipe({ x: 0, y: 0 });
    const [a, b] = [...fingers.current];
    if (a && b) {
      const [[ida, pa], [idb, pb]] = [a, b];
      gesture.current = { kind: "pinch", ids: [ida, idb], distance: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)), middle: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }, zoom };
    } else if (fingers.current.size === 1) {
      gesture.current = { kind: "one", id: e.pointerId, from: centred(e, box), at: e.timeStamp, zoom };
    }
  };

  const move = (e: PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!enabled || e.pointerType !== "touch" || !fingers.current.has(e.pointerId)) return;
    const { box, photo } = sizes(e.currentTarget);
    const here = centred(e, box);
    fingers.current.set(e.pointerId, here);
    if (g.kind === "one" && g.id === e.pointerId) {
      const [dx, dy] = [here.x - g.from.x, here.y - g.from.y];
      // Zoomed in, a finger moves the photo; whole, it drags the photo towards a swipe's outcome.
      if (g.zoom.scale > 1) setZoom(clampZoom({ ...g.zoom, x: g.zoom.x + dx, y: g.zoom.y + dy }, photo, box));
      else setSwipe({ x: dx, y: dy });
    } else if (g.kind === "pinch") {
      const [a, b] = [fingers.current.get(g.ids[0]), fingers.current.get(g.ids[1])];
      if (!a || !b) return;
      const scale = clampZoom({ scale: (g.zoom.scale * Math.hypot(a.x - b.x, a.y - b.y)) / g.distance, x: 0, y: 0 }, photo, box).scale;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // The point of the photo that was between the fingers stays between them.
      const held = { x: (g.middle.x - g.zoom.x) / g.zoom.scale, y: (g.middle.y - g.zoom.y) / g.zoom.scale };
      setZoom(clampZoom({ scale, x: middle.x - held.x * scale, y: middle.y - held.y * scale }, photo, box));
    }
  };

  const up = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || e.pointerType !== "touch" || !fingers.current.has(e.pointerId)) return;
    const g = gesture.current;
    const { box } = sizes(e.currentTarget);
    const here = centred(e, box);
    fingers.current.delete(e.pointerId);
    // After a pinch the finger left down does nothing until it is lifted too.
    if (g.kind !== "one" || g.id !== e.pointerId) {
      if (g.kind === "pinch" || fingers.current.size === 0) gesture.current = { kind: "none" };
      return;
    }
    gesture.current = { kind: "none" };
    const [dx, dy] = [here.x - g.from.x, here.y - g.from.y];
    const ms = Math.max(1, e.timeStamp - g.at);
    if (e.type === "pointercancel") {
      setSwipe({ x: 0, y: 0 });
      return;
    }
    if (Math.hypot(dx, dy) < TAP_SLOP && ms < TAP_MS) {
      setSwipe({ x: 0, y: 0 });
      const before = lastTap.current;
      if (before && e.timeStamp - before.at < DOUBLE_TAP_MS && Math.hypot(here.x - before.where.x, here.y - before.where.y) < DOUBLE_TAP_SLOP) {
        lastTap.current = undefined;
        const { photo } = sizes(e.currentTarget);
        setZoom(clampZoom(doubleTapZoom(g.zoom, here), photo, box));
      } else {
        lastTap.current = { at: e.timeStamp, where: here };
      }
      return;
    }
    lastTap.current = undefined;
    // Zoomed in, a finger has moved the photo and that is all.
    if (g.zoom.scale > 1) return;
    const outcome = swipeOutcome(dx, dy, ms);
    setSwipe({ x: 0, y: 0 });
    if (outcome === "next" && index < last) onShow(index + 1);
    else if (outcome === "previous" && index > 0) onShow(index - 1);
    else if (outcome === "close") onClose();
    // Anything else, including a swipe past the first or last photo, springs back.
    else setSpring(true);
  };

  const stageProps = {
    onPointerDown: down,
    onPointerMove: move,
    onPointerUp: up,
    onPointerCancel: up,
    "data-zoomed": zoom.scale > 1 ? "true" : undefined,
    "data-spring": spring ? "true" : undefined,
    style: { "--zoom-x": `${String(zoom.x + swipe.x)}px`, "--zoom-y": `${String(zoom.y + swipe.y)}px`, "--zoom-scale": String(zoom.scale) } as CSSProperties,
  };
  return enabled ? stageProps : {};
}
