/**
 * Sharing a trip as an image (spec/features/sharing.md, "Sharing as an image"): the trip screen's
 * Share button and its two steps, choosing what to share and then the layout. A sheet from the
 * bottom on a phone and a box in the middle on a desktop, as the app's other dialogs are. Offered
 * in read-only views too, since an image saves nothing to the trip.
 */
import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  canTickPhoto, collageCounts, defaultLayout, defaultShareOptions, knownCities, layoutFits, noSelection, placesToLookUpCity, selectAllToShare, shareCounts, shareImageModel, sharePickList, timeline, toggleShareLog, toggleSharePhoto, unknownCityCount,
  type LayoutFit, type LogId, type PhotoId, type PlaceCity, type PlaceId, type ShareLayoutKind, type ShareOptions, type ShareSelection, type ShareTrip,
} from "../domain";
import { canCopyImage, canShareImages, copyImage, shareImage } from "../platform";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { formatDate, formatTime, plural, tripFileName } from "./format";
import { titleOf } from "./log-parts";
import { ShareContext, type ShareSetup } from "./share-context";
import { canvasBlob, loadImage, paintShareImage } from "./share-paint";
import { usePreferredPhotos } from "./preferred-photos";
import { Dialog } from "./TripDialogs";
import type { TripView } from "./TripScreen";

interface ShareProps {
  trip: TripView;
  /** Keeps a city found with its place; absent where nothing is saved, so it lasts as long as the dialog. */
  onCity?: (placeId: PlaceId, city: PlaceCity) => void;
  onError: (report: ErrorReport) => void;
}

/** How far sharing has got, undefined while it is closed. The trip page holds it, for the back button. */
export interface Sharing {
  /** Step 2, once on it. */
  step?: Step2 | undefined;
}

/** The steps of the back button that sharing holds: the dialog, and step 2 over step 1. */
export const sharingLayers = (sharing: Sharing | undefined): ("share" | "share-layout")[] => (!sharing ? [] : sharing.step ? ["share", "share-layout"] : ["share"]);

