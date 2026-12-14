// The arithmetic of the phone's photo viewer and sheet gestures (spec/features/timeline.md,
// "Layout", "On a phone"), kept apart from the pointer handling so it can be checked on its own.

export interface Zoom {
  /** 1 shows the whole photo. */
  scale: number;
  /** Where the photo's centre sits relative to the stage's centre, in screen pixels. */
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Offset {
  x: number;
  y: number;
}

/** "Pinching zooms the photo in, up to four times." */
const MAX_ZOOM = 4;
/** "Double-tapping zooms in where it was tapped": far enough to read, short of the pinch's limit. */
const DOUBLE_TAP_ZOOM = 2.5;
/** A swipe this far, in pixels, moves on or closes, however slowly it was made. */
const SWIPE_SIDEWAYS = 60;
const SWIPE_DOWN = 100;
/**
 * A shorter move still counts when it is a flick: at least this far, at least this fast (pixels
 * per millisecond, about Android's lowest fling speed). It is read over the whole move, so a
 * slow drag that ends short of the distances above is not taken for one.
 */
const FLICK_DISTANCE = 40;
const FLICK_SPEED = 0.1;
/** "Let go past a quarter of the sheet's height." */
const SHEET_FRACTION = 4;

/**
 * The zoom kept within what the photo can show: from the whole photo to four times, and moved no
 * further than puts the photo's edge at the stage's edge. A photo shown whole is centred.
 * `photo` is the photo's size at scale 1.
 */
export function clampZoom(zoom: Zoom, photo: Size, stage: Size): Zoom {
  const scale = Math.min(MAX_ZOOM, Math.max(1, zoom.scale));
  if (scale === 1) return { scale, x: 0, y: 0 };
  const reach = (side: number, stageSide: number) => Math.max(0, (side * scale - stageSide) / 2);
  const [rx, ry] = [reach(photo.width, stage.width), reach(photo.height, stage.height)];
  return { scale, x: Math.max(-rx, Math.min(rx, zoom.x)), y: Math.max(-ry, Math.min(ry, zoom.y)) };
}

/**
 * What a double tap does: zooms in keeping `at` (relative to the stage's centre) under the finger,
 * or, when already zoomed in, shows the whole photo. The caller clamps the result.
 */
export function doubleTapZoom(zoom: Zoom, at: Offset): Zoom {
  if (zoom.scale > 1) return { scale: 1, x: 0, y: 0 };
  const grow = DOUBLE_TAP_ZOOM / zoom.scale;
  return { scale: DOUBLE_TAP_ZOOM, x: at.x - (at.x - zoom.x) * grow, y: at.y - (at.y - zoom.y) * grow };
}

export type SwipeOutcome = "next" | "previous" | "close" | "none";

/**
 * What a one-finger swipe over a photo shown whole does, from how far it moved and how long it took:
 * a mostly sideways one moves to the next or previous photo, a mostly downward one closes, and
 * anything else, or anything short and slow, springs back.
 */
export function swipeOutcome(dx: number, dy: number, ms: number): SwipeOutcome {
  const across = Math.abs(dx);
  if (dy > 0 && dy > across) return dy >= SWIPE_DOWN || (dy >= FLICK_DISTANCE && dy / ms >= FLICK_SPEED) ? "close" : "none";
  if (across < Math.abs(dy)) return "none";
  if (across >= SWIPE_SIDEWAYS || (across >= FLICK_DISTANCE && across / ms >= FLICK_SPEED)) return dx < 0 ? "next" : "previous";
  return "none";
}

/** Whether the sheet, let go after being dragged down `dy` pixels in `ms`, closes or springs back. */
export function sheetDragOutcome(dy: number, ms: number, sheetHeight: number): "close" | "stay" {
  return dy >= sheetHeight / SHEET_FRACTION || (dy >= FLICK_DISTANCE && dy / ms >= FLICK_SPEED) ? "close" : "stay";
}
