import { useEffect, useRef, useState } from "react";
import type { PlaceId, RouteSegment } from "../domain";
import { fitToBox, type Box } from "./map-fit";
import { PinButton, readInsets, type MapPin } from "./map-parts";

/**
 * The trip's places on a plain background, for a browser that cannot draw the map
 * (spec/features/map.md, "Map provider"): pins at their coordinates with a real map's projection,
 * joined in log order, refitted whenever the area changes size. It says why there is no map, as a
 * limit rather than an error.
 */
export function PlainMap({ pins, segments, currentPlace, compact, onSelect }: {
  pins: MapPin[];
  segments: RouteSegment[];
  currentPlace: PlaceId | undefined;
  compact: boolean;
  onSelect: (id: PlaceId) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | undefined>();
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () => { setBox({ width: el.clientWidth, height: el.clientHeight, inset: readInsets(el) }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => { observer.disconnect(); };
  }, []);
  const fitted = box ? fitToBox(pins.map((p) => p.place), box) : [];
  const at = new Map(pins.map((p, i) => [p.place.id, fitted[i]]));
  const route = segments.length > 0 ? [segments[0]?.from, ...segments.map((s) => s.to)] : [];

  return (
    <div ref={area} className={compact ? "map compact" : "map"} aria-label="Map">
      <svg className="route" viewBox={`0 0 ${String(box?.width ?? 0)} ${String(box?.height ?? 0)}`} aria-hidden="true">
        <polyline
          points={route.flatMap((id) => { const q = id && at.get(id); return q ? [`${String(q.x)},${String(q.y)}`] : []; }).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="0.5 6"
        />
      </svg>
      {pins.map((pin) => {
        const point = at.get(pin.place.id);
        if (!point) return null;
        return (
          <PinButton
            key={pin.place.id}
            pin={pin}
            current={pin.place.id === currentPlace}
            dim={currentPlace !== undefined && pin.place.id !== currentPlace}
            style={{ left: `${String(point.x)}px`, top: `${String(point.y)}px` }}
            onSelect={onSelect}
          />
        );
      })}
      <p className="map-note">This browser can't draw the map, so places are shown on a plain background.</p>
    </div>
  );
}
