import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { readPlaceInput, searchBias, timeline, type LogId, type MapView, type NameLanguage, type PlaceCandidate, type TripContents, type Zone } from "../domain";
import type { PlaceResult, PlaceSearch, ReverseGeocoder } from "../providers";
import { ErrorNotice, errorReport, type ErrorReport } from "./ErrorNotice";
import { coordinatesText } from "./format";

/** What "Add a place" and its search field need from the rest of the app; the composition root supplies it. */
export interface PlaceServices {
  placeSearch: PlaceSearch;
  /** What is at a point picked on the map (spec/features/map.md, "What is there"). */
  reverseGeocoder: ReverseGeocoder;
  /** Which names places are looked up in. */
  names: NameLanguage;
  /** Whether the device says it has a network: searching needs one. */
  isOnline: () => boolean;
  /** The zone at a point, from the zone table, or undefined when the browser does not know it. */
  zoneAt: (lat: number, lng: number) => Zone | undefined;
}

/** What the search field needs of the screen: how it is arranged, and where the map is. */
export interface SearchControls {
  /** A phone's row, or a desktop's list beside the map. */
  arrangement: "row" | "list";
  /** Where the map is, as it last stopped; none on the plain drawing. */
  view: () => MapView | undefined;
}

/** A name to write down without a point, and the area shared beside it, if any. */
export interface ToFindStart {
  name: string;
  area: string;
}

/**
 * What the field holds, and whether it came from a paste: in "Add a place" a pasted point goes
 * straight to the confirm step, while one being typed is only offered, since "35.0, 1" is a point
 * on the way to another.
 */
export interface FieldText {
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

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/** A suggestion picked from the search field: the place it gives, and the line that places it. */
export interface FieldChoice {
  candidate: PlaceCandidate;
  line: string;
}

type PointRead = Extract<ReturnType<typeof readPlaceInput>, { kind: "point" }>;

/** A point read from a link or coordinates: hand-placed, with the link's name and address when it has them. */
export const pointChosen = (point: PointRead): FieldChoice => ({
  candidate: { lat: point.lat, lng: point.lng, name: point.name, source: "manual" },
  line: point.address ?? coordinatesText(point.lat, point.lng),
});

/**
 * The one field of "Add a place", which "Choose a place" shares (spec/features/map.md, "By name"
 * and "What a map app shares, and coordinates"; timeline.md, "Searching for the place to move
 * to"): a search by name after a pause in typing, biased around the places of `around`'s day, else
 * the trip's, else the map's view; what a map app shares and coordinates, read on the device and
 * offered as a suggestion; and the notes and warnings for what cannot be placed. `children` gets
 * the name that could be written down without a point, when nothing can be picked.
 */
export function PlaceSearchField({ contents, controls, services, around, input, autoFocus = false, onInput, onChoose, children }: {
  contents: TripContents;
  controls: SearchControls;
  services: PlaceServices;
  /** The log whose day the search is biased around. */
  around: LogId | undefined;
  input: FieldText;
  autoFocus?: boolean;
  onInput: (input: FieldText) => void;
  onChoose: (chosen: FieldChoice) => void;
  children?: (toFind: ToFindStart | undefined) => ReactNode;
}) {
  const fieldId = useId();
  const pasting = useRef(false);
  const [found, setFound] = useState<Found | undefined>();
  // The text a search has been sent for and not yet answered, so a slow service is seen to be slow.
  const [searching, setSearching] = useState<string>();
  const read = useMemo(() => readPlaceInput(input.text), [input.text]);

  /** Searching is biased around `around`'s day, else the trip, else the map's view. */
  const bias = () => {
    const day = timeline(contents.logs).find((d) => d.entries.some((e) => e.log.id === around));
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
      services.placeSearch.search(text, { bias: bias(), names: services.names }, controller.signal).then(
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
        autoFocus={autoFocus}
        value={input.text}
        onPaste={() => { pasting.current = true; }}
        onChange={(e) => {
          const pasted = pasting.current;
          pasting.current = false;
          onInput({ text: e.target.value, pasted });
        }}
      />
      {read.kind === "point" && (
        <div role="listbox" aria-label="Places" className="suggestions">
          <button type="button" role="option" aria-selected="false" className="suggestion" onClick={() => { onChoose(pointChosen(read)); }}>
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
      {children?.(toFindName === undefined ? undefined : { name: toFindName, area: address ?? "" })}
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

