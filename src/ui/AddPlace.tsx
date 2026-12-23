import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  defaultLogTime, matchingPlace, outsideTrip, readPlaceInput, searchBias, timeline,
  type LocalTime, type PlaceCandidate, type PlaceId, type PlaceToFind, type TripContents, type Zone,
} from "../domain";
import type { PlaceResult, PlaceSearch, ReverseGeocoder } from "../providers";
import { ErrorDetails, ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { coordinatesText, formatZone, plural } from "./format";
import { placeName } from "./log-parts";
import type { LatLng, Picked } from "./map-parts";
import { placeZone } from "./place-zone";
import { inputsAt, instantOf } from "./wall-clock-inputs";
import type { ScreenControls } from "./TripScreen";

/** What "Add a place" needs from the rest of the app; the composition root supplies it. */
export interface PlaceServices {
  placeSearch: PlaceSearch;
  /** What is at a point picked on the map (spec/features/map.md, "What is there"). */
  reverseGeocoder: ReverseGeocoder;
  /** The device's language, which names are asked for in. */
  language: string;
  /** Whether the device says it has a network: searching needs one. */
  isOnline: () => boolean;
  /** The zone at a point, from the zone table, or undefined when the browser does not know it. */
  zoneAt: (lat: number, lng: number) => Zone | undefined;
}

/** What confirming adds: the place, whether to keep it apart from a place nearby, and the log's time. */
export interface AddedPlace {
  place: PlaceCandidate;
  asNewPlace: boolean;
  /** The point was picked or moved on the map, so a name left empty is owed a lookup (photo-import.md, "Looking up names"). */
  picked: boolean;
  time: LocalTime;
}

/** What confirming "Add without a point" adds: the place to find, and the log's time. */
export interface AddedToFind {
  toFind: PlaceToFind;
  time: LocalTime;
}

/** A name to write down without a point, and the area shared beside it, if any. */
interface ToFindStart {
  name: string;
  area: string;
}

/** A place picked or read, with the line that places it on the confirm step. */
interface Chosen {
  candidate: PlaceCandidate;
  line: string;
  /** A point picked or moved on the map, so what is there is asked (spec/features/map.md, "What is there"). */
  lookUp?: boolean;
  /** A marker picked on the map: that place, with no offer of a new one, since the user chose it. */
  place?: PlaceId;
}

/** A point picked on the map, named by what the field holds (spec/features/map.md, "Adding a place on the map", "From the panel"). */
function pickedPoint(at: LatLng, text: string): Chosen {
  const read = readPlaceInput(text);
  const named = read.kind === "search" ? { name: read.text, address: read.address } : read.kind === "point" ? read : undefined;
  return {
    candidate: { lat: at.lat, lng: at.lng, name: named?.name || undefined, source: "manual" },
    line: named?.address ?? coordinatesText(at.lat, at.lng),
    lookUp: true,
  };
}

/**
 * The point the preview was dragged to (spec/features/map.md, "Moving the preview"): the user's
 * own, so hand-placed with no provider identifier, placed by its coordinates, and asked about.
 */
const moved = (chosen: Chosen, to: LatLng): Chosen => ({
  candidate: { lat: to.lat, lng: to.lng, name: chosen.candidate.name, source: "manual" },
  line: coordinatesText(to.lat, to.lng),
  lookUp: true,
});

/**
 * What the field holds, and whether it came from a paste: a pasted point goes straight to the
 * confirm step, while one being typed is only offered, since "35.0, 1" is a point on the way to
 * another.
 */
interface FieldText {
  text: string;
  pasted: boolean;
}

/** A search's answer, kept with the text it answered so only the latest is ever shown. */
type Found =
  | { for: string; kind: "results"; results: PlaceResult[] }
  | { for: string; kind: "offline" }
  | { for: string; kind: "failed"; report: ErrorReport };

/** A pause in typing this long sends a search, so one is not sent for every letter. */
const TYPING_PAUSE_MS = 300;

/** What is near a point picked or moved on the map, kept with the point it answered. */
type Nearby =
  | { for: string; kind: "asking" }
  | { for: string; kind: "found"; result: PlaceResult }
  | { for: string; kind: "failed"; report: ErrorReport };

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/**
 * "Add a place" (spec/features/map.md, "Adding a place"): one field that searches by name, or
 * reads what a map app shares or a pair of coordinates, then a confirm step with the place, its
 * name and the log's date and time. A sheet on a phone, over the timeline on a desktop, so the
 * map behind shows where the place is.
 */
export function AddPlace({ contents, controls, services, at, onAdd, onAddToFind, onClose }: {
  contents: TripContents;
  controls: ScreenControls;
  services: PlaceServices;
  /** The point chosen with the map's "Add a place here", which opens straight on the confirm step. */
  at?: LatLng | undefined;
  /** Adds the place's log and saves the trip; failures are reported by the caller. */
  onAdd: (added: AddedPlace) => Promise<void>;
  /** Adds a log with a place to find and saves the trip; failures are reported by the caller. */
  onAddToFind: (added: AddedToFind) => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  // `key` tells one choice from the next. A move of the preview keeps it, so the confirm step
  // keeps what was entered there.
  const choices = useRef(0);
  const [chosen, setChosen] = useState<(Chosen & { key: number }) | undefined>(() => at && { ...pickedPoint(at, ""), key: 0 });
  const choose = (next: Chosen) => { setChosen({ ...next, key: ++choices.current }); };
  // "Add without a point": the step that writes a name down with no point.
  const [withoutPoint, setWithoutPoint] = useState<ToFindStart>();
  // Kept here rather than in the field step, so Back finds the field as the user left it.
  const [input, setInput] = useState<FieldText>({ text: "", pasted: false });
  // Picking a point on the map from the field step; the field stays as it was underneath.
  const [picking, setPicking] = useState(false);
  // Picking stopped because the base map gave way to the plain background.
  const [pickLost, setPickLost] = useState(false);

  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Escape while picking stops picking only (spec/features/map.md, "Adding a place on the map", "From the panel").
      if (picking) stopPicking();
      else onClose();
    };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose, picking]);

  // The field as it is when the map is tapped, which may be after the picking began.
  const latestInput = useRef(input);
  useLayoutEffect(() => { latestInput.current = input; });
  const { pick, canPick } = controls;
  // The map is told in the same event that starts picking, so a tap right after it already picks.
  const stopPicking = () => {
    setPicking(false);
    pick(undefined);
  };
  const startPicking = () => {
    setPicking(true);
    setPickLost(false);
    pick((picked: Picked) => {
      stopPicking();
      if (picked.kind === "point") {
        choose(pickedPoint(picked, latestInput.current.text));
        return;
      }
      const place = contents.places.find((p) => p.id === picked.id);
      if (place) choose({ candidate: { lat: place.lat, lng: place.lng, name: place.name, source: "manual" }, line: "", place: place.id });
    });
  };
  // Closing the panel while picking stops it.
  useEffect(() => () => { pick(undefined); }, [pick]);
  // A point is not picked on the plain background: if the base map falls back meanwhile, picking stops and says why.
  useEffect(() => {
    if (!picking || canPick) return;
    stopPicking();
    setPickLost(true);
  }, [picking, canPick]);

  return (
    <section ref={panel} className={`add-place${picking ? " picking" : ""}`} role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <h2 id={titleId}>Add a place</h2>
      {withoutPoint
        ? (
          <WithoutPoint
            start={withoutPoint}
            contents={contents}
            controls={controls}
            onAdd={onAddToFind}
            // Back to the field as it was, asked again, as from the confirm step.
            onBack={() => {
              setInput({ text: input.text, pasted: false });
              setWithoutPoint(undefined);
            }}
            onCancel={onClose}
          />
        )
        : chosen
        ? (
          <Confirm
            key={chosen.key}
            chosen={chosen}
            contents={contents}
            controls={controls}
            panel={panel}
            services={services}
            onAdd={onAdd}
            onMove={(to) => { setChosen((c) => c && { ...moved(c, to), key: c.key }); }}
            // Back to the field as it was, its suggestions asked for again. Marked as typed, so a
            // pasted point is offered to pick rather than going straight back to this step.
            onBack={() => {
              setInput({ text: input.text, pasted: false });
              setChosen(undefined);
            }}
            onCancel={onClose}
          />
        )
        : (
          <>
            {picking && (
              <div className="add-place-picking">
                <p>Tap the map where it is</p>
                <button type="button" className="secondary" autoFocus onClick={stopPicking}>Cancel</button>
              </div>
            )}
            {/* Hidden rather than gone while picking, so Cancel finds it as it was, its search answered. */}
            <div className="add-place-find" hidden={picking}>
              <Find
                contents={contents}
                controls={controls}
                services={services}
                input={input}
                pickLost={pickLost}
                onInput={setInput}
                onChoose={choose}
                onWithoutPoint={setWithoutPoint}
                onPick={canPick ? startPicking : undefined}
                onCancel={onClose}
              />
            </div>
          </>
        )}
    </section>
  );
}

