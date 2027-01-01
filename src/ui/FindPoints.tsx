import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  findListText, localDate, nameListText, nameRows, nearestPlace, placesToFind, readFoundPoints, readNames, timeline,
  type FoundName, type FoundPoint, type LogId, type NameRow, type PlaceId, type ToFindRow, type TripContents,
} from "../domain";
import { canCopyText, copyText } from "../platform";
import { formatDate, formatDistance, formatTime, plural } from "./format";
import { placeName } from "./log-parts";
import type { LatLng } from "./map-parts";
import type { ScreenControls } from "./TripScreen";

/** A point the user accepted, where the pin was left. */
export interface AcceptedPoint {
  row: LogId;
  lat: number;
  lng: number;
}

/** A name the user accepted for a place to name. */
export interface AcceptedName {
  place: PlaceId;
  name: string;
}

/** What the sheet is showing; the check and what follows keep their own state. */
type Step<T> = { kind: "list" } | { kind: "answer"; copied: boolean } | { kind: "check"; items: CheckItem<T>[] } | { kind: "done"; added: number; left: number };

/** One thing to check on the map: where its pin goes, what is said about it, and what accepting it gives. */
interface CheckItem<T> {
  key: string;
  heading: string;
  at: LatLng;
  /** Whether the pin can be dragged: a found point can, a place's own point cannot. */
  movable: boolean;
  /** The lines under the heading; the pin's current place is given for those that depend on it. */
  facts: (at: LatLng) => string[];
  accept: (at: LatLng) => T;
}

/** What differs between the two uses of the sheet; the steps, copying and saving are shared. */
interface Words {
  title: string;
  intro: string;
  /** The line under the box of what leaves the app. */
  privacy: string;
  copy: string;
  noList: string;
  noun: [string, string];
  checkNoun: [string, string];
  /** "Done. 2 places added. 1 still to find." */
  done: (n: number, left: number) => string;
  /** The rest of "N answers matched no place still to ...". */
  stillTo: string;
  /** What the answer's file may be. */
  accept: string;
}

const findWords: Words = {
  title: "Find points with an assistant",
  intro: "An assistant with web search, such as Claude, ChatGPT or Gemini, can look these places up. Every point it gives is checked on the map before it is used, since an assistant can make up a plausible one.",
  privacy: "Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this and nothing else from the trip: no photos, no coordinates, not the trip's name.",
  copy: "Copy list and instructions",
  noList: "No list of points found in this answer.",
  noun: ["point", "points"],
  checkNoun: ["point", "points"],
  done: (n, left) => `Done. ${String(n)} ${plural(n, "place", "places")} added. ${String(left)} still to find.`,
  stillTo: "find",
  accept: ".json,.geojson,application/json,application/geo+json",
};

const nameWords: Words = {
  title: "Name places with an assistant",
  intro: "An assistant with web and map search, such as Claude, ChatGPT or Gemini, can suggest what each place is from where and when its photos were taken. Every name it gives is checked before it is used, since an assistant can make up a plausible one.",
  privacy: "Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this: where each place is, to about 10 metres, and when you were there. Nothing else from the trip: no photos, no names you wrote, not the trip's name.",
  copy: "Copy list and instructions",
  noList: "No list of names found in this answer.",
  noun: ["name", "names"],
  checkNoun: ["name", "names"],
  done: (n, left) => `Done. ${String(n)} ${plural(n, "place", "places")} named. ${String(left)} still to name.`,
  stillTo: "name",
  accept: ".json,application/json",
};

/** A row of the list step: what it is called and when. */
interface Listed {
  key: string;
  label: string;
  date: string;
}

/** What reading the answer gave, in the terms both modes share. */
type Reading<T> = { kind: "none" } | { kind: "read"; items: CheckItem<T>[]; notFound: number; unmatched: number };

const coordinates = (p: { lat: number; lng: number }) => `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`;

/**
 * "Find points with an assistant" (spec/features/map.md, "Finding points with an assistant") and
 * "Name places with an assistant" (spec/features/photo-import.md, "Naming places with an
 * assistant"), which is the same sheet the other way round: the list of places to copy to an
 * assistant, its answer, the check of each on the map, and what was applied. Nothing is applied
 * until the check ends. A sheet on a phone, in the list's place on a desktop, as "Add a place" is.
 */
