import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  defaultLogTime, instantFromWallClock, matchingPlace, outsideTrip, readPlaceInput, searchBias, timeline, wallClockAt,
  type LocalTime, type PlaceCandidate, type TripContents, type Zone,
} from "../domain";
import type { PlaceResult, PlaceSearch } from "../providers";
import { ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { formatZone, plural } from "./format";
import { placeName } from "./log-parts";
import { placeZone } from "./place-zone";
import type { ScreenControls } from "./TripScreen";

/** What "Add a place" needs from the rest of the app; the composition root supplies it. */
export interface PlaceServices {
  placeSearch: PlaceSearch;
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
  time: LocalTime;
}

/** A place picked or read, with the line that places it on the confirm step. */
interface Chosen {
  candidate: PlaceCandidate;
  line: string;
}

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

const coordinatesText = (lat: number, lng: number) => `${String(Number(lat.toFixed(6)))}, ${String(Number(lng.toFixed(6)))}`;

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/**
 * "Add a place" (spec/features/map.md, "Adding a place"): one field that searches by name, or
 * reads what a map app shares or a pair of coordinates, then a confirm step with the place, its
 * name and the log's date and time. A sheet on a phone, over the timeline on a desktop, so the
 * map behind shows where the place is.
 */
export function AddPlace({ contents, controls, services, onAdd, onClose }: {
  contents: TripContents;
  controls: ScreenControls;
  services: PlaceServices;
  /** Adds the place's log and saves the trip; failures are reported by the caller. */
  onAdd: (added: AddedPlace) => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const [chosen, setChosen] = useState<Chosen | undefined>();
  // Kept here rather than in the field step, so Back finds the field as the user left it.
  const [input, setInput] = useState<FieldText>({ text: "", pasted: false });

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  // The preview goes with the confirm step.
  const { setPreview } = controls;
  useEffect(() => {
    if (!chosen) return;
    setPreview({ lat: chosen.candidate.lat, lng: chosen.candidate.lng, clearOf: panel.current });
    return () => { setPreview(undefined); };
  }, [chosen, setPreview]);

  return (
    <section ref={panel} className="add-place" role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <h2 id={titleId}>Add a place</h2>
      {chosen
        ? (
          <Confirm
            key={`${String(chosen.candidate.lat)},${String(chosen.candidate.lng)}`}
            chosen={chosen}
            contents={contents}
            current={controls.current}
            services={services}
            onAdd={onAdd}
            // Back to the field as it was, its suggestions asked for again. Marked as typed, so a
            // pasted point is offered to pick rather than going straight back to this step.
            onBack={() => {
              setInput({ text: input.text, pasted: false });
              setChosen(undefined);
            }}
            onCancel={onClose}
          />
        )
        : <Find contents={contents} controls={controls} services={services} input={input} onInput={setInput} onChoose={setChosen} onCancel={onClose} />}
    </section>
  );
}

function Find({ contents, controls, services, input, onInput, onChoose, onCancel }: {
  contents: TripContents;
  controls: ScreenControls;
  services: PlaceServices;
  input: FieldText;
  onInput: (input: FieldText) => void;
  onChoose: (chosen: Chosen) => void;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const pasting = useRef(false);
  const [found, setFound] = useState<Found | undefined>();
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
      services.placeSearch.search(text, { bias: bias(), language: services.language }, controller.signal).then(
        (results) => { setFound({ for: text, kind: "results", results }); },
        (e: unknown) => { if (!isAbort(e)) setFound({ for: text, kind: "failed", report: errorReport("Couldn't search", e) }); },
      );
    }, input.pasted ? 0 : TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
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
  const address = read.kind === "search" ? read.address : undefined;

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
      <div className="summary-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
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

const pad = (n: number) => String(n).padStart(2, "0");

/** The date and time inputs' values for an instant, read in `zone`. */
function inputsAt(instant: number, zone: Zone): { date: string; time: string } {
  const w = wallClockAt(instant, zone);
  return { date: `${String(w.year).padStart(4, "0")}-${pad(w.month)}-${pad(w.day)}`, time: `${pad(w.hour)}:${pad(w.minute)}` };
}

/** The instant the inputs show in `zone`, read as a photo's time is; undefined while either is incomplete. */
function instantOf(date: string, time: string, zone: Zone): number | undefined {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !t) return undefined;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  return instantFromWallClock({ year, month, day, hour, minute, second: 0 }, zone);
}

function Confirm({ chosen, contents, current, services, onAdd, onBack, onCancel }: {
  chosen: Chosen;
  contents: TripContents;
  current: ScreenControls["current"];
  services: PlaceServices;
  onAdd: (added: AddedPlace) => Promise<void>;
  onBack: () => void;
  onCancel: () => void;
}) {
  const { candidate } = chosen;
  // "Add as a new place" keeps the point apart from the place nearby: it is then a new place,
  // whose name the step asks for before Add.
  const [asNewPlace, setAsNewPlace] = useState(false);
  const found = useMemo(() => matchingPlace(contents.places, candidate), [contents.places, candidate]);
  const match = asNewPlace ? undefined : found;
  const [{ zone, zoneSource }] = useState(() => placeZone(found?.place ?? candidate, services.zoneAt, contents.trip.homeZone));
  const [inputs, setInputs] = useState(() => inputsAt(defaultLogTime(contents, current, Date.now()), zone));
  const [name, setName] = useState(candidate.name ?? "");
  const [saving, setSaving] = useState(false);
  const nameId = useId(), dateId = useId(), timeId = useId();

  const instant = instantOf(inputs.date, inputs.time, zone);
  const time: LocalTime | undefined = instant === undefined ? undefined : { instant, zone, zoneSource };
  const outside = time && outsideTrip(contents, time);

  const add = () => {
    if (!time) return;
    setSaving(true);
    void onAdd({ place: { ...candidate, name: match ? candidate.name : name }, asNewPlace, time }).finally(() => { setSaving(false); });
  };

  return (
    <>
      <p className="add-place-what">
        <strong>{match ? placeName(match.place) : candidate.name || coordinatesText(candidate.lat, candidate.lng)}</strong>
        <span>{match ? "Already in this trip" : chosen.line}</span>
      </p>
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
        {match?.by === "distance" && (
          <button type="button" className="secondary" disabled={saving} onClick={() => { setAsNewPlace(true); }}>Add as a new place</button>
        )}
        <button type="button" className="primary" disabled={saving || !time} onClick={add}>{outside ? "Add anyway" : "Add"}</button>
      </div>
    </>
  );
}