function Find({ contents, controls, services, input, pickLost, onInput, onChoose, onWithoutPoint, onPick, onCancel }: {
  contents: TripContents;
  controls: ScreenControls;
  services: PlaceServices;
  input: FieldText;
  /** Picking stopped because the base map could not load. */
  pickLost: boolean;
  onInput: (input: FieldText) => void;
  onChoose: (chosen: Chosen) => void;
  /** Goes on to write the name down without a point. */
  onWithoutPoint: (start: ToFindStart) => void;
  /** Starts picking the point on the map; undefined where the map cannot be picked on. */
  onPick: (() => void) | undefined;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const pasting = useRef(false);
  const [found, setFound] = useState<Found | undefined>();
  // The text a search has been sent for and not yet answered, so a slow service is seen to be slow.
  const [searching, setSearching] = useState<string>();
  const read = useMemo(() => readPlaceInput(input.text), [input.text]);

  /** Searching is biased around the current log's day, else the trip, else the map's view. */
  const bias = () => {
    const day = timeline(contents.logs).find((d) => d.entries.some((e) => e.log.id === controls.current));
    const byId = new Map(contents.places.map((p) => [p.id, p]));
    const dayPlaces = day?.entries.flatMap((e) => {
      const place = e.log.placeId === undefined ? undefined : byId.get(e.log.placeId);
      return place ? [place] : [];
    }) ?? [];
    return searchBias({ day: dayPlaces, trip: contents.places, view: controls.view() });
  };

  useEffect(() => {
    if (read.kind !== "search" || read.text === "") return;
    const text = read.text;
    if (!services.isOnline()) {
      setFound({ for: text, kind: "offline" });
      return;
    }
    // A newer text aborts the search for the older one, so only the latest answer is shown.
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(text);
      services.placeSearch.search(text, { bias: bias(), language: services.language }, controller.signal).then(
        (results) => {
          setSearching(undefined);
          setFound({ for: text, kind: "results", results });
        },
        // A service that did not answer is a failure like any other; only a superseded search is dropped.
        (e: unknown) => {
          if (isAbort(e)) return;
          setSearching(undefined);
          setFound({ for: text, kind: "failed", report: errorReport("Couldn't search", e) });
        },
      );
    }, input.pasted ? 0 : TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
      setSearching(undefined);
    };
  }, [input]);

  const choosePoint = (point: Extract<typeof read, { kind: "point" }>) => {
    onChoose({
      candidate: { lat: point.lat, lng: point.lng, name: point.name, source: "manual" },
      line: point.address ?? coordinatesText(point.lat, point.lng),
    });
  };

  const shown = read.kind === "search" && found?.for === read.text ? found : undefined;
  // A short link can be opened in a new tab on a desktop, where its full link can then be copied
  // from the address bar. On a phone it opens the map app, which gives no full link to copy.
  const canOpenLinks = controls.arrangement === "list";
  const address = read.kind === "search" || read.kind === "no-position" ? read.address : undefined;
  // A name with nothing to pick: a search that found nothing or failed, offline, or a link with no
  // point that has a name beside it. A short link alone and a link not read hold no name.
  const nothingToPick = shown?.kind === "failed" || shown?.kind === "offline" || (shown?.kind === "results" && shown.results.length === 0);
  const toFindName = read.kind === "no-position" ? read.name : read.kind === "search" && nothingToPick && read.text !== "" ? read.text : undefined;

  return (
    <>
      <label htmlFor={fieldId} className="add-place-label">Name, link or coordinates</label>
      {/* A text area, so the lines a map app shares stay apart when pasted. */}
      <textarea
        id={fieldId}
        className="add-place-field"
        rows={2}
        autoFocus
        value={input.text}
        onPaste={() => { pasting.current = true; }}
        onChange={(e) => {
          const pasted = pasting.current;
          pasting.current = false;
          const text = e.target.value;
          onInput({ text, pasted });
          const next = readPlaceInput(text);
          if (pasted && next.kind === "point") choosePoint(next);
        }}
      />
      {read.kind === "point" && (
        <div role="listbox" aria-label="Places" className="suggestions">
          <button type="button" role="option" aria-selected="false" className="suggestion" onClick={() => { choosePoint(read); }}>
            <span className="suggestion-name">{read.name ?? "This point"}</span>
            <span className="suggestion-line">{read.address ?? coordinatesText(read.lat, read.lng)}</span>
          </button>
        </div>
      )}
      {read.kind === "short-link" && (canOpenLinks ? (
        <Warning>
          This short link can't be read here. Open it, and once the map has loaded, copy the full link from the address bar and paste it here.
          <a className="secondary add-place-open" href={input.text.trim()} target="_blank" rel="noopener noreferrer">Open link</a>
        </Warning>
      ) : (
        <Warning>This short link can't be read here. Type the place's name instead.</Warning>
      ))}
      {read.kind === "no-position" && <Warning>This link has no position in it. Open the place itself and copy its link.</Warning>}
      {read.kind === "unknown-link" && (
        <Warning>This app reads links from Google Maps and Amap, and coordinates. Paste one of those, or the place's name.</Warning>
      )}
      {read.kind === "not-coordinates" && (
        <Warning>That can't be a point on Earth. Latitude comes first, between -90 and 90, then longitude, between -180 and 180.</Warning>
      )}
      {read.kind === "search" && searching === read.text && <p className="add-place-note" role="status">Searching…</p>}
      {shown?.kind === "offline" && <p className="add-place-note">Searching needs the network. A full map link or coordinates still work offline.</p>}
      {shown?.kind === "failed" && <ErrorNotice report={shown.report} />}
      {shown?.kind === "results" && shown.results.length === 0 && (
        <p className="add-place-note">Nothing found. A full map link or coordinates can place what search doesn't know.</p>
      )}
      {shown?.kind === "results" && shown.results.length > 0 && (
        <div role="listbox" aria-label="Places" className="suggestions">
          {shown.results.map((r) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected="false"
              className="suggestion"
              onClick={() => { onChoose({ candidate: { lat: r.lat, lng: r.lng, name: r.name, providerId: r.id, source: "search" }, line: address ?? r.line }); }}
            >
              <span className="suggestion-name">{r.name}</span>
              <span className="suggestion-line">{r.line}</span>
            </button>
          ))}
        </div>
      )}
      {pickLost && <p className="add-place-note">The map couldn't load, so a point can't be picked on it. A full map link or coordinates still work.</p>}
      <div className="summary-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        {toFindName !== undefined && (
          <button type="button" className="secondary" onClick={() => { onWithoutPoint({ name: toFindName, area: address ?? "" }); }}>Add without a point</button>
        )}
        {/* NOTE: pasting coordinates is the way to place a point without a pointer (spec/features/map.md). */}
        {onPick && <button type="button" className="secondary" onClick={onPick}>Pick on the map</button>}
      </div>
    </>
  );
}