export function ShareButton({ sharing, onSharing, ...props }: ShareProps & { sharing: Sharing | undefined; onSharing: (sharing: Sharing | undefined) => void }) {
  const setup = useContext(ShareContext);
  // An empty trip has nothing to choose from.
  if (!setup || props.trip.logs.length === 0) return null;
  return (
    <>
      <button type="button" className="share-button" aria-label="Share" onClick={() => { onSharing({}); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4l4 4M6 11H5v9h14v-9h-1" /></svg>
      </button>
      {sharing && createPortal(<ShareDialog {...props} setup={setup} step2={sharing.step} onStep={(step) => { onSharing({ step }); }} onClose={() => { onSharing(undefined); }} />, document.body)}
    </>
  );
}

const LAYOUT_NAMES: Record<ShareLayoutKind, string> = { postcard: "Postcard", route: "Trip route", collage: "Collage" };
const LAYOUTS: readonly ShareLayoutKind[] = ["postcard", "route", "collage"];

function reason(fit: LayoutFit): string | undefined {
  if (fit.fits) return undefined;
  if (fit.why === "cities") return "Needs logs in 2 different cities";
  return fit.need === 1 ? "Needs a photo" : `Needs ${String(fit.need)} photos`;
}

/** What step 2 decided as it was entered, and keeps until it is entered again. */
interface Step2 {
  fits: Record<ShareLayoutKind, LayoutFit>;
  layout: ShareLayoutKind;
}

/** The cities of the ticked logs' places: those the trip has, and those looked up while the dialog is open. */
function useCities(trip: ShareTrip, setup: ShareSetup, onCity: ShareProps["onCity"]) {
  const [found, setFound] = useState<ReadonlyMap<PlaceId, string>>(new Map());
  const [pending, setPending] = useState(0);
  const asked = useRef(new Set<PlaceId>());
  const stop = useRef(new AbortController());
  useEffect(() => {
    // A development build mounts, unmounts and mounts again.
    if (stop.current.signal.aborted) stop.current = new AbortController();
    const controller = stop.current;
    return () => { controller.abort(); };
  }, []);
  const known = useMemo(() => new Map([...knownCities(trip.places), ...found]), [trip.places, found]);
  const lookUp = (selection: ShareSelection) => {
    for (const { id, lat, lng } of placesToLookUpCity(trip, selection, known)) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      setPending((n) => n + 1);
      setup.cityLookup.cityAt({ lat, lng }, { names: setup.names }, stop.current.signal).then(
        (name) => {
          setPending((n) => n - 1);
          if (name === undefined) return;
          setFound((f) => new Map(f).set(id, name));
          onCity?.(id, { name, lat, lng });
        },
        // Nothing to report: the options say for how many places the city is not known.
        () => { setPending((n) => n - 1); },
      );
    }
  };
  return { known, pending, lookUp };
}

function ShareDialog({ trip: view, onCity, onError, setup, step2, onStep, onClose }: ShareProps & {
  setup: ShareSetup;
  step2: Step2 | undefined;
  onStep: (step: Step2 | undefined) => void;
  onClose: () => void;
}) {
  const { trip } = useMemo(() => sharePickList({
    name: view.name,
    places: view.places,
    logs: view.logs,
    groups: view.groups,
    photos: Object.entries(view.photos).flatMap(([logId, shown]) => (shown ?? []).map((p) => ({ id: p.id, logId: logId as LogId, time: p.time, onDevice: p.url !== undefined || p.loading }))),
  }), [view]);
  const urls = useMemo(() => new Map(Object.values(view.photos).flatMap((shown) => (shown ?? []).flatMap((p) => (p.url === undefined ? [] : [[p.id, p.url] as const])))), [view]);
  const [selection, setSelection] = useState<ShareSelection>(noSelection);
  const [options, setOptions] = useState<ShareOptions>(defaultShareOptions);
  // Photos still being read come first while the dialog is open (timeline.md, "Photos at both sizes").
  usePreferredPhotos(step2 ? "" : "share", () => trip.photos.map((p) => p.id));
  const { known, pending, lookUp } = useCities(trip, setup, onCity);
  const select = (next: ShareSelection) => {
    setSelection(next);
    lookUp(next);
  };

  if (step2) {
    return (
      <LayoutStep
        trip={trip}
        urls={urls}
        selection={selection}
        known={known}
        pending={pending}
        step={step2}
        options={options}
        setup={setup}
        onStep={onStep}
        onOptions={(changed) => { setOptions({ ...options, ...changed }); }}
        onError={onError}
        onClose={onClose}
      />
    );
  }

  const counts = shareCounts(trip, selection);
  const layout = defaultLayout(trip, selection, known);
  const next = () => {
    if (layout) onStep({ fits: layoutFits(trip, selection, known), layout });
  };
  return (
    <Dialog
      title="Choose what to share"
      className="share-dialog"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>Close</button>
          <button type="button" className="primary" disabled={!layout} onClick={next}>Next</button>
        </>
      }
    >
      <div className="share-tools">
        <span aria-live="polite">{`${String(counts.logs)} ${plural(counts.logs, "log", "logs")} · ${String(counts.photos)} ${plural(counts.photos, "photo", "photos")}`}</span>
        <button type="button" className="link-button" onClick={() => { select(selectAllToShare(trip)); }}>Select all</button>
        <button type="button" className="link-button" onClick={() => { setSelection(noSelection); }}>Clear</button>
      </div>
      <PickList trip={trip} urls={urls} selection={selection} onSelect={select} />
      {counts.logs > 0 && !layout && <p className="share-note">No layout fits what is ticked. A postcard needs a photo, and a trip route needs logs in 2 different cities.</p>}
    </Dialog>
  );
}

