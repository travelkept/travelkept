import type { Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { insideLoop, loopIsTooSmall, type PlaceId, type ScreenPoint } from "../domain";
import { useWords } from "./language-context";
import type { Spot } from "./map-drawing";

/** About a finger's width: a scribble smaller than this is ignored. */
const MIN_LOOP_SPAN = 24;

/** Drawing around places on the map, offered while logs are chosen. */
export interface LassoOnMap {
  drawing: boolean;
  onToggle: () => void;
  /**
   * Asked as the finger or the mouse goes down, which is when the day being viewed is taken: the
   * line's color, and what to do with the loop once it is let go.
   */
  begin: () => { color: string; finish: (inside: ReadonlySet<PlaceId>, loop: Spot[]) => void };
  /** The loop kept on the map after it caught logs. */
  kept: { loop: readonly Spot[]; color: string } | undefined;
  /** The places ringed as caught. */
  ringed: ReadonlySet<PlaceId>;
}

const pathOf = (points: readonly ScreenPoint[]) => points.map((p, i) => `${i === 0 ? "M" : "L"}${String(p.x)} ${String(p.y)}`).join(" ");

/** The "Draw" button, the surface that takes the finger while drawing, and the kept loop. */
export function LassoLayer({ map, spots, lasso }: { map: MapLibre; spots: ReadonlyMap<PlaceId, Spot>; lasso: LassoOnMap }) {
  const words = useWords();
  // A flight under way would move the map under the line. Pointer and wheel input cannot reach the
  // map while the surface covers it, so only its keys are left to turn off.
  useEffect(() => {
    if (!lasso.drawing) return;
    map.stop();
    map.keyboard.disable();
    return () => { map.keyboard.enable(); };
  }, [map, lasso.drawing]);
  return (
    <>
      {lasso.drawing && <DrawSurface map={map} spots={spots} begin={lasso.begin} />}
      {lasso.kept && <KeptLoop map={map} {...lasso.kept} />}
      <button type="button" className="lasso-button" aria-label={words.choosing.draw} aria-pressed={lasso.drawing} onClick={lasso.onToggle}>
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <ellipse cx="12" cy="9" rx="9" ry="6" />
          <path d="M7 14c-2 1-2 3 0 3s2 3-1 5" />
        </svg>
      </button>
    </>
  );
}

/**
 * Takes the finger or the mouse over the map and draws the line that follows it. It is taken away
 * when drawing stops, which drops a line not yet let go.
 */
function DrawSurface({ map, spots, begin }: { map: MapLibre; spots: ReadonlyMap<PlaceId, Spot>; begin: LassoOnMap["begin"] }) {
  // The pointer drawing; any other, such as a second finger, is ignored.
  const stroke = useRef<{ pointer: number; points: ScreenPoint[] } & ReturnType<LassoOnMap["begin"]>>(undefined);
  const [line, setLine] = useState<{ d: string; color: string }>();
  const pointOf = (e: PointerEvent): ScreenPoint => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const show = () => {
    const s = stroke.current;
    setLine(s && { d: pathOf(s.points), color: s.color });
  };
  const drop = (e: PointerEvent) => {
    if (stroke.current?.pointer !== e.pointerId) return;
    stroke.current = undefined;
    show();
  };
  const release = (e: PointerEvent) => {
    const s = stroke.current;
    if (s?.pointer !== e.pointerId) return;
    drop(e);
    if (loopIsTooSmall(s.points, MIN_LOOP_SPAN)) return;
    const centre = map.getCenter().lng;
    const inside = [...spots].filter(([, [lng, lat]]) => insideLoop(map.project([lng + 360 * Math.round((centre - lng) / 360), lat]), s.points));
    s.finish(new Set(inside.map(([id]) => id)), s.points.map((p) => {
      const { lng, lat } = map.unproject([p.x, p.y]);
      return [lng, lat];
    }));
  };
  return (
    <div
      className="lasso-surface"
      onPointerDown={(e) => {
        if (stroke.current || (e.pointerType === "mouse" && e.button !== 0)) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        stroke.current = { pointer: e.pointerId, points: [pointOf(e)], ...begin() };
        show();
      }}
      onPointerMove={(e) => {
        if (stroke.current?.pointer !== e.pointerId) return;
        stroke.current.points.push(pointOf(e));
        show();
      }}
      onPointerUp={release}
      onPointerCancel={drop}
      onContextMenu={(e) => { e.preventDefault(); }}
    >
      {line && (
        <svg>
          <path className="lasso-line" d={line.d} stroke={line.color} fill={line.color} />
        </svg>
      )}
    </div>
  );
}

/** The loop fixed to the map's ground, under the pins, drawn again as the map moves. */
function KeptLoop({ map, loop, color }: { map: MapLibre; loop: readonly Spot[]; color: string }) {
  const [holder] = useState(() => {
    const el = document.createElement("div");
    el.className = "lasso-kept";
    return el;
  });
  const [, setMoves] = useState(0);
  useEffect(() => {
    map.getCanvas().after(holder);
    const redraw = () => { setMoves((n) => n + 1); };
    map.on("move", redraw);
    map.on("resize", redraw);
    return () => {
      map.off("move", redraw);
      map.off("resize", redraw);
      holder.remove();
    };
  }, [map, holder]);
  return createPortal(
    <svg>
      <path className="lasso-loop" d={`${pathOf(loop.map((spot) => map.project(spot)))} Z`} stroke={color} fill={color} />
    </svg>,
    holder,
  );
}