/**
 * Something pasted that cannot be read, set apart from the field's ordinary notes, such as
 * "Nothing found", so it reads as "this did not work" at a glance.
 */
function Warning({ children }: { children: ReactNode }) {
  return <div className="add-place-warning" role="alert">{children}</div>;
}

function Confirm({ chosen, contents, controls, panel, services, onAdd, onMove, onBack, onCancel }: {
  chosen: Chosen;
  contents: TripContents;
  controls: ScreenControls;
  /** The panel, which the preview is kept clear of. */
  panel: RefObject<HTMLElement | null>;
  services: PlaceServices;
  onAdd: (added: AddedPlace) => Promise<void>;
  /** The preview was dragged to `to`. */
  onMove: (to: LatLng) => void;
  onBack: () => void;
  onCancel: () => void;
}) {
  const { candidate } = chosen;
  const found = useMemo(() => matchingPlace(contents.places, candidate), [contents.places, candidate]);
  // "Add as a new place" keeps the point apart from the place nearby: it is then a new place,
  // whose name the step asks for before Add. It is made against that one place, so it holds
  // while a moved point still matches it, and is offered afresh when the point matches another.
  const [asNewOf, setAsNewOf] = useState<PlaceId>();
  const asNewPlace = found !== undefined && asNewOf === found.place.id;
  const match = asNewPlace ? undefined : found;
  // The zone follows the point; the date and time inputs keep what they show, read in it.
  const { zone, zoneSource } = useMemo(
    () => placeZone(found?.place ?? candidate, services.zoneAt, contents.trip.homeZone),
    [found?.place, candidate, services.zoneAt, contents.trip.homeZone],
  );
  const [inputs, setInputs] = useState(() => inputsAt(defaultLogTime(contents, controls.current, Date.now()), zone));
  // Kept while a matched place hides the field, so a typed name shows again with a new place.
  const [name, setName] = useState(candidate.name ?? "");
  const [saving, setSaving] = useState(false);
  const nameId = useId(), dateId = useId(), timeId = useId();

  const instant = instantOf(inputs.date, inputs.time, zone);
  const time: LocalTime | undefined = instant === undefined ? undefined : { instant, zone, zoneSource };
  const outside = time && outsideTrip(contents, time);

  // The preview, which can be dragged until the place is being saved (spec/features/map.md, "Moving the preview").
  const { setPreview } = controls;
  useEffect(() => {
    // A tap moves only a point that is the user's own, picked or dragged (spec/features/map.md, "Picking a point").
    setPreview({ lat: candidate.lat, lng: candidate.lng, clearOf: panel.current, onMove: saving ? undefined : onMove, tapMoves: chosen.lookUp });
  }, [candidate.lat, candidate.lng, chosen.lookUp, saving]);
  // The preview goes with the confirm step, so Back forgets it, a moved point too.
  useEffect(() => () => { setPreview(undefined); }, [setPreview]);

  const nearby = useNearby(chosen.lookUp === true && match === undefined ? candidate : undefined, services);

  const add = () => {
    if (!time) return;
    setSaving(true);
    // Held still from this very click, not from a later render, so no drag slips in before the save.
    setPreview({ lat: candidate.lat, lng: candidate.lng, clearOf: panel.current, onMove: undefined });
    void onAdd({ place: { ...candidate, name: match ? candidate.name : name }, asNewPlace, picked: chosen.lookUp === true, time }).finally(() => { setSaving(false); });
  };

  return (
    <>
      <p className="add-place-what">
        {/* An unnamed point is placed by its line, its coordinates, so they show once. */}
        <strong>{match ? placeName(match.place) : candidate.name || "Unnamed place"}</strong>
        <span>{match ? "Already in this trip" : chosen.line}</span>
      </p>
      {nearby?.kind === "asking" && <p className="add-place-note" role="status">Looking up what is here…</p>}
      {nearby?.kind === "found" && (
        <div className="add-place-near">
          <span>{`Near ${nearby.result.name}${nearby.result.line ? `, ${nearby.result.line}` : ""}`}</span>
          <button type="button" className="secondary" onClick={() => { setName(nearby.result.name); }}>Use this name</button>
        </div>
      )}
      {nearby?.kind === "failed" && (
        <div className="add-place-near failed">
          <span>{nearby.report.summary}</span>
          <ErrorDetails report={nearby.report} />
        </div>
      )}
      {!match && (
        <div className="add-place-row">
          <label htmlFor={nameId}>Name</label>
          <input id={nameId} value={name} placeholder="Unnamed, shown by its coordinates" onChange={(e) => { setName(e.target.value); }} />
        </div>
      )}
      <div className="add-place-when">
        <div className="add-place-row">
          <label htmlFor={dateId}>Date</label>
          <input id={dateId} type="date" value={inputs.date} onChange={(e) => { setInputs({ ...inputs, date: e.target.value }); }} />
        </div>
        <div className="add-place-row">
          <label htmlFor={timeId}>Time</label>
          <input id={timeId} type="time" value={inputs.time} onChange={(e) => { setInputs({ ...inputs, time: e.target.value }); }} />
        </div>
      </div>
      <p className="field-note">{formatZone(zone, instant ?? Date.now())}</p>
      {outside && (
        <p className="add-place-note">
          {outside.side === "after"
            ? `This is ${String(outside.days)} ${plural(outside.days, "day", "days")} after the trip's last day, so a new day is added at the end.`
            : `This is ${String(outside.days)} ${plural(outside.days, "day", "days")} before Day 1, so the days are numbered again from it.`}
        </p>
      )}
      <div className="summary-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onBack}>Back</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        {match?.by === "distance" && chosen.place === undefined && (
          <button type="button" className="secondary" disabled={saving} onClick={() => { setAsNewOf(match.place.id); }}>Add as a new place</button>
        )}
        <button type="button" className="primary" disabled={saving || !time} onClick={add}>{outside ? "Add anyway" : "Add"}</button>
      </div>
    </>
  );
}

