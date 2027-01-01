/**
 * The maps behind a shared trip route (spec/features/sharing.md, "Trip route"): the base map of
 * each part, drawn off screen with the same style and labels as the trip's map, and kept as a
 * picture for the painter.
 */
import { Map as MapLibre, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { MAP_PIXEL_RATIO, type PartMapView, type ShareBox } from "../domain";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { ShareMapSetup } from "./share-context";
import { currentWords } from "./current-words";

setWorkerUrl(workerUrl);

const NOTES = {
  offline: "Map not available offline: a drawn background is used",
  noWebGL: "This browser can't draw the map: a drawn background is used",
  failed: "Map couldn't load: a drawn background is used",
};

interface PartToDraw {
  box: ShareBox;
  map: PartMapView;
}

/** What one drawn map depends on, so it is drawn once and used again. */
export const viewKey = (box: ShareBox, { center, zoom }: PartMapView): string => JSON.stringify([box.width, box.height, center.lat, center.lng, zoom]);

/** A base map's credit, which its service gives as HTML, as the words an image can hold. */
export const plainCredit = (attribution: string): string => attribution.replace(/<[^>]*>/g, "").replaceAll("&copy;", "©");

/**
 * Draws the parts' maps, one after another on one map, so only one WebGL context is used. Rejects
 * when the style fails, when anything fails offline, or when they are not all drawn in time. A
 * piece of data failing online leaves that piece plain and is passed to `onDataError`.
 */
async function drawPartMaps(parts: readonly PartToDraw[], { base, names, isOnline, waitMs }: ShareMapSetup, signal: AbortSignal, onDataError: (error: unknown) => void): Promise<HTMLCanvasElement[]> {
  const container = document.createElement("div");
  container.setAttribute("aria-hidden", "true");
  // Laid out, so the map has a size, but far off screen.
  Object.assign(container.style, { position: "fixed", top: "0", left: "-10000px" });
  let map: MapLibre | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = () => {};
  const failed = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error(`The map was not drawn within ${String(waitMs / 1000)} seconds`)); }, waitMs);
    stopped = () => { reject(new Error("The map is no longer wanted")); };
    signal.addEventListener("abort", stopped);
  });
  const size = ({ box }: PartToDraw) => {
    container.style.width = `${String(Math.round(box.width / MAP_PIXEL_RATIO))}px`;
    container.style.height = `${String(Math.round(box.height / MAP_PIXEL_RATIO))}px`;
  };
  const draw = async () => {
    const style = await base.style();
    const [first] = parts;
    if (signal.aborted || !first) return [];
    size(first);
    document.body.append(container);
    const m = new MapLibre({
      container,
      interactive: false,
      attributionControl: false,
      pixelRatio: MAP_PIXEL_RATIO,
      fadeDuration: 0,
      // Kept after each frame, so it can be copied.
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    map = m;
    let styleLoaded = false;
    const broken = new Promise<never>((_, reject) => {
      m.on("style.load", () => { styleLoaded = true; });
      m.on("error", (e) => {
        if (styleLoaded && isOnline()) onDataError(e.error);
        else reject(e.error instanceof Error ? e.error : new Error(e.error.message));
      });
    });
    m.setStyle(style, { transformStyle: (_: StyleSpecification | undefined, next: StyleSpecification) => base.withLabels(next, names) });
    const drawn: HTMLCanvasElement[] = [];
    for (const part of parts) {
      size(part);
      m.resize();
      m.jumpTo({ center: [part.map.center.lng, part.map.center.lat], zoom: part.map.zoom });
      const idle = new Promise<void>((resolve) => { void m.once("idle", () => { resolve(); }); });
      m.triggerRepaint();
      await Promise.race([idle, broken, failed]);
      const source = m.getCanvas();
      const copy = document.createElement("canvas");
      copy.width = source.width;
      copy.height = source.height;
      const context = copy.getContext("2d");
      if (!context) throw new Error("This browser cannot draw the image");
      context.drawImage(source, 0, 0);
      drawn.push(copy);
    }
    return drawn;
  };
  try {
    return await Promise.race([draw(), failed]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stopped);
    map?.remove();
    container.remove();
  }
}

export interface ShareMaps {
  /** The maps drawn so far, by `viewKey`. */
  drawn: ReadonlyMap<string, HTMLCanvasElement>;
  /** Why there is no map, once there is none. */
  note: string | undefined;
  /** Starts drawing the parts' maps, until the returned function is called. */
  draw: (parts: readonly PartToDraw[]) => () => void;
}

/**
 * The share dialog's maps. Once one could not be drawn there are none for as long as the dialog is
 * open.
 */
export function useShareMaps(setup: ShareMapSetup, onError: (report: ErrorReport) => void): ShareMaps {
  const [drawn, setDrawn] = useState<ReadonlyMap<string, HTMLCanvasElement>>(new Map());
  const [note, setNote] = useState(setup.canDraw ? undefined : NOTES.noWebGL);
  const report = useRef(onError);
  useLayoutEffect(() => { report.current = onError; });
  const dataReported = useRef(false);
  const draw = useCallback((parts: readonly PartToDraw[]) => {
    const stop = new AbortController();
    const onDataError = (error: unknown) => {
      if (stop.signal.aborted || dataReported.current) return;
      dataReported.current = true;
      report.current(errorReport(currentWords().errors.loadMapData, error));
    };
    // Offline nothing is asked for: what the trip's map kept rarely covers these views.
    const maps = setup.isOnline() ? drawPartMaps(parts, setup, stop.signal, onDataError) : Promise.reject(new Error("Offline"));
    maps.then(
      (canvases) => {
        if (stop.signal.aborted) return;
        setDrawn((before) => new Map([...before, ...parts.flatMap(({ box, map }, i) => {
          const canvas = canvases[i];
          return canvas ? [[viewKey(box, map), canvas] as const] : [];
        })]));
      },
      (error: unknown) => {
        if (stop.signal.aborted) return;
        if (!setup.isOnline()) {
          setNote(NOTES.offline);
          return;
        }
        setNote(NOTES.failed);
        report.current(errorReport(currentWords().errors.loadMap, error));
      },
    );
    return () => { stop.abort(); };
  }, [setup]);
  return { drawn, note, draw };
}
