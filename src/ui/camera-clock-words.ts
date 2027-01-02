/**
 * The words of correcting a camera's clock (spec/features/photo-import.md, "Correcting a camera's
 * clock"): amounts, the to-do row's sentence, and what a correction moves.
 */
import { localDate, type LocalTime } from "../domain";
import { formatDate, formatTime } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

/** What correcting would change, with places already in words; `null` is no place. */
export interface ChangeWords {
  moved: number;
  from?: string | null;
  to?: string | null;
}

/** "1 h 00 min": an amount with no direction, as the correction's own readout shows it. */
export function amountText(minutes: number, language: Language = "en"): string {
  const m = Math.abs(minutes);
  return wordsFor(language).cameraClock.amountText(Math.floor(m / 60), String(m % 60).padStart(2, "0"));
}

/** "+1 h 00 min", "−0 h 30 min": a correction, behind positive. The minus is a minus sign, not a hyphen. */
export function formatCorrection(minutes: number, language: Language = "en"): string {
  return `${minutes < 0 ? "−" : "+"}${amountText(minutes, language)}`;
}

/** "1 hour", "1 hour 25 minutes", "25 minutes", whichever way. */
export function aboutDuration(language: Language, minutes: number): string {
  const words = wordsFor(language).clockRow;
  const m = Math.abs(minutes);
  const [hours, rest] = [Math.floor(m / 60), m % 60];
  const parts = [...(hours > 0 ? [words.hours(hours)] : []), ...(rest > 0 || hours === 0 ? [words.minutes(rest)] : [])];
  return parts.join(" ");
}

/** Whether the change says where the photos are now and where they would be, both. */
const isPair = (c: ChangeWords): c is { moved: number; from: string | null; to: string | null } => c.from !== undefined && c.to !== undefined;

/** The to-do row's sentence. */
export function clockRowReason(language: Language, shiftMinutes: number, change: ChangeWords): string {
  const words = wordsFor(language).clockRow;
  const start = (shiftMinutes > 0 ? words.before : words.after)(aboutDuration(language, shiftMinutes));
  const n = change.moved;
  if (n === 0) return words.outOfOrder(start);
  if (!isPair(change)) return words.wrongPlace(start, n);
  if (change.from === null) return words.noPlaceInstead(start, n, change.to ?? "");
  if (change.to === null) return words.insteadOfNone(start, n, change.from);
  return words.inInsteadOf(start, n, change.from, change.to);
}

/** The dialog's "12 photos move from Nara Park to Kasuga-taisha"; undefined when none changes place. */
export function clockMoveLine(change: ChangeWords, language: Language = "en"): string | undefined {
  const n = change.moved;
  if (n === 0) return undefined;
  const words = wordsFor(language).cameraClock;
  if (!isPair(change)) return words.changePlace(n);
  if (change.from === null) return words.fromNoPlace(n, change.to ?? "");
  if (change.to === null) return words.toNoPlace(n, change.from);
  return words.fromTo(n, change.from, change.to);
}

/** "Tue 20 Oct 09:40 → 10:40", the day again when it changes. */
export function beforeAfterLine(before: LocalTime, after: LocalTime, language: Language = "en"): string {
  const [dayBefore, dayAfter] = [localDate(before), localDate(after)];
  const start = `${formatDate(language, dayBefore)} ${formatTime(language, { time: before })}`;
  const end = dayBefore === dayAfter ? formatTime(language, { time: after }) : `${formatDate(language, dayAfter)} ${formatTime(language, { time: after })}`;
  return `${start} → ${end}`;
}

/** What "Camera clocks…" says of a camera's clock: its correction, or that it is the one the others are compared to. */
export function clockStatus(reference: boolean, correction: number | undefined, language: Language = "en"): string {
  const words = wordsFor(language).cameraClock;
  const own = correction === undefined ? undefined : correction === 0 ? words.isRight : formatCorrection(correction, language);
  if (reference) return own === undefined ? words.reference : words.referenceWith(own);
  return own ?? words.notCorrected;
}
