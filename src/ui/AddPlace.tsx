import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  defaultLogTime, matchingPlace, outsideTrip, readPlaceInput,
  type LocalTime, type PlaceCandidate, type PlaceId, type PlaceToFind, type TripContents,
} from "../domain";
import type { PlaceResult } from "../providers";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { coordinatesText, formatZone } from "./format";
import { useLanguage, useWords } from "./language-context";
import { placeName } from "./log-parts";
import type { LatLng, Picked } from "./map-parts";
import { placeZone } from "./place-zone";
import { PlaceSearchField, pointChosen, type FieldText, type PlaceServices, type ToFindStart } from "./PlaceSearchField";
import { inputsAt, instantOf } from "./wall-clock-inputs";
import type { ScreenControls } from "./TripScreen";
import { currentWords } from "./current-words";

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

/** What is near a point picked or moved on the map, kept with the point it answered. */
type Nearby =
  | { for: string; kind: "asking" }
  | { for: string; kind: "found"; result: PlaceResult }
  | { for: string; kind: "failed"; report: ErrorReport };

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
  const words = useWords();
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
      <h2 id={titleId}>{words.add.addPlace}</h2>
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
                <p>{words.newPlace.tapWhere}</p>
                <button type="button" className="secondary" autoFocus onClick={stopPicking}>{words.form.cancel}</button>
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
  const words = useWords();
  return (
    <PlaceSearchField
      contents={contents}
      controls={controls}
      services={services}
      around={controls.current}
      input={input}
      autoFocus
      // Something pasted that holds a point goes straight to the confirm step.
      onInput={(next) => {
        onInput(next);
        const read = readPlaceInput(next.text);
        if (next.pasted && read.kind === "point") onChoose(pointChosen(read));
      }}
      onChoose={onChoose}
    >
      {(toFind) => (
        <>
          {pickLost && <p className="add-place-note">{words.newPlace.pickLost}</p>}
          <div className="summary-actions">
            <button type="button" className="secondary" onClick={onCancel}>{words.form.cancel}</button>
            {toFind !== undefined && (
              <button type="button" className="secondary" onClick={() => { onWithoutPoint(toFind); }}>{words.newPlace.withoutPoint}</button>
            )}
            {/* NOTE: pasting coordinates is the way to place a point without a pointer (spec/features/map.md). */}
            {onPick && <button type="button" className="secondary" onClick={onPick}>{words.newPlace.pickOnMap}</button>}
          </div>
        </>
      )}
    </PlaceSearchField>
  );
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
  const words = useWords();
  const language = useLanguage();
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
        <strong>{match ? placeName(match.place, language) : candidate.name || words.newPlace.unnamedPlace}</strong>
        <span>{match ? words.newPlace.alreadyInTrip : chosen.line}</span>
      </p>
      {nearby?.kind === "asking" && <p className="add-place-note" role="status">{words.newPlace.lookingUpHere}</p>}
      {nearby?.kind === "found" && (
        <div className="add-place-near">
          <span>{nearby.result.line ? words.newPlace.nearWithLine(nearby.result.name, nearby.result.line) : words.newPlace.near(nearby.result.name)}</span>
          <button type="button" className="secondary" onClick={() => { setName(nearby.result.name); }}>{words.newPlace.useName}</button>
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
          <label htmlFor={nameId}>{words.form.name}</label>
          <input id={nameId} value={name} placeholder={words.form.unnamed} onChange={(e) => { setName(e.target.value); }} />
        </div>
      )}
      <div className="add-place-when">
        <div className="add-place-row">
          <label htmlFor={dateId}>{words.form.date}</label>
          <input id={dateId} type="date" value={inputs.date} onChange={(e) => { setInputs({ ...inputs, date: e.target.value }); }} />
        </div>
        <div className="add-place-row">
          <label htmlFor={timeId}>{words.form.time}</label>
          <input id={timeId} type="time" value={inputs.time} onChange={(e) => { setInputs({ ...inputs, time: e.target.value }); }} />
        </div>
      </div>
      <p className="field-note">{formatZone(zone, instant ?? Date.now())}</p>
      {outside && (
        <p className="add-place-note">
          {outside.side === "after"
            ? words.newPlace.daysAfter(outside.days)
            : words.newPlace.daysBefore(outside.days)}
        </p>
      )}
      <div className="summary-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onBack}>{words.form.back}</button>
        <button type="button" className="secondary" onClick={onCancel}>{words.form.cancel}</button>
        {match?.by === "distance" && chosen.place === undefined && (
          <button type="button" className="secondary" disabled={saving} onClick={() => { setAsNewOf(match.place.id); }}>{words.newPlace.asNewPlace}</button>
        )}
        <button type="button" className="primary" disabled={saving || !time} onClick={add}>{outside ? words.newPlace.addAnyway : words.newPlace.add}</button>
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
  const words = useWords();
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
        <label htmlFor={nameId}>{words.form.name}</label>
        <input id={nameId} autoFocus value={name} onChange={(e) => { setName(e.target.value); }} />
      </div>
      <div className="add-place-row">
        <label htmlFor={areaId}>{words.newPlace.area}</label>
        <input id={areaId} value={area} placeholder={words.newPlace.areaHint} onChange={(e) => { setArea(e.target.value); }} />
      </div>
      <div className="add-place-when">
        <div className="add-place-row">
          <label htmlFor={dateId}>{words.form.date}</label>
          <input id={dateId} type="date" value={inputs.date} onChange={(e) => { setInputs({ ...inputs, date: e.target.value }); }} />
        </div>
        <div className="add-place-row">
          <label htmlFor={timeId}>{words.form.time}</label>
          <input id={timeId} type="time" value={inputs.time} onChange={(e) => { setInputs({ ...inputs, time: e.target.value }); }} />
        </div>
      </div>
      <p className="field-note">{formatZone(zone, instant ?? Date.now())}</p>
      {outside && (
        <p className="add-place-note">
          {outside.side === "after"
            ? words.newPlace.daysAfter(outside.days)
            : words.newPlace.daysBefore(outside.days)}
        </p>
      )}
      <div className="summary-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onBack}>{words.form.back}</button>
        <button type="button" className="secondary" onClick={onCancel}>{words.form.cancel}</button>
        <button type="button" className="primary" disabled={saving || !time || !named} onClick={add}>{outside ? words.newPlace.addAnyway : words.newPlace.add}</button>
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
const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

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
    services.reverseGeocoder.whatIsAt({ lat: point.lat, lng: point.lng }, { names: services.names }, controller.signal).then(
      (result) => { setNearby(result && { for: key, kind: "found", result }); },
      (e: unknown) => { if (!isAbort(e)) setNearby({ for: key, kind: "failed", report: errorReport(currentWords().errors.lookUpHere, e) }); },
    );
  }, [key]);
  return nearby?.for === key ? nearby : undefined;
}
