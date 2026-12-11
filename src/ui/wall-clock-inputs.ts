import { instantFromWallClock, wallClockAt, type Zone } from "../domain";

const pad = (n: number) => String(n).padStart(2, "0");

/** The date and time inputs' values for an instant, read in `zone`. */
export function inputsAt(instant: number, zone: Zone): { date: string; time: string } {
  const w = wallClockAt(instant, zone);
  return { date: `${String(w.year).padStart(4, "0")}-${pad(w.month)}-${pad(w.day)}`, time: `${pad(w.hour)}:${pad(w.minute)}` };
}

/** The instant the inputs show in `zone`, read as a photo's time is; undefined while either is incomplete. */
export function instantOf(date: string, time: string, zone: Zone): number | undefined {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})/.exec(time);
  if (!d || !t) return undefined;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  return instantFromWallClock({ year, month, day, hour, minute, second: 0 }, zone);
}