export function FindPoints(props: {
  contents: TripContents;
  controls: ScreenControls;
  /** The trip has work running: checking waits for it. */
  working: boolean;
  onClose: () => void;
} & (
  /* Each applies what was accepted and saves the trip once; false when the save failed, which the page has reported. */
  | { mode: "find"; onApply: (accepted: AcceptedPoint[]) => Promise<boolean> }
  | { mode: "name"; onApply: (accepted: AcceptedName[]) => Promise<boolean> }
)) {
  const { contents } = props;
  const findRows = useMemo(() => (props.mode === "find" ? placesToFind(contents) : []), [contents, props.mode]);
  const names = useMemo(() => (props.mode === "name" ? nameRows(contents) : []), [contents, props.mode]);
  const days = useMemo(() => timeline(contents.logs), [contents.logs]);
  if (props.mode === "find") {
    return (
      <Sheet<AcceptedPoint>
        controls={props.controls}
        working={props.working}
        onApply={props.onApply}
        onClose={props.onClose}
        words={findWords}
        total={findRows.length}
        listed={findRows.map((r) => ({ key: r.id, label: r.area ? `${r.name} · ${r.area}` : r.name, date: r.logs[0] ? formatDate("en", localDate(r.logs[0].time)) : "" }))}
        text={findListText(findRows)}
        read={(text) => readFound(text, findRows, contents)}
      />
    );
  }
  return (
    <Sheet<AcceptedName>
      controls={props.controls}
      working={props.working}
      onApply={props.onApply}
      onClose={props.onClose}
      words={nameWords}
      total={names.length}
      listed={names.map((r) => ({ key: r.id, label: coordinates(r), date: `${formatDate("en", localDate(r.first))} ${formatTime("en", { time: r.first })}` }))}
      text={nameListText(names)}
      read={(text) => readNamed(text, names, days)}
    />
  );
}

function readFound(text: string, rows: readonly ToFindRow[], contents: TripContents): Reading<AcceptedPoint> {
  const reading = readFoundPoints(text, rows);
  if (reading.kind === "none") return reading;
  const items = reading.points.flatMap((point: FoundPoint): CheckItem<AcceptedPoint>[] => {
    const row = rows.find((r) => r.id === point.row);
    if (!row) return [];
    return [{
      key: row.id,
      heading: row.area ? `${row.name} · ${row.area}` : row.name,
      at: { lat: point.lat, lng: point.lng },
      movable: true,
      facts: (at) => {
        const near = nearestPlace(contents.places, at);
        return [
          `Found: ${point.name ?? "no name given"}`,
          `Source: ${point.source ?? "none given"}`,
          ...(point.sure !== undefined ? [point.sure ? "Assistant sure" : "Assistant unsure"] : []),
          ...(near ? [`${formatDistance("en", near.meters)} from ${placeName(near.place)}`] : []),
        ];
      },
      accept: (at) => ({ row: row.id, lat: at.lat, lng: at.lng }),
    }];
  });
  return { kind: "read", items, notFound: reading.notFound, unmatched: reading.unmatched };
}

function readNamed(text: string, rows: readonly NameRow[], days: ReturnType<typeof timeline>): Reading<AcceptedName> {
  const reading = readNames(text, rows);
  if (reading.kind === "none") return reading;
  const items = reading.names.flatMap((found: FoundName): CheckItem<AcceptedName>[] => {
    const row = rows.find((r) => r.id === found.place);
    if (!row) return [];
    const day = days.find((d) => d.entries.some((e) => e.log.placeId === row.id && e.log.time.instant === row.first.instant));
    return [{
      key: row.id,
      heading: coordinates(row),
      // The place's own point, from the user's photos: shown, never moved.
      at: { lat: row.lat, lng: row.lng },
      movable: false,
      facts: () => [
        ...(day ? [`Day ${String(day.number)} · ${formatTime("en", { time: row.first })}`] : []),
        `Name: ${found.name}`,
        ...(found.kind ? [`Kind: ${found.kind}`] : []),
        `Source: ${found.source ?? "none given"}`,
        found.sure ? "Assistant sure" : "Assistant unsure",
      ],
      accept: () => ({ place: row.id, name: found.name }),
    }];
  });
  return { kind: "read", items, notFound: reading.notFound, unmatched: reading.unmatched };
}

