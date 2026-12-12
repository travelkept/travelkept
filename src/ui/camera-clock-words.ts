/**
 * The words of correcting a camera's clock (spec/features/photo-import.md, "Correcting a camera's
 * clock"). Signatures only, written with the tests; not built yet.
 */
import type { LocalTime } from "../domain";

/** What correcting would change, with places already in words; `null` is no place. */
export interface ChangeWords {
  moved: number;
  from?: string | null;
  to?: string | null;
}

function notBuilt(...args: unknown[]): never {
  throw new Error(`not built yet (${String(args.length)} arguments): spec/features/photo-import.md, "Correcting a camera's clock"`);
}

/** "+1 h 00 min", "−0 h 30 min". */
export function formatCorrection(minutes: number): string {
  return notBuilt(minutes);
}
/** "1 hour", "1 hour 25 minutes", "25 minutes", whichever way. */
export function aboutDuration(minutes: number): string {
  return notBuilt(minutes);
}
/** The to-do row's sentence. */
export function clockRowReason(shiftMinutes: number, change: ChangeWords): string {
  return notBuilt(shiftMinutes, change);
}
/** The dialog's "12 photos move from Nara Park to Kasuga-taisha"; undefined when none changes place. */
export function clockMoveLine(change: ChangeWords): string | undefined {
  return notBuilt(change);
}
/** "Tue 20 Oct 09:40 → 10:40", the day again when it changes. */
export function beforeAfterLine(before: LocalTime, after: LocalTime): string {
  return notBuilt(before, after);
}