/**
 * "Add without a point" (spec/features/map.md, "Adding a place without a point"): the confirm
 * step with no point and nothing on the map. The name is required, the area helps to find it later,
 * and the date and time are read in the trip's home zone, since there is no point to read a zone from.
 */
function WithoutPoint({ start, contents, controls, onAdd, onBack, onCancel }: {
  start: ToFindStart;
  contents: TripContents;
  controls: ScreenControls;
  onAdd: (added: AddedToFind) => Promise<void>;
  onBack: () => void;
  onCancel: () => void;
}) {
  const zone = contents.trip.homeZone;
  const [name, setName] = useState(start.name);
  const [area, setArea] = useState(start.area);
  const [inputs, setInputs] = useState(() => inputsAt(defaultLogTime(contents, controls.current, Date.now()), zone));
  const [saving, setSaving] = useState(false);
  const nameId = useId(), areaId = useId(), dateId = useId(), timeId = useId();

  const instant = instantOf(inputs.date, inputs.time, zone);
  const time: LocalTime | undefined = instant === undefined ? undefined : { instant, zone, zoneSource: "trip" };
  const outside = time && outsideTrip(contents, time);
  const named = name.trim() !== "";

  const add = () => {
    if (!time || !named) return;
    setSaving(true);
    const where = area.trim();
    void onAdd({ toFind: { name: name.trim(), ...(where !== "" && { area: where }) }, time }).finally(() => { setSaving(false); });
  };

  return (
    <>
      <div className="add-place-row">
        <label htmlFor={nameId}>Name</label>
        <input id={nameId} autoFocus value={name} onChange={(e) => { setName(e.target.value); }} />
      </div>
      <div className="add-place-row">
        <label htmlFor={areaId}>Area</label>
        <input id={areaId} value={area} placeholder="Town or district, so it can be found" onChange={(e) => { setArea(e.target.value); }} />
      </div>
      <div className="add-place-when">
        <div className="add-place-row">
          <label htmlFor={dateId}>Date</label>
          <input id={dateId} type="date" value={inputs.date} onChange={(e) => { setInputs({ ...inputs, date: e.target.value }); }} />
        </div>
        <div className="add-place-row">
          <label htmlFor={timeId}>Time</label>
          <input id={timeId} type="time" value={inputs.time} onChange={(e) => { setInputs({ ...inputs, time: e.target.value }); }} />
        </div>
      </div>
      <p className="field-note">{formatZone(zone, instant ?? Date.now())}</p>
      {outside && (
        <p className="add-place-note">
          {outside.side === "after"
            ? `This is ${String(outside.days)} ${plural(outside.days, "day", "days")} after the trip's last day, so a new day is added at the end.`
            : `This is ${String(outside.days)} ${plural(outside.days, "day", "days")} before Day 1, so the days are numbered again from it.`}
        </p>
      )}
      <div className="summary-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onBack}>Back</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="primary" disabled={saving || !time || !named} onClick={add}>{outside ? "Add anyway" : "Add"}</button>
      </div>
    </>
  );
}

