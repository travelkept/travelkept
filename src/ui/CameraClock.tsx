import { useId, useMemo, useState } from "react";
import { cameras, correctClock, localDate, placeChange, suggestCorrection, type CameraSummary, type TripContents } from "../domain";
import { amountText, beforeAfterLine, clockMoveLine, clockStatus, formatCorrection } from "./camera-clock-words";
import { changeWords } from "./camera-rows";
import { formatDate, formatTime } from "./format";
import { useLanguage, useWords } from "./language-context";
import { Menu, MoreIcon, type MenuChoices, type MenuItem } from "./Menu";
import { Dialog } from "./TripDialogs";
import { inputsAt, instantOf } from "./wall-clock-inputs";

/** A clock can be corrected by this much either way (spec/features/photo-import.md, "Correcting a camera's clock"). */
const MAX_MINUTES = 48 * 60;
/** A suggestion and an amount this far apart do not line the photos up the same way. */
const FAR_FROM_SUGGESTION = 10;
const MINUTE_MS = 60_000;

/**
 * "Camera clocks…" (spec/features/photo-import.md, "Correcting a camera's clock"): every camera that
 * took photos in the trip, the reference first. Choosing one opens its correction; without
 * `onChoose`, where the list is for reading, or while the trip has work running, none can be chosen.
 */
