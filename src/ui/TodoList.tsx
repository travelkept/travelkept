import { useMemo } from "react";
import type { PhotoLocations } from "../platform";
import { timeline, type Log, type LogId, type Photo, type PhotoId, type TodoReason } from "../domain";
import { dayColor, formatDate, formatTime, formatTimes, plural } from "./format";
import type { ShownPhoto } from "./shown-photos";

type PhotosByLog = Partial<Record<LogId, readonly ShownPhoto[]>>;

/** The groups of the list, in the order shown; a reason a newer app wrote goes in the plain one. */
const groups: { reason: TodoReason; title: string }[] = [
  { reason: "no-place", title: "No place" },
  { reason: "time-from-file", title: "Time may be wrong" },
  { reason: "other", title: "To do" },
];

/**
 * Why a log is on the list, in words, never only as a badge: one line per reason its photos have.
 * Photos without a place say whether the device removed their location or they never had one.
 */
function why(reason: TodoReason, photos: readonly ShownPhoto[], locations: PhotoLocations): string[] {
  switch (reason) {
    case "no-place": {
      const stripped = photos.some((p) => p.coords === "stripped");
      const absent = photos.length === 0 || photos.some((p) => p.coords !== "stripped");
      return [...(stripped ? [locations === "kept" ? "Location removed before it reached this phone" : "Location removed by the phone"] : []), ...(absent ? ["No location"] : [])];
    }
    case "time-from-file":
      return ["No time in the photo, so the time the file was saved is used"];
    case "other":
      return ["Marked by a newer version of the app"];
  }
}

const onList = (log: Log) => (log.todo ?? []).length > 0;

/** Whether an import put any of the photos it added, those `isNew` names, on the list. */
export function addsTodo(logs: readonly Log[], photos: readonly Photo[], isNew: (id: PhotoId) => boolean): boolean {
  const listed = new Set(logs.filter(onList).map((l) => l.id));
  return photos.some((p) => isNew(p.id) && listed.has(p.logId));
}

/**
 * How many photos `logs` put on the list: counts of things to do count photos
 * (spec/features/photo-import.md, "After import"). A listed log without photos counts once, so
 * the list stays reachable.
 */
function photoCount(logs: readonly Log[], photos: PhotosByLog): number {
  return logs.reduce((n, l) => n + Math.max(1, photos[l.id]?.length ?? 0), 0);
}

/** How many photos are on the to-do list. */
export const todoCount = (logs: readonly Log[], photos: PhotosByLog) => photoCount(logs.filter(onList), photos);

/**
 * The to-do list (spec/features/photo-import.md, "After import"): what the import left for the
 * user, one row per log with all its photos, grouped by reason, each group in time order. For
 * reading until editing exists.
 */
export function TodoList({ tripName, logs, photos, locations, onBack }: {
  tripName: string;
  logs: Log[];
  photos: PhotosByLog;
  /** What this device lets an import know of locations, which words the reason for a removed one. */
  locations: PhotoLocations;
  onBack: () => void;
}) {
  // Days are numbered over the whole trip, so a row says the same day as the timeline.
  const rows = useMemo(
    () => timeline(logs).flatMap((day) => day.entries.map(({ log, dateShift }) => ({ log, day: day.number, date: formatDate(day.date, dateShift) }))),
    [logs],
  );
  const listed = rows.filter((r) => onList(r.log));
  const total = photoCount(listed.map((r) => r.log), photos);

  return (
    <section className="todo" aria-labelledby="todo-title">
      {/* The button and the title sit side by side in the section's grid, not in a box of their
          own, so the section is the list's one container holding both. */}
      <button type="button" className="back" aria-label="Back to the trip" onClick={onBack}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <div className="todo-title">
        <h2 id="todo-title">To do</h2>
        <p>{`${String(total)} ${plural(total, "photo", "photos")} · ${tripName}`}</p>
      </div>
      <div className="todo-groups">
        {groups.map(({ reason, title }) => {
          const inGroup = listed.filter((r) => r.log.todo?.includes(reason));
          if (inGroup.length === 0) return null;
          return (
            <section key={reason} className="todo-group">
              <h3>{`${title} · ${String(photoCount(inGroup.map((r) => r.log), photos))}`}</h3>
              <ul>
                {inGroup.map(({ log, day, date }) => {
                  const own = photos[log.id] ?? [];
                  // Only this group's reason: each group answers why the row is in it, and a log on
                  // the list for two reasons already shows in both groups.
                  const reasons = why(reason, own, locations);
                  return (
                    <li key={log.id} className="todo-row">
                      <PhotoMosaic photos={own} />
                      <span className="todo-text">
                        <span className="todo-day">
                          <span className="day-dot" style={{ background: dayColor(day) }} aria-hidden="true" />
                          {`Day ${String(day)} · ${date}`}
                        </span>
                        <span className="todo-time">{own.length > 0 ? formatTimes(log.time, own[own.length - 1]?.time ?? log.time) : formatTime(log)}</span>
                        {reasons.map((line) => (
                          <span key={line} className="todo-why">{line}</span>
                        ))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Up to four tiles in one fixed square, so every row is the same height: one photo fills it, two
 * sit side by side, three put the first on the left, four make a grid, and more turn the last
 * tile into "+N".
 */
function PhotoMosaic({ photos }: { photos: readonly { url?: string | undefined }[] }) {
  const shown = photos.length > 4 ? photos.slice(0, 4) : photos;
  const more = photos.length - 3;
  return (
    <span className={`todo-photos tiles-${String(Math.max(1, shown.length))}`}>
      {shown.length === 0 && <span className="todo-tile" aria-hidden="true" />}
      {shown.map((p, i) => {
        const last = photos.length > 4 && i === 3;
        return (
          <span key={String(i)} className="todo-tile">
            {p.url ? <img src={p.url} alt="" /> : null}
            {last && <span className="todo-more" aria-label={`${String(more)} more photos`}>{`+${String(more)}`}</span>}
          </span>
        );
      })}
    </span>
  );
}
