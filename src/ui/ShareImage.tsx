/**
 * Sharing a trip as an image (spec/features/sharing.md, "Sharing as an image"): the trip screen's
 * Share button and its two steps, choosing what to share and then the layout. A sheet from the
 * bottom on a phone and a box in the middle on a desktop, as the app's other dialogs are. Offered
 * in read-only views too, since an image saves nothing to the trip.
 */
import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  canTickPhoto, defaultLayout, defaultPlace, defaultShareOptions, groupCovers, groupState, groupsWithStops, knownCities, layoutFits, noSelection, placesToLookUpCity, postcardChoices, postcardPhoto, selectAllToShare, shareCounts, shareGroupMosaic, shareImageModel, sharePickList, timeline, toggleShareGroup, toggleShareLog, toggleSharePhoto, unknownCityCount,
  type LayoutFit, type Log, type LogId, type PlaceMode, type PhotoId, type PlaceCity, type PlaceId, type ShareGroup, type ShareImageModel, type ShareLayoutKind, type ShareOptions, type ShareSelection, type ShareTrip,
} from "../domain";
import { canCopyImage, canShareImages, copyImage, shareImage } from "../platform";
import { currentWords } from "./current-words";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { formatDate, formatTime, tripFileName } from "./format";
import type { Language } from "./language";
import { titleOf } from "./log-parts";
import { ShareContext, shareWording, type ShareSetup } from "./share-context";
import { plainCredit, useShareMaps, viewKey, type ShareMaps } from "./share-map";
import { canvasBlob, loadImage, paintShareImage } from "./share-paint";
import { asCandidate, coverIndex } from "./shown-photos";
import { usePreferredPhotos } from "./preferred-photos";
import { Dialog } from "./TripDialogs";
import { useLanguage, useWords } from "./language-context";
import type { Words } from "./words";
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
  const words = useWords();
  // An empty trip has nothing to choose from.
  if (!setup || props.trip.logs.length === 0) return null;
  return (
    <>
      <button type="button" className="share-button" aria-label={words.trip.share} onClick={() => { onSharing({}); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4l4 4M6 11H5v9h14v-9h-1" /></svg>
      </button>
      {sharing && createPortal(<ShareDialog {...props} setup={setup} step2={sharing.step} onStep={(step) => { onSharing({ step }); }} onClose={() => { onSharing(undefined); }} />, document.body)}
    </>
  );
}

const LAYOUTS: readonly ShareLayoutKind[] = ["postcard", "route", "collage"];

function reason(fit: LayoutFit, { share }: Words): string | undefined {
  if (fit.fits) return undefined;
  if (fit.why === "places") return share.needsPlaces;
  return fit.need === 1 ? share.needsPhoto : share.needsPhotos(fit.need);
}

/** The layout chosen on step 2. */
interface Step2 {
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
  const words = useWords();
  const { trip } = useMemo(() => sharePickList({
    name: view.name,
    places: view.places,
    logs: view.logs,
    groups: groupsWithStops(view.groups ?? [], view.logs).map(({ group, stops }) => {
      // The same rule as the group's card: the cover chosen for it, else its first stop's.
      const shown = stops.flatMap((s) => (view.photos[s.id] ?? []).map((p) => ({ ...asCandidate(p), logId: s.id, time: p.time })));
      const cover = groupCovers(shown, stops, group.cover).lead?.id;
      return { id: group.id, name: group.name, logIds: stops.map((s) => s.id), ...(cover !== undefined && { cover }) };
    }),
    covers: new Map(view.logs.flatMap((log) => {
      const shown = view.photos[log.id] ?? [];
      const cover = shown[coverIndex(shown, log.cover)];
      return cover ? [[log.id, cover.id] as const] : [];
    })),
    photos: Object.entries(view.photos).flatMap(([logId, shown]) => (shown ?? []).map((p) => ({ id: p.id, logId: logId as LogId, time: p.time, onDevice: p.url !== undefined || p.loading }))),
  }), [view]);
  const urls = useMemo(() => new Map(Object.values(view.photos).flatMap((shown) => (shown ?? []).flatMap((p) => (p.url === undefined ? [] : [[p.id, p.url] as const])))), [view]);
  const [selection, setSelection] = useState<ShareSelection>(noSelection);
  const [options, setOptions] = useState<ShareOptions>(defaultShareOptions);
  // Until the user picks one, each layout has its own.
  const [place, setPlace] = useState<PlaceMode>();
  // Kept here, not in the list, so a group stays open while step 2 is up.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // Photos still being read come first while the dialog is open (timeline.md, "Photos at both sizes").
  usePreferredPhotos(step2 ? "" : "share", () => trip.photos.map((p) => p.id));
  // Kept here, so going back to step 1 and on neither draws the maps again nor retries a failed one.
  const maps = useShareMaps(setup.map, onError);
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
        options={{ ...options, place: place ?? defaultPlace(step2.layout) }}
        setup={setup}
        maps={maps}
        onStep={onStep}
        onOptions={(changed) => {
          if (changed.place) setPlace(changed.place);
          setOptions({ ...options, ...changed });
        }}
        onError={onError}
        onClose={onClose}
      />
    );
  }

  const counts = shareCounts(trip, selection);
  const layout = defaultLayout(trip, selection);
  const next = () => {
    if (layout) onStep({ layout });
  };
  return (
    <Dialog
      title={words.share.chooseTitle}
      className="share-dialog"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>{words.form.close}</button>
          <button type="button" className="primary" disabled={!layout} onClick={next}>{words.share.next}</button>
        </>
      }
    >
      <div className="share-tools">
        <span aria-live="polite">{`${words.counts.logs(counts.logs)} · ${words.counts.photos(counts.photos)}`}</span>
        <button type="button" className="link-button" onClick={() => { select(selectAllToShare(trip)); }}>{words.share.selectAll}</button>
        <button type="button" className="link-button" onClick={() => { setSelection(noSelection); }}>{words.choosing.clear}</button>
      </div>
      <PickList
        trip={trip}
        urls={urls}
        selection={selection}
        onSelect={select}
        opened={opened}
        onOpen={(id) => {
          const next = new Set(opened);
          if (!next.delete(id)) next.add(id);
          setOpened(next);
        }}
      />
      {counts.logs > 0 && !layout && <p className="share-note">{words.share.noLayoutFits}</p>}
    </Dialog>
  );
}