export function CameraClocksDialog({ cameras: listed, onChoose, onClose }: { cameras: readonly CameraSummary[]; onChoose?: ((camera: string) => void) | undefined; onClose: () => void }) {
  const words = useWords();
  const language = useLanguage();
  return (
    <Dialog title={words.cameraClock.title} onClose={onClose} actions={<button type="button" className="secondary" onClick={onClose}>{words.form.close}</button>}>
      {listed.length === 0 ? (
        <p className="summary-aside">{words.cameraClock.none}</p>
      ) : (
        <ul className="summary-rows">
          {listed.map((c) => (
            <li key={c.camera}>
              <button type="button" className="summary-row clock-choice" disabled={!onChoose} onClick={() => { onChoose?.(c.camera); }}>
                {/* Spaces between the spans, so the button's name reads as words. */}
                <span className="summary-title">{c.camera}</span>{" "}
                <span className="summary-detail">{words.counts.photos(c.photoCount)}</span>{" "}
                <span className="summary-detail">{clockStatus(c.reference, c.correction, language)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/**
 * The trip menu where nothing can be saved (the demo): the list of cameras, for reading, and `more`,
 * what changes nothing in the trip.
 */
export function ReadOnlyCameraClocks({ cameras: listed, more }: { cameras: readonly CameraSummary[]; more: (MenuItem | MenuChoices)[] }) {
  const words = useWords();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Menu label={words.trip.menu} icon={<MoreIcon />} className="trip-menu" buttonClassName="trip-menu-button" itemsClassName="add-menu trip-menu-items" items={[{ label: words.trip.cameraClocks, onChoose: () => { setOpen(true); } }, ...more]} />
      {open && <CameraClocksDialog cameras={listed} onClose={() => { setOpen(false); }} />}
    </>
  );
}

/** The amount as the dialog holds it: how much, and which way, so "Ahead" survives 0 h 00 min. */
interface Amount {
  minutes: number;
  behind: boolean;
}
const amountOf = (signed: number): Amount => ({ minutes: Math.abs(signed), behind: signed >= 0 });
const signed = ({ minutes, behind }: Amount) => (behind ? minutes : -minutes || 0);

/**
 * "Correct a camera's clock" (spec/features/photo-import.md, "Correcting a camera's clock"): the
 * amount, from the suggestion or typed from one photo's real time, and what it would move. `onMove`
 * gets the new correction in minutes, behind positive, and is not asked for the amount it already has.
 */
export function CorrectClockDialog({ contents, camera, waiting, onMove, onClose }: {
  contents: TripContents;
  camera: string;
  /** The trip has work running: moving waits. */
  waiting: boolean;
  onMove: (offsetMinutes: number) => void;
  onClose: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const summary = useMemo(() => cameras(contents).find((c) => c.camera === camera), [contents, camera]);
  const suggestion = useMemo(() => suggestCorrection(contents, camera), [contents, camera]);
  const recorded = summary?.correction;
  const correction = recorded ?? 0;
  const first = summary?.firstPhoto;
  const movable = useMemo(() => contents.photos.filter((p) => p.camera === camera && p.timeSource === "metadata").length, [contents, camera]);

  // It opens at the suggestion when there is one and the camera has no correction yet, otherwise at its correction.
  const [amount, setAmount] = useState<Amount>(amountOf(suggestion !== undefined && recorded === undefined ? suggestion : correction));
  const total = signed(amount);
  const [typed, setTyped] = useState(first ? inputsAt(first.time.instant, first.time.zone) : { date: "", time: "" });
  const [tooFar, setTooFar] = useState(false);
  const direction = useId();

  const change = (minutes: number) => { setAmount({ ...amount, minutes: Math.min(MAX_MINUTES, Math.max(0, minutes)) }); };
  // Minutes step to the next multiple of 5 that way, carrying into the hours.
  const moreMinutes = () => { change((Math.floor(amount.minutes / 5) + 1) * 5); };
  const fewerMinutes = () => { change((Math.ceil(amount.minutes / 5) - 1) * 5); };

  const type = (date: string, time: string) => {
    setTyped({ date, time });
    const real = first && instantOf(date, time, first.time.zone);
    if (!first || real === undefined) return;
    // Both to the minute: the difference of what it says and what it was, added to the correction.
    const next = correction + Math.round((real - Math.floor(first.time.instant / MINUTE_MS) * MINUTE_MS) / MINUTE_MS);
    setTooFar(Math.abs(next) > MAX_MINUTES);
    if (Math.abs(next) <= MAX_MINUTES) setAmount(amountOf(next));
  };

  const moves = useMemo(() => {
    const corrected = correctClock(contents, camera, total, 0);
    return clockMoveLine(changeWords(language, contents, placeChange(contents, corrected, camera)), language);
  }, [contents, camera, total, language]);

  const suggests = suggestion !== undefined && Math.abs(suggestion - correction) >= FAR_FROM_SUGGESTION;
  const unchanged = total === correction;

  return (
    <Dialog
      title={words.cameraClock.correctTitle}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>{words.form.cancel}</button>
          <button type="button" className="primary" disabled={waiting || unchanged || movable === 0} onClick={() => { onMove(total); }}>{words.cameraClock.move(movable)}</button>
        </>
      }
    >
      <p className="clock-camera">{camera}</p>
      {suggestion !== undefined && suggests && (
        <div className="clock-suggest">
          <p>{suggestion >= 0 ? words.cameraClock.suggestStartBehind : words.cameraClock.suggestStartAhead}<span className="clock-amount-text">{amountText(suggestion, language)}</span>{suggestion >= 0 ? words.cameraClock.suggestEndBehind : words.cameraClock.suggestEndAhead}</p>
          <button type="button" className="secondary" onClick={() => { setAmount(amountOf(suggestion)); }}>{words.cameraClock.use(formatCorrection(suggestion, language))}</button>
        </div>
      )}
      <div className="clock-amount">
        <div className="segmented" role="radiogroup" aria-label={words.cameraClock.direction}>
          {([true, false] as const).map((behind) => (
            <label key={String(behind)} className={amount.behind === behind ? "segment on" : "segment"}>
              <input type="radio" name={direction} checked={amount.behind === behind} onChange={() => { setAmount({ ...amount, behind }); }} />
              {behind ? words.cameraClock.behind : words.cameraClock.ahead}
            </label>
          ))}
        </div>
        <output className="clock-readout" aria-label={words.cameraClock.amount}>{amountText(amount.minutes, language)}</output>
      </div>
      <div className="clock-steppers">
        <Stepper caption={words.cameraClock.hours} fewer={words.cameraClock.fewerHours} more={words.cameraClock.moreHours} fewerDisabled={amount.minutes < 60} moreDisabled={amount.minutes + 60 > MAX_MINUTES} onFewer={() => { change(amount.minutes - 60); }} onMore={() => { change(amount.minutes + 60); }} />
        <Stepper caption={words.cameraClock.minutes} fewer={words.cameraClock.fewerMinutes} more={words.cameraClock.moreMinutes} fewerDisabled={amount.minutes === 0} moreDisabled={amount.minutes >= MAX_MINUTES} onFewer={fewerMinutes} onMore={moreMinutes} />
      </div>
      {suggestion === undefined && first && (
        <div className="clock-type">
          <span className="field-label">{words.cameraClock.typeRealTime}</span>
          <p className="summary-detail">{words.cameraClock.firstPhotoShows(formatDate(language, localDate(first.time)), formatTime(language, first))}</p>
          <div className="when-inputs">
            <div>
              <label className="field-label" htmlFor={`${direction}-date`}>{words.form.date}</label>
              <input id={`${direction}-date`} type="date" value={typed.date} onChange={(e) => { type(e.target.value, typed.time); }} />
            </div>
            <div>
              <label className="field-label" htmlFor={`${direction}-time`}>{words.form.time}</label>
              <input id={`${direction}-time`} type="time" value={typed.time} onChange={(e) => { type(typed.date, e.target.value); }} />
            </div>
          </div>
          {tooFar && <p className="summary-note" role="alert">{words.cameraClock.tooFar}</p>}
        </div>
      )}
      {first && <p className="clock-moves">{beforeAfterLine(first.time, { ...first.time, instant: first.time.instant + (total - correction) * MINUTE_MS }, language)}</p>}
      {moves !== undefined && <p className="clock-moves">{moves}</p>}
      {suggestion !== undefined && Math.abs(total - suggestion) >= FAR_FROM_SUGGESTION && (
        <p className="summary-note">{words.cameraClock.stillApart}</p>
      )}
    </Dialog>
  );
}

/** One of the amount's parts, hours or minutes, with − and +. */
function Stepper({ caption, fewer, more, fewerDisabled, moreDisabled, onFewer, onMore }: {
  caption: string;
  /** The names of the − and + buttons. */
  fewer: string;
  more: string;
  fewerDisabled: boolean;
  moreDisabled: boolean;
  onFewer: () => void;
  onMore: () => void;
}) {
  return (
    <div className="clock-stepper" role="group" aria-label={caption}>
      <span className="clock-stepper-caption" aria-hidden="true">{caption}</span>
      <button type="button" className="secondary" aria-label={fewer} disabled={fewerDisabled} onClick={onFewer}>−</button>
      <button type="button" className="secondary" aria-label={more} disabled={moreDisabled} onClick={onMore}>+</button>
    </div>
  );
}
