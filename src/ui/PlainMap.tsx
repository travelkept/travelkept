import { useEffect, useRef, useState } from "react";
import type { PlaceId, RouteSegment } from "../domain";
import type { CardSize } from "../storage";
import { useWords } from "./language-context";
import { clearOfCorners, fitToBox, type Box } from "./map-fit";
import { cornersOf, insetsClearOf, PinButton, PreviewMark, readInsets, type MapPin, type Preview } from "./map-parts";
import { MapEmpty } from "./MapEmpty";

/**
 * The trip's places on a plain background, for a browser that cannot draw the map
 * (spec/features/map.md, "Map provider"): pins at their coordinates with a real map's projection,
 * joined in log order, refitted whenever the area changes size. It says why there is no map, as a
 * limit rather than an error.
 */
export function PlainMap({ pins, cardSize, space, segments, currentPlace, compact, onSelect, preview, empty }: {
  pins: MapPin[];
  /** The phone's card size: the space the cards leave changes with it. */
  cardSize: CardSize;
  /** What the map keeps clear at the top and bottom, as measured; a change fits the places again. */
  space: string;
  segments: RouteSegment[];
  currentPlace: PlaceId | undefined;
  compact: boolean;
  onSelect: (id: PlaceId) => void;
  /** A place being added, fitted in view with the places, clear of the panel over the map. */
  preview?: Preview | undefined;
  /** The trip has no logs, so the map says where its places will appear. */
  empty?: boolean | undefined;
}) {
  const words = useWords();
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
  }, [cardSize, space]);
  const el = area.current;
  const fitBox = box && preview && el ? { ...box, inset: insetsClearOf(el, box.inset, preview.clearOf) } : box;
  const points = [...pins.map((p) => p.place), ...(preview ? [preview] : [])];
  const clear = fitBox && el ? { ...fitBox, inset: clearOfCorners(fitBox, cornersOf(el), (inset) => fitToBox(points, { ...fitBox, inset })) } : fitBox;
  const fitted = clear ? fitToBox(points, clear) : [];
  const previewAt = preview ? fitted[pins.length] : undefined;
  const at = new Map(pins.map((p, i) => [p.place.id, fitted[i]]));
  const route = segments.length > 0 ? [segments[0]?.from, ...segments.map((s) => s.to)] : [];

  return (
    <div ref={area} className={compact ? "map compact" : "map"} aria-label={words.map.label}>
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
            style={{ left: `${String(point.x)}px`, top: `${String(point.y)}px` }}
            onSelect={onSelect}
          />
        );
      })}
      {previewAt && <PreviewMark style={{ left: `${String(previewAt.x)}px`, top: `${String(previewAt.y)}px` }} />}
      <p className="map-note">{words.map.plain}</p>
      {empty && <MapEmpty />}
    </div>
  );
}