/**
 * What is near `point` (spec/features/map.md, "What is there"), asked of the reverse geocoder when
 * there is a point and a network. Only the latest point's answer is kept: a newer point aborts the
 * ask for the older. Nothing found, offline or no point gives undefined. An ask under way, and a
 * failure (a service that did not answer included), are kept to be said, the failure quietly.
 */
function useNearby(point: LatLng | undefined, services: PlaceServices): Nearby | undefined {
  const key = point && `${String(point.lat)},${String(point.lng)}`;
  const [nearby, setNearby] = useState<Nearby>();
  // The ask under way, kept across a remount of the same step (as React's strict mode does), so a
  // point is asked about once, and aborted only when a newer point replaces it.
  const asking = useRef<{ key: string; controller: AbortController }>(undefined);
  useEffect(() => {
    if (asking.current && asking.current.key !== key) {
      asking.current.controller.abort();
      asking.current = undefined;
    }
    if (!point || key === undefined || asking.current || !services.isOnline()) return;
    const controller = new AbortController();
    asking.current = { key, controller };
    // Said while under way, so a slow service never looks like nothing there.
    setNearby({ for: key, kind: "asking" });
    services.reverseGeocoder.whatIsAt({ lat: point.lat, lng: point.lng }, { language: services.language }, controller.signal).then(
      (result) => { setNearby(result && { for: key, kind: "found", result }); },
      (e: unknown) => { if (!isAbort(e)) setNearby({ for: key, kind: "failed", report: errorReport("Couldn't look up what is here", e) }); },
    );
  }, [key]);
  return nearby?.for === key ? nearby : undefined;
}
