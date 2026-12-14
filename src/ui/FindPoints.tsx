import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { findListText, localDate, nearestPlace, placesToFind, readFoundPoints, type FoundPoint, type LogId, type ToFindRow, type TripContents } from "../domain";
import { canCopyText, copyText } from "../platform";
import { formatDate, formatDistance, plural } from "./format";
import { placeName } from "./log-parts";
import type { LatLng } from "./map-parts";
import type { ScreenControls } from "./TripScreen";

/** A point the user accepted, where the pin was left. */
export interface AcceptedPoint {
  row: LogId;
  lat: number;
  lng: number;
}

const NO_LIST = "No list of points found in this answer.";

/** What the sheet is showing; the check and what follows keep their own state. */
type Step = { kind: "list" } | { kind: "answer"; copied: boolean } | { kind: "check"; points: FoundPoint[] } | { kind: "done"; added: number; left: number };

/**
 * "Find points with an assistant" (spec/features/map.md, "Finding points with an assistant"): the
 * list of places to copy to an assistant, its answer or a Google Takeout file, the check of each
 * point on the map, and what was added. Nothing is applied until the check ends. A sheet on a phone,
 * in the list's place on a desktop, as "Add a place" is.
 */
export function FindPoints({ contents, controls, working, onApply, onClose }: {
  contents: TripContents;
  controls: ScreenControls;
  /** The trip has work running: checking waits for it. */
  working: boolean;
  /** Applies the accepted points and saves the trip once; false when the save failed, which the page has reported. */
  onApply: (accepted: AcceptedPoint[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const rows = useMemo(() => placesToFind(contents), [contents]);
  const [step, setStep] = useState<Step>({ kind: "list" });
  // The accepted points are being saved: the sheet stays until the save ends, by Close or Escape alike.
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
      <h2 id={titleId}>Find points with an assistant</h2>
      {step.kind === "list" && <ListStep rows={rows} onAnswer={(copied) => { setStep({ kind: "answer", copied }); }} onClose={onClose} />}
      {step.kind === "answer" && (
        <AnswerStep
          rows={rows}
          working={working}
          copied={step.copied}
          onBack={() => { setStep({ kind: "list" }); }}
          onCheck={(points) => { setStep({ kind: "check", points }); }}
          onClose={onClose}
        />
      )}
      {step.kind === "check" && (
        <Check
          points={step.points}
          rows={rows}
          contents={contents}
          controls={controls}
          panel={panel}
          working={working}
          saving={saving}
          onSaving={setSaving}
          onApply={onApply}
          // Counted from the rows as they were before the save, which takes the added ones off the list.
          onDone={(added) => { setStep({ kind: "done", added, left: rows.length - added }); }}
          onClose={onClose}
        />
      )}
      {step.kind === "done" && (
        <>
          <p className="add-place-note" role="status">{`Done. ${String(step.added)} ${plural(step.added, "place", "places")} added. ${String(step.left)} still to find.`}</p>
          <div className="summary-actions">
            <button type="button" className="primary" onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </section>
  );
}

function ListStep({ rows, onAnswer, onClose }: {
  rows: readonly ToFindRow[];
  /** To adding the answer; `copied` when the list was just copied. */
  onAnswer: (copied: boolean) => void;
  onClose: () => void;
}) {
  const boxId = useId();
  const text = useMemo(() => findListText(rows), [rows]);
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
      <p className="add-place-note">
        An assistant with web search, such as Claude, ChatGPT or Gemini, can look these places up. Every point it gives is checked on the map before it is used, since an assistant can make up a plausible one.
      </p>
      <ul className="find-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span>{r.area ? `${r.name} · ${r.area}` : r.name}</span>
            <span className="find-date">{r.logs[0] ? formatDate(localDate(r.logs[0].time)) : ""}</span>
          </li>
        ))}
      </ul>
      <label htmlFor={boxId} className="add-place-label">Everything that leaves the app</label>
      <textarea id={boxId} className="add-place-field find-box" readOnly rows={7} value={text} />
      <p className="field-note">
        Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this and nothing else from the trip: no photos, no coordinates, not the trip's name.
      </p>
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

function AnswerStep({ rows, working, copied, onBack, onCheck, onClose }: {
  rows: readonly ToFindRow[];
  working: boolean;
  copied: boolean;
  onBack: () => void;
  onCheck: (points: FoundPoint[]) => void;
  onClose: () => void;
}) {
  const fieldId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  // A chosen file stands in for the box until something is typed.
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [unreadable, setUnreadable] = useState(false);
  const text = file?.text ?? typed;
  const reading = useMemo(() => (text.trim() === "" ? undefined : readFoundPoints(text, rows)), [text, rows]);
  const points = reading?.kind === "read" ? reading.points : [];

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
          accept=".json,.geojson,application/json,application/geo+json"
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
      {reading?.kind === "none" && <p className="add-place-note" role="status">{NO_LIST}</p>}
      {reading?.kind === "read" && (
        <p className="add-place-note" role="status">
          {`${String(points.length)} ${plural(points.length, "point", "points")} found.`}
          {reading.notFound > 0 && ` ${reading.notFound === 1 ? "1 place was" : `${String(reading.notFound)} places were`} not found.`}
          {reading.unmatched > 0 && ` ${String(reading.unmatched)} ${plural(reading.unmatched, "answer matched", "answers matched")} no place still to find.`}
        </p>
      )}
      <div className="summary-actions">
        {points.length > 0 && (
          <button type="button" className="primary" disabled={working} onClick={() => { onCheck(points); }}>{`Check ${String(points.length)} ${plural(points.length, "point", "points")}`}</button>
        )}
        <button type="button" className="secondary" onClick={onBack}>Back</button>
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </div>
    </>
  );
}

/** The check, one point at a time; the points accepted are kept here until the last, and applied at once. */
function Check({ points, rows, contents, controls, panel, working, saving, onSaving, onApply, onDone, onClose }: {
  points: readonly FoundPoint[];
  rows: readonly ToFindRow[];
  contents: TripContents;
  controls: ScreenControls;
  panel: RefObject<HTMLElement | null>;
  working: boolean;
  saving: boolean;
  onSaving: (saving: boolean) => void;
  onApply: (accepted: AcceptedPoint[]) => Promise<boolean>;
  onDone: (added: number) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [accepted, setAccepted] = useState<AcceptedPoint[]>([]);
  const point = points[index];
  const row = rows.find((r) => r.id === point?.row);
  if (!point || !row) return null;

  const decide = async (at: LatLng | undefined) => {
    const next = at ? [...accepted, { row: row.id, lat: at.lat, lng: at.lng }] : accepted;
    if (index + 1 < points.length) {
      setAccepted(next);
      setIndex(index + 1);
      return;
    }
    // Nothing to save when every point was skipped.
    if (next.length === 0) {
      onDone(0);
      return;
    }
    onSaving(true);
    const saved = await onApply(next);
    // A save that failed has been reported and leaves the trip as it was: the last point is asked again.
    onSaving(false);
    if (saved) onDone(next.length);
  };

  return (
    <CheckOne
      key={index}
      point={point}
      row={row}
      position={`${String(index + 1)} of ${String(points.length)}`}
      contents={contents}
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

function CheckOne({ point, row, position, contents, controls, panel, busy, saving, onAccept, onSkip, onClose }: {
  point: FoundPoint;
  row: ToFindRow;
  position: string;
  contents: TripContents;
  controls: ScreenControls;
  panel: RefObject<HTMLElement | null>;
  busy: boolean;
  /** The accepted points are being saved: closing waits for it. */
  saving: boolean;
  onAccept: (at: LatLng) => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  // Where the pin is: the found point, until it is dragged.
  const [at, setAt] = useState<LatLng>({ lat: point.lat, lng: point.lng });
  const { setPreview } = controls;
  useEffect(() => {
    setPreview({ lat: at.lat, lng: at.lng, clearOf: panel.current, onMove: busy ? undefined : setAt, instant: true });
  }, [at.lat, at.lng, busy]);
  // The pin goes with the check, so closing it leaves nothing on the map.
  useEffect(() => () => { setPreview(undefined); }, [setPreview]);

  const near = nearestPlace(contents.places, at);
  return (
    <>
      <p className="add-place-what">
        <strong>{row.area ? `${row.name} · ${row.area}` : row.name}</strong>
        <span>{position}</span>
      </p>
      <div className="find-facts">
        <p>{`Found: ${point.name ?? "no name given"}`}</p>
        <p>{`Source: ${point.source ?? "none given"}`}</p>
        {point.sure !== undefined && <p>{point.sure ? "Assistant sure" : "Assistant unsure"}</p>}
        {near && <p>{`${formatDistance(near.meters)} from ${placeName(near.place)}`}</p>}
      </div>
      {controls.canPick && <p className="field-note">Drag the pin to put the point exactly.</p>}
      <div className="summary-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => { onAccept(at); }}>Accept</button>
        <button type="button" className="secondary" disabled={busy} onClick={onSkip}>Skip</button>
        <button type="button" className="secondary" disabled={saving} onClick={onClose}>Close</button>
      </div>
    </>
  );
}