function PickList({ trip, urls, selection, onSelect }: { trip: ShareTrip; urls: ReadonlyMap<PhotoId, string>; selection: ShareSelection; onSelect: (next: ShareSelection) => void }) {
  const days = useMemo(() => timeline(trip.logs), [trip.logs]);
  const places = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  return (
    <div className="share-scroll">
      {days.map((day) => (
        <section key={day.number} className="share-day">
          <h3>{`Day ${String(day.number)} ${formatDate(day.date)}`}</h3>
          {day.entries.map(({ log }) => {
            const title = titleOf(log, log.placeId === undefined ? undefined : places.get(log.placeId));
            const photos = trip.photos.filter((p) => p.logId === log.id);
            return (
              <div key={log.id} className="share-log">
                <label className="share-log-row">
                  <input type="checkbox" aria-label={title} checked={selection.logs.has(log.id)} onChange={() => { onSelect(toggleShareLog(trip, selection, log.id)); }} />
                  <span className="share-log-title">{title}</span>
                  <span className="share-log-time">{formatTime(log)}</span>
                </label>
                {photos.length > 0 && (
                  <div className="share-photos">
                    {photos.map((photo, i) => {
                      const url = urls.get(photo.id);
                      // Still being read: a plain tile, as on the cards, that can be ticked.
                      const missing = url === undefined && !photo.onDevice;
                      return (
                        <label key={photo.id} className={missing ? "share-photo missing" : url === undefined ? "share-photo loading" : "share-photo"}>
                          <input
                            type="checkbox"
                            aria-label={`Photo ${String(i + 1)} of ${title}`}
                            checked={selection.photos.has(photo.id)}
                            disabled={!canTickPhoto(trip, photo.id)}
                            onChange={() => { onSelect(toggleSharePhoto(trip, selection, photo.id)); }}
                          />
                          {missing ? <span>Not on this device</span> : url !== undefined && <img src={url} alt="" />}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** One choice of a few, as a row of radio buttons. */
function Choices<T extends string | number>({ legend, value, choices, onChoose }: {
  legend: string;
  value: T;
  choices: readonly { value: T; label: string; unfit?: string | undefined }[];
  onChoose: (value: T) => void;
}) {
  const id = useId();
  return (
    <fieldset className="share-choices">
      <legend>{legend}</legend>
      {choices.map((c) => (
        <span key={c.value} className="share-choice">
          <label>
            <input type="radio" name={id} checked={c.value === value} disabled={c.unfit !== undefined} aria-describedby={c.unfit === undefined ? undefined : `${id}-${String(c.value)}`} onChange={() => { onChoose(c.value); }} />
            {c.label}
          </label>
          {c.unfit !== undefined && <span id={`${id}-${String(c.value)}`} className="share-unfit">{c.unfit}</span>}
        </span>
      ))}
    </fieldset>
  );
}

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <label className="share-toggle">
    <input type="checkbox" checked={checked} onChange={(e) => { onChange(e.target.checked); }} />
    {label}
  </label>
);

/** How long the copy button says "Copied". */
const COPIED_MS = 3000;

interface Built {
  model: ReturnType<typeof shareImageModel>;
  jpeg: Blob;
  /** Kept to make the PNG only when Copy image is tapped. */
  canvas: HTMLCanvasElement;
}

function LayoutStep({ trip, urls, selection, known, pending, step, options, setup, onStep, onOptions, onError, onClose }: {
  trip: ShareTrip;
  urls: ReadonlyMap<PhotoId, string>;
  selection: ShareSelection;
  known: ReadonlyMap<PlaceId, string>;
  pending: number;
  step: Step2;
  options: ShareOptions;
  setup: ShareSetup;
  onStep: (step: Step2 | undefined) => void;
  onOptions: (changed: Partial<ShareOptions>) => void;
  onError: (report: ErrorReport) => void;
  onClose: () => void;
}) {
  const { fits, layout } = step;
  const model = useMemo(() => shareImageModel(trip, selection, layout, options, known), [trip, selection, layout, options, known]);
  const preview = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<string, Promise<HTMLImageElement>>());
  // The files are made before any tap, since a share sheet opens only straight from one.
  const [built, setBuilt] = useState<Built>();
  // The image's photos come first; it is drawn once all of them are read.
  const needed = model.photos.map((p) => p.id);
  usePreferredPhotos(needed.join(" "), () => needed);
  const waiting = needed.some((id) => !urls.has(id));
  useEffect(() => {
    if (waiting) return;
    let superseded = false;
    const build = async () => {
      const loaded = await Promise.all(model.photos.map(async ({ id }) => {
        const url = urls.get(id) ?? "";
        const image = images.current.get(url) ?? loadImage(url);
        images.current.set(url, image);
        return [id, await image] as const;
      }));
      const canvas = document.createElement("canvas");
      paintShareImage(canvas, model, layout, new Map(loaded));
      const shown = preview.current;
      if (superseded || !shown) return;
      shown.width = canvas.width;
      shown.height = canvas.height;
      shown.getContext("2d")?.drawImage(canvas, 0, 0);
      setup.onPreview?.(model);
      // The preview shows first; the JPEG follows, and the buttons wait for it.
      const jpeg = await canvasBlob(canvas, "image/jpeg");
      setBuilt({ model, jpeg, canvas });
    };
    build().catch((e: unknown) => {
      if (!superseded) onError(errorReport("Couldn't draw the image", e));
    });
    return () => { superseded = true; };
  }, [model, layout, urls, setup, waiting]);

  // The image last copied, said on the button for a few seconds.
  const [copied, setCopied] = useState<Built>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => { setCopied(undefined); }, COPIED_MS);
    return () => { clearTimeout(timer); };
  }, [copied]);

  const ready = built?.model === model ? built : undefined;
  const fileName = tripFileName(trip.name, timeline(trip.logs)[0]?.date, "jpg");
  const failed = (what: string) => (e: unknown) => { onError(errorReport(what, e)); };
  const shares = canShareImages();
  const counts = collageCounts(trip, selection);
  const unknown = unknownCityCount(trip, selection, known);
  const shareCount = shareCounts(trip, selection);
  // A collage writes no place, time or title, so it offers none of them.
  const captioned = layout === "collage";

  let send: ReactNode;
  if (shares) {
    send = <button type="button" className="primary" disabled={!ready} onClick={() => { if (ready) shareImage(new File([ready.jpeg], fileName, { type: "image/jpeg" })).catch(failed("Couldn't share the image")); }}>Share</button>;
  } else {
    send = <button type="button" className="primary" disabled={!ready} onClick={() => { if (ready) setup.saveDownload(fileName, ready.jpeg).catch(failed("Couldn't save the image")); }}>Download</button>;
  }

  return (
    <Dialog
      title="Layout"
      className="share-dialog share-layout"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={() => { onStep(undefined); }}>Back</button>
          <button type="button" className="secondary" onClick={onClose}>Close</button>
          {canCopyImage() && (
            <button type="button" className="secondary" disabled={!ready} onClick={() => { if (ready) copyImage(canvasBlob(ready.canvas, "image/png")).then(() => { setCopied(ready); }, failed("Couldn't copy the image")); }}>
              <span aria-live="polite">{ready && copied === ready ? "Copied" : "Copy image"}</span>
            </button>
          )}
          {send}
        </>
      }
    >
      <div className="share-body">
        <canvas ref={preview} className="share-preview" role="img" aria-label="Preview" />
        <div className="share-scroll">
          {waiting && <p className="share-note">Loading photos…</p>}
          <Choices
            legend="Layout"
            value={layout}
            choices={LAYOUTS.map((kind) => ({ value: kind, label: LAYOUT_NAMES[kind], unfit: reason(fits[kind]) }))}
            onChoose={(kind) => { onStep({ fits, layout: kind }); }}
          />
          {layout === "collage" && (
            <>
              <Choices legend="Photos" value={counts.filter((n) => n <= options.collageCount).at(-1) ?? options.collageCount} choices={counts.map((n) => ({ value: n, label: String(n) }))} onChoose={(collageCount) => { onOptions({ collageCount }); }} />
              <label className="share-caption">
                Caption
                <input type="text" value={options.caption} maxLength={80} onChange={(e) => { onOptions({ caption: e.target.value }); }} />
              </label>
            </>
          )}
          <Choices legend="Shape" value={options.aspect} choices={(["1:1", "4:5", "9:16"] as const).map((a) => ({ value: a, label: a }))} onChoose={(aspect) => { onOptions({ aspect }); }} />
          {!captioned && <Choices legend="Place" value={options.place} choices={[{ value: "city", label: "City only" }, { value: "exact", label: "Exact name" }, { value: "hidden", label: "Hidden" }]} onChoose={(place) => { onOptions({ place }); }} />}
          {!captioned && options.place === "city" && pending > 0 && <p className="share-note">Looking up cities…</p>}
          {!captioned && options.place === "city" && pending === 0 && unknown > 0 && <p className="share-note">{`City not known for ${String(unknown)} ${plural(unknown, "place", "places")}`}</p>}
          <div className="share-toggles">
            {!captioned && shareCount.logs === 1 && <Toggle label="Time" checked={options.time} onChange={(time) => { onOptions({ time }); }} />}
            {!captioned && <Toggle label="Trip title" checked={options.title} onChange={(title) => { onOptions({ title }); }} />}
            {layout === "route" && <Toggle label="Map" checked={options.map} onChange={(map) => { onOptions({ map }); }} />}
            <Toggle label="TravelKept mark" checked={options.mark} onChange={(mark) => { onOptions({ mark }); }} />
          </div>
          <Choices legend="Theme" value={options.theme} choices={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onChoose={(theme) => { onOptions({ theme }); }} />
        </div>
      </div>
    </Dialog>
  );
}