function Sheet<T>({ controls, working, words, total, listed, text, read, onApply, onClose }: {
  controls: ScreenControls;
  working: boolean;
  words: Words;
  /** How many places the list held, to say how many are left after the check. */
  total: number;
  listed: readonly Listed[];
  text: string;
  read: (text: string) => Reading<T>;
  onApply: (accepted: T[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const [step, setStep] = useState<Step<T>>({ kind: "list" });
  // The accepted ones are being saved: the sheet stays until the save ends, by Close or Escape alike.
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saving) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose, saving]);

  return (
    <section ref={panel} className="add-place find-points-sheet" role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <h2 id={titleId}>{words.title}</h2>
      {step.kind === "list" && <ListStep words={words} listed={listed} text={text} onAnswer={(copied) => { setStep({ kind: "answer", copied }); }} onClose={onClose} />}
      {step.kind === "answer" && (
        <AnswerStep
          words={words}
          read={read}
          working={working}
          copied={step.copied}
          onBack={() => { setStep({ kind: "list" }); }}
          onCheck={(items) => { setStep({ kind: "check", items }); }}
          onClose={onClose}
        />
      )}
      {step.kind === "check" && (
        <Check
          items={step.items}
          controls={controls}
          panel={panel}
          working={working}
          saving={saving}
          onSaving={setSaving}
          onApply={onApply}
          // Counted from the list as it was before the save, which takes the applied ones off it.
          onDone={(added) => { setStep({ kind: "done", added, left: total - added }); }}
          onClose={onClose}
        />
      )}
      {step.kind === "done" && (
        <>
          <p className="add-place-note" role="status">{words.done(step.added, step.left)}</p>
          <div className="summary-actions">
            <button type="button" className="primary" onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </section>
  );
}

function ListStep({ words, listed, text, onAnswer, onClose }: {
  words: Words;
  listed: readonly Listed[];
  text: string;
  /** To adding the answer; `copied` when the list was just copied. */
  onAnswer: (copied: boolean) => void;
  onClose: () => void;
}) {
  const boxId = useId();
  // Copying may be refused even where the browser offers it, so the box says what to do either way.
  const [refused, setRefused] = useState(false);
  const canCopy = canCopyText();
  const copy = () => {
    copyText(text).then(
      () => { onAnswer(true); },
      () => { setRefused(true); },
    );
  };
  return (
    <>
      <p className="add-place-note">{words.intro}</p>
      <ul className="find-list">
        {listed.map((r) => (
          <li key={r.key}>
            <span>{r.label}</span>
            <span className="find-date">{r.date}</span>
          </li>
        ))}
      </ul>
      <label htmlFor={boxId} className="add-place-label">Everything that leaves the app</label>
      <textarea id={boxId} className="add-place-field find-box" readOnly rows={7} value={text} />
      <p className="field-note">{words.privacy}</p>
      {(refused || !canCopy) && (
        <p className="add-place-note" role="status">{refused ? "Copying didn't work. Select the text in the box and copy it." : "This browser can't copy for you. Select the text in the box and copy it."}</p>
      )}
      <div className="summary-actions">
        {canCopy && <button type="button" className="primary" onClick={copy}>Copy list and instructions</button>}
        <button type="button" className="secondary" onClick={() => { onAnswer(false); }}>I already have an answer or a file</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
    </>
  );
}

function AnswerStep<T>({ words, read, working, copied, onBack, onCheck, onClose }: {
  words: Words;
  read: (text: string) => Reading<T>;
  working: boolean;
  copied: boolean;
  onBack: () => void;
  onCheck: (items: CheckItem<T>[]) => void;
  onClose: () => void;
}) {
  const fieldId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  // A chosen file stands in for the box until something is typed.
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [unreadable, setUnreadable] = useState(false);
  const text = file?.text ?? typed;
  const reading = text.trim() === "" ? undefined : read(text);
  const items = reading?.kind === "read" ? reading.items : [];
  const [one, many] = words.noun;

  return (
    <>
      {copied && <p className="add-place-note" role="status">Copied. Paste it into your assistant, then come back with its answer.</p>}
      <label htmlFor={fieldId} className="add-place-label">The assistant's answer</label>
      <textarea
        id={fieldId}
        className="add-place-field find-box"
        rows={5}
        autoFocus
        value={file ? "" : typed}
        placeholder={file ? file.name : "Paste its reply here"}
        onChange={(e) => { setFile(undefined); setUnreadable(false); setTyped(e.target.value); }}
      />
      <div className="find-file">
        <button type="button" className="secondary" onClick={() => { picker.current?.click(); }}>Choose a file…</button>
        {file && <span className="field-note">{file.name}</span>}
        <input
          ref={picker}
          type="file"
          accept={words.accept}
          hidden
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            // Cleared so choosing the same file again still reads it.
            e.target.value = "";
            if (!chosen) return;
            chosen.text().then(
              (content) => { setUnreadable(false); setFile({ name: chosen.name, text: content }); },
              () => { setFile(undefined); setUnreadable(true); },
            );
          }}
        />
      </div>
      {unreadable && <p className="add-place-note" role="status">That file couldn't be read.</p>}
      {reading?.kind === "none" && <p className="add-place-note" role="status">{words.noList}</p>}
      {reading?.kind === "read" && (
        <p className="add-place-note" role="status">
          {`${String(items.length)} ${plural(items.length, one, many)} found.`}
          {reading.notFound > 0 && ` ${reading.notFound === 1 ? "1 place was" : `${String(reading.notFound)} places were`} not found.`}
          {reading.unmatched > 0 && ` ${String(reading.unmatched)} ${plural(reading.unmatched, "answer matched", "answers matched")} no place still to ${words.stillTo}.`}
        </p>
      )}
      <div className="summary-actions">
        {items.length > 0 && (
          <button type="button" className="primary" disabled={working} onClick={() => { onCheck(items); }}>{`Check ${String(items.length)} ${plural(items.length, one, many)}`}</button>
        )}
        <button type="button" className="secondary" onClick={onBack}>Back</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
    </>
  );
}

/** The check, one at a time; what is accepted is kept here until the last, and applied at once. */
function Check<T>({ items, controls, panel, working, saving, onSaving, onApply, onDone, onClose }: {
  items: readonly CheckItem<T>[];
  controls: ScreenControls;
  panel: RefObject<HTMLElement | null>;
  working: boolean;
  saving: boolean;
  onSaving: (saving: boolean) => void;
  onApply: (accepted: T[]) => Promise<boolean>;
  onDone: (added: number) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [accepted, setAccepted] = useState<T[]>([]);
  const item = items[index];
  if (!item) return null;

  const decide = async (at: LatLng | undefined) => {
    const next = at ? [...accepted, item.accept(at)] : accepted;
    if (index + 1 < items.length) {
      setAccepted(next);
      setIndex(index + 1);
      return;
    }
    // Nothing to save when every one was skipped.
    if (next.length === 0) {
      onDone(0);
      return;
    }
    onSaving(true);
    const saved = await onApply(next);
    // A save that failed has been reported and leaves the trip as it was: the last one is asked again.
    onSaving(false);
    if (saved) onDone(next.length);
  };

  return (
    <CheckOne
      key={index}
      item={item}
      position={`${String(index + 1)} of ${String(items.length)}`}
      controls={controls}
      panel={panel}
      busy={saving || working}
      saving={saving}
      onAccept={(at) => { void decide(at); }}
      onSkip={() => { void decide(undefined); }}
      onClose={onClose}
    />
  );
}

function CheckOne<T>({ item, position, controls, panel, busy, saving, onAccept, onSkip, onClose }: {
  item: CheckItem<T>;
  position: string;
  controls: ScreenControls;
  panel: RefObject<HTMLElement | null>;
  busy: boolean;
  /** The accepted ones are being saved: closing waits for it. */
  saving: boolean;
  onAccept: (at: LatLng) => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  // Where the pin is: where the check began, until it is dragged.
  const [at, setAt] = useState<LatLng>(item.at);
  const { setPreview } = controls;
  useEffect(() => {
    setPreview({ lat: at.lat, lng: at.lng, clearOf: panel.current, onMove: item.movable && !busy ? setAt : undefined, instant: true });
  }, [at.lat, at.lng, busy]);
  // The pin goes with the check, so closing it leaves nothing on the map.
  useEffect(() => () => { setPreview(undefined); }, [setPreview]);

  return (
    <>
      <p className="add-place-what">
        <strong>{item.heading}</strong>
        <span>{position}</span>
      </p>
      <div className="find-facts">
        {item.facts(at).map((line) => <p key={line}>{line}</p>)}
      </div>
      {item.movable && controls.canPick && <p className="field-note">Drag the pin to put the point exactly.</p>}
      <div className="summary-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => { onAccept(at); }}>Accept</button>
        <button type="button" className="secondary" disabled={busy} onClick={onSkip}>Skip</button>
        <button type="button" className="secondary" disabled={saving} onClick={onClose}>Close</button>
      </div>
    </>
  );
}