interface PickProps {
  trip: ShareTrip;
  urls: ReadonlyMap<PhotoId, string>;
  selection: ShareSelection;
  onSelect: (next: ShareSelection) => void;
}

/** A log's title as step 1 and the postcard's photos name it. */
function shareTitle(trip: ShareTrip, log: Log, language: Language): string {
  return titleOf(log, trip.places.find((p) => p.id === log.placeId), language);
}

function PickLog({ log, trip, urls, selection, onSelect }: PickProps & { log: Log }) {
  const words = useWords();
  const language = useLanguage();
  const title = shareTitle(trip, log, language);
  const photos = trip.photos.filter((p) => p.logId === log.id);
  return (
    <div className="share-log">
      <label className="share-log-row">
        <input type="checkbox" aria-label={title} checked={selection.logs.has(log.id)} onChange={() => { onSelect(toggleShareLog(trip, selection, log.id)); }} />
        <span className="share-log-title">{title}</span>
        <span className="share-log-time">{formatTime(language, log)}</span>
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
                  aria-label={words.share.photoOf(i + 1, title)}
                  // One ticked while still being read, that turned out not to be here, shows unticked, as it is not counted.
                  checked={selection.photos.has(photo.id) && canTickPhoto(trip, photo.id)}
                  disabled={!canTickPhoto(trip, photo.id)}
                  onChange={() => { onSelect(toggleSharePhoto(trip, selection, photo.id)); }}
                />
                {missing ? <span>{words.share.notOnDevice}</span> : url !== undefined && <img src={url} alt="" />}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A group as one block: its mosaic, name and checkbox, and its stops when opened. */
function PickGroup({ group, open, onOpen, ...pick }: PickProps & { group: ShareGroup; open: boolean; onOpen: () => void }) {
  const words = useWords();
  const { trip, urls, selection, onSelect } = pick;
  const state = groupState(trip, selection, group.id);
  const count = group.logIds.length;
  const stops = trip.logs.filter((l) => group.logIds.includes(l.id));
  const mosaic = shareGroupMosaic(trip, group.id);
  return (
    <div className="share-group" data-share-group={group.id}>
      <div className="share-group-row">
        <label className="share-log-row">
          <input
            type="checkbox"
            aria-label={group.name}
            aria-checked={state === "some" ? "mixed" : state === "all"}
            checked={state === "all"}
            ref={(input) => { if (input) input.indeterminate = state === "some"; }}
            onChange={() => { onSelect(toggleShareGroup(trip, selection, group.id)); }}
          />
          {mosaic.length > 0 && (
            <span className="share-mosaic">
              {mosaic.map((id) => (urls.has(id) ? <img key={id} src={urls.get(id)} alt="" /> : <span key={id} />))}
            </span>
          )}
          <span className="share-log-title">{`${group.name} · ${String(count)}`}</span>
        </label>
        <button type="button" className={open ? "share-chevron open" : "share-chevron"} aria-label={open ? words.groups.hideStops : words.groups.showStops(count)} aria-expanded={open} onClick={onOpen}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      {open && timeline(stops).flatMap((day) => day.entries.map(({ log }) => <PickLog key={log.id} log={log} {...pick} />))}
    </div>
  );
}

function PickList({ opened, onOpen, ...pick }: PickProps & { opened: ReadonlySet<string>; onOpen: (group: string) => void }) {
  const words = useWords();
  const language = useLanguage();
  const { trip } = pick;
  // A group stands whole in its first stop's day, so a day holding only later stops has nothing.
  const days = useMemo(() => {
    const groups = new Map((trip.groups ?? []).flatMap((g) => g.logIds.map((id) => [id, g] as const)));
    return timeline(trip.logs)
      .map((day) => ({ ...day, entries: day.entries.map(({ log }) => ({ log, group: groups.get(log.id) })).filter(({ log, group }) => !group || group.logIds[0] === log.id) }))
      .filter((day) => day.entries.length > 0);
  }, [trip.logs, trip.groups]);
  return (
    <div className="share-scroll">
      {days.map((day) => (
        <section key={day.number} className="share-day">
          <h3>{`${words.timeline.day(day.number)} ${formatDate(language, day.date)}`}</h3>
          {day.entries.map(({ log, group }) =>
            group ? (
              <PickGroup
                key={group.id}
                group={group}
                open={opened.has(group.id)}
                onOpen={() => { onOpen(group.id); }}
                {...pick}
              />
            ) : (
              <PickLog key={log.id} log={log} {...pick} />
            ),
          )}
        </section>
      ))}
    </div>
  );
}

/** The ticked photos, one of which the postcard is made of. */
function PhotoRow({ trip, urls, selection, chosen, onChoose }: {
  trip: ShareTrip;
  urls: ReadonlyMap<PhotoId, string>;
  selection: ShareSelection;
  chosen: PhotoId | undefined;
  onChoose: (id: PhotoId) => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const ticked = postcardChoices(trip, selection);
  if (ticked.length < 2) return null;
  const used = postcardPhoto(trip, selection, chosen);
  return (
    <fieldset className="share-choices share-photo-row">
      <legend>{words.share.photo}</legend>
      <div className="share-photos">
        {ticked.map((id) => {
          const logId = trip.photos.find((p) => p.id === id)?.logId;
          const log = trip.logs.find((l) => l.id === logId);
          const number = trip.photos.filter((p) => p.logId === logId).findIndex((p) => p.id === id) + 1;
          const url = urls.get(id);
          return (
            <button key={id} type="button" className="share-photo" aria-label={words.share.photoOf(number, log ? shareTitle(trip, log, language) : "")} aria-pressed={id === used} onClick={() => { onChoose(id); }}>
              {url !== undefined && <img src={url} alt="" />}
            </button>
          );
        })}
      </div>
    </fieldset>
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

function LayoutStep({ trip, urls, selection, known, pending, step, options, setup, maps, onStep, onOptions, onError, onClose }: {
  trip: ShareTrip;
  urls: ReadonlyMap<PhotoId, string>;
  selection: ShareSelection;
  known: ReadonlyMap<PlaceId, string>;
  pending: number;
  step: Step2;
  options: ShareOptions;
  setup: ShareSetup;
  maps: ShareMaps;
  onStep: (step: Step2 | undefined) => void;
  onOptions: (changed: Partial<ShareOptions>) => void;
  onError: (report: ErrorReport) => void;
  onClose: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const { layout } = step;
  const fits = layoutFits(trip, selection);
  // Only a trip route has a map, and none with the places hidden.
  const wantsMap = layout === "route" && options.place !== "hidden";
  const mapNote = wantsMap ? maps.note : undefined;
  const background = wantsMap && mapNote === undefined ? { kind: "map" as const, credit: plainCredit(setup.map.base.attribution) } : { kind: "drawn" as const };
  // The same object for as long as the image is the same: a rebuild greys Share while the file is
  // made again, and much changes around the dialog, such as cities arriving, that draws nothing new.
  const drawn = JSON.stringify(shareImageModel(trip, selection, layout, options, known, background, shareWording(language)));
  const model = useMemo(() => JSON.parse(drawn) as ShareImageModel, [drawn]);
  const preview = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<string, Promise<HTMLImageElement>>());
  // The files are made before any tap, since a share sheet opens only straight from one.
  const [built, setBuilt] = useState<Built>();
  // The image's photos come first; it is drawn once all of them are read.
  const needed = model.photos.map((p) => p.id);
  usePreferredPhotos(needed.join(" "), () => needed);
  const waiting = needed.some((id) => !urls.has(id));
  // The parts' maps not drawn yet, as text so the drawing starts again only when they differ.
  const missing = JSON.stringify((model.route?.parts ?? []).flatMap(({ box, map }) => (map && !maps.drawn.has(viewKey(box, map)) ? [{ box, map }] : [])));
  const mapsWaiting = missing !== "[]";
  const { draw } = maps;
  useEffect(() => (missing === "[]" ? undefined : draw(JSON.parse(missing) as Parameters<typeof draw>[0])), [missing, draw]);
  useEffect(() => {
    // An image without its map is not one to show: the preview is emptied, at the new shape.
    if (mapsWaiting && preview.current) {
      preview.current.width = model.width;
      preview.current.height = model.height;
    }
    if (waiting || mapsWaiting) return;
    let superseded = false;
    const build = async () => {
      const loaded = await Promise.all(model.photos.map(async ({ id }) => {
        const url = urls.get(id) ?? "";
        const image = images.current.get(url) ?? loadImage(url);
        images.current.set(url, image);
        return [id, await image] as const;
      }));
      const canvas = document.createElement("canvas");
      paintShareImage(canvas, model, layout, new Map(loaded), model.route?.parts.map(({ box, map }) => map && maps.drawn.get(viewKey(box, map))));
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
      if (!superseded) onError(errorReport(currentWords().errors.drawImage, e));
    });
    return () => { superseded = true; };
  }, [model, layout, urls, setup, waiting, mapsWaiting, maps.drawn]);

  // The image last copied, said on the button for a few seconds.
  const [copied, setCopied] = useState<Built>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => { setCopied(undefined); }, COPIED_MS);
    return () => { clearTimeout(timer); };
  }, [copied]);

  const ready = !mapsWaiting && built?.model === model ? built : undefined;
  const fileName = tripFileName(trip.name, timeline(trip.logs)[0]?.date, "jpg");
  const failed = (what: string) => (e: unknown) => { onError(errorReport(what, e)); };
  const shares = canShareImages();
  const unknown = unknownCityCount(trip, selection, known);
  const shareCount = shareCounts(trip, selection);
  // A collage writes no place, time or title, so it offers none of them.
  const captioned = layout === "collage";

  let send: ReactNode;
  if (shares) {
    send = <button type="button" className="primary" disabled={!ready} onClick={() => { if (ready) shareImage(new File([ready.jpeg], fileName, { type: "image/jpeg" })).catch(failed(currentWords().errors.shareImage)); }}>{words.trip.share}</button>;
  } else {
    send = <button type="button" className="primary" disabled={!ready} onClick={() => { if (ready) setup.saveDownload(fileName, ready.jpeg).catch(failed(currentWords().errors.saveImage)); }}>{words.share.download}</button>;
  }

  return (
    <Dialog
      title={words.share.layout}
      className="share-dialog share-layout"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={() => { onStep(undefined); }}>{words.form.back}</button>
          <button type="button" className="secondary" onClick={onClose}>{words.form.close}</button>
          {canCopyImage() && (
            <button type="button" className="secondary" disabled={!ready} onClick={() => { if (ready) copyImage(canvasBlob(ready.canvas, "image/png")).then(() => { setCopied(ready); }, failed(currentWords().errors.copyImage)); }}>
              <span aria-live="polite">{ready && copied === ready ? words.share.copied : words.share.copyImage}</span>
            </button>
          )}
          {send}
        </>
      }
    >
      <div className="share-body">
        <canvas ref={preview} className="share-preview" role="img" aria-label={words.share.preview} />
        <div className="share-scroll">
          {waiting && <p className="share-note">{words.share.loadingPhotos}</p>}
          {mapsWaiting && <p className="share-note">{words.share.loadingMap}</p>}
          {mapNote !== undefined && <p className="share-note">{words.share[mapNote]}</p>}
          <Choices
            legend={words.share.layout}
            value={layout}
            choices={LAYOUTS.map((kind) => ({ value: kind, label: words.share[kind], unfit: reason(fits[kind], words) }))}
            onChoose={(kind) => { onStep({ layout: kind }); }}
          />
          {layout === "postcard" && <PhotoRow trip={trip} urls={urls} selection={selection} chosen={options.postcardPhoto} onChoose={(id) => { onOptions({ postcardPhoto: id }); }} />}
          {layout === "collage" && (
            <label className="share-caption">
              {words.share.caption}
              <input type="text" value={options.caption} maxLength={80} onChange={(e) => { onOptions({ caption: e.target.value }); }} />
            </label>
          )}
          <Choices legend={words.share.shape} value={options.aspect} choices={(["1:1", "4:5", "9:16"] as const).map((a) => ({ value: a, label: a }))} onChoose={(aspect) => { onOptions({ aspect }); }} />
          {!captioned && <Choices legend={words.share.place} value={options.place} choices={[{ value: "city", label: words.share.cityOnly }, { value: "exact", label: words.share.exactName }, { value: "hidden", label: words.share.hidden }]} onChoose={(place) => { onOptions({ place }); }} />}
          {!captioned && options.place === "city" && pending > 0 && <p className="share-note">{words.share.lookingUpCities}</p>}
          {!captioned && options.place === "city" && pending === 0 && unknown > 0 && <p className="share-note">{words.share.cityUnknown(unknown)}</p>}
          <div className="share-toggles">
            {!captioned && shareCount.logs === 1 && <Toggle label={words.share.time} checked={options.time} onChange={(time) => { onOptions({ time }); }} />}
            {!captioned && <Toggle label={words.share.tripTitle} checked={options.title} onChange={(title) => { onOptions({ title }); }} />}
            <Toggle label={words.share.mark} checked={options.mark} onChange={(mark) => { onOptions({ mark }); }} />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
