/**
 * The words of correcting a camera's clock (spec/features/photo-import.md, "Correcting a camera's
 * clock"): amounts, the to-do row's sentence, and what a correction moves.
 */
import { localDate, type LocalTime } from "../domain";
import { formatDate, formatTime, plural } from "./format";

/** What correcting would change, with places already in words; `null` is no place. */
export interface ChangeWords {
  moved: number;
  from?: string | null;
  to?: string | null;
}

/** "1 h 00 min": an amount with no direction, as the correction's own readout shows it. */
export function amountText(minutes: number): string {
  const m = Math.abs(minutes);
  return `${String(Math.floor(m / 60))} h ${String(m % 60).padStart(2, "0")} min`;
}

/** "+1 h 00 min", "−0 h 30 min": a correction, behind positive. The minus is a minus sign, not a hyphen. */
export function formatCorrection(minutes: number): string {
  return `${minutes < 0 ? "−" : "+"}${amountText(minutes)}`;
}

/** "1 hour", "1 hour 25 minutes", "25 minutes", whichever way. */
export function aboutDuration(minutes: number): string {
  const m = Math.abs(minutes);
  const [hours, rest] = [Math.floor(m / 60), m % 60];
  const parts = [...(hours > 0 ? [`${String(hours)} ${plural(hours, "hour", "hours")}`] : []), ...(rest > 0 || hours === 0 ? [`${String(rest)} ${plural(rest, "minute", "minutes")}`] : [])];
  return parts.join(" ");
}

/** Whether the change says where the photos are now and where they would be, both. */
const isPair = (c: ChangeWords): c is { moved: number; from: string | null; to: string | null } => c.from !== undefined && c.to !== undefined;

/** The to-do row's sentence. */
export function clockRowReason(shiftMinutes: number, change: ChangeWords): string {
  const side = shiftMinutes > 0 ? "before" : "after";
  const start = `Its photos sit about ${aboutDuration(shiftMinutes)} ${side} the phone's photos at the same places, `;
  const n = change.moved;
  if (n === 0) return `${start}so they are out of order with the phone's photos.`;
  const them = `${String(n)} of them`;
  const [is, has] = n === 1 ? ["is", "has"] : ["are", "have"];
  if (!isPair(change)) return `${start}so ${them} ${is} at the wrong place.`;
  if (change.from === null) return `${start}so ${them} ${has} no place instead of ${change.to ?? ""}.`;
  if (change.to === null) return `${start}so ${them} ${is} in ${change.from} instead of having no place.`;
  return `${start}so ${them} ${is} in ${change.from} instead of ${change.to}.`;
}

/** The dialog's "12 photos move from Nara Park to Kasuga-taisha"; undefined when none changes place. */
export function clockMoveLine(change: ChangeWords): string | undefined {
  const n = change.moved;
  if (n === 0) return undefined;
  const photos = `${String(n)} ${plural(n, "photo", "photos")}`;
  const [moves, has, leaves, changes] = n === 1 ? ["moves", "has", "leaves", "changes"] : ["move", "have", "leave", "change"];
  if (!isPair(change)) return `${photos} ${changes} place`;
  if (change.from === null) return `${photos} ${has} no place now and ${moves} to ${change.to ?? ""}`;
  if (change.to === null) return `${photos} ${leaves} ${change.from} and ${has} no place`;
  return `${photos} ${moves} from ${change.from} to ${change.to}`;
}

/** "Tue 20 Oct 09:40 → 10:40", the day again when it changes. */
export function beforeAfterLine(before: LocalTime, after: LocalTime): string {
  const [dayBefore, dayAfter] = [localDate(before), localDate(after)];
  const start = `${formatDate("en", dayBefore)} ${formatTime("en", { time: before })}`;
  const end = dayBefore === dayAfter ? formatTime("en", { time: after }) : `${formatDate("en", dayAfter)} ${formatTime("en", { time: after })}`;
  return `${start} → ${end}`;
}

/** What "Camera clocks…" says of a camera's clock: its correction, or that it is the one the others are compared to. */
export function clockStatus(reference: boolean, correction: number | undefined): string {
  const own = correction === undefined ? undefined : correction === 0 ? "clock is right" : formatCorrection(correction);
  if (reference) return own === undefined ? "the clock the others are compared to" : `the clock the others are compared to · ${own}`;
  return own ?? "clock not corrected";
}
