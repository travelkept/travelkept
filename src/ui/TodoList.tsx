import { useMemo } from "react";
import { timeline, type Log, type LogId, type TodoReason } from "../domain";
import { dayColor, formatDate, formatTime } from "./format";

/** The groups of the list, in the order shown; a reason a newer app wrote goes in the plain one. */
const groups: { reason: TodoReason; title: string }[] = [
  { reason: "no-place", title: "No place" },
  { reason: "time-from-file", title: "Time may be wrong" },
  { reason: "other", title: "To do" },
];

/** Why a row is in its group, in words, never only as a badge. */
function why(reason: TodoReason, stripped: boolean): string {
  switch (reason) {
    case "no-place":
      return stripped ? "Location removed by the phone" : "No location";
    case "time-from-file":
      return "No time in the photo, so the time the file was saved is used";
    case "other":
      return "Marked by a newer version of the app";
  }
}

/** How many logs are on the to-do list. */
export const todoCount = (logs: readonly Log[]) => logs.filter((l) => (l.todo ?? []).length > 0).length;

/**
 * The to-do list (spec/features/photo-import.md, "After import"): what the import left for the
 * user, grouped by reason, each group in time order. For reading until editing exists.
 */
export function TodoList({ tripName, logs, photos, stripped, onBack }: {
  tripName: string;
  logs: Log[];
  photos: Partial<Record<LogId, string[]>>;
  /** Logs whose photo had its coordinates removed by the device. */
  stripped: ReadonlySet<LogId>;
  onBack: () => void;
}) {
  // Days are numbered over the whole trip, so a row says the same day as the timeline.
  const rows = useMemo(
    () => timeline(logs).flatMap((day) => day.entries.map(({ log, dateShift }) => ({ log, day: day.number, date: formatDate(day.date, dateShift) }))),
    [logs],
  );
  const listed = rows.filter((r) => (r.log.todo ?? []).length > 0);

  return (
    <section className="todo" aria-labelledby="todo-title">
      {/* The button and the title sit side by side in the section's grid, not in a box of their
          own, so the section is the list's one container holding both. */}
      <button type="button" className="back" aria-label="Back to the trip" onClick={onBack}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <div className="todo-title">
        <h2 id="todo-title">To do</h2>
        <p>{`${String(listed.length)} ${listed.length === 1 ? "photo" : "photos"} · ${tripName}`}</p>
      </div>
      <div className="todo-groups">
        {groups.map(({ reason, title }) => {
          const inGroup = listed.filter((r) => r.log.todo?.includes(reason));
          if (inGroup.length === 0) return null;
          return (
            <section key={reason} className="todo-group">
              <h3>{`${title} · ${String(inGroup.length)}`}</h3>
              <ul>
                {inGroup.map(({ log, day, date }) => {
                  const cover = photos[log.id]?.[0];
                  return (
                    <li key={log.id} className="todo-row">
                      {cover ? <img className="todo-photo" src={cover} alt="" /> : <span className="todo-photo" aria-hidden="true" />}
                      <span className="todo-text">
                        <span className="todo-day">
                          <span className="day-dot" style={{ background: dayColor(day) }} aria-hidden="true" />
                          {`Day ${String(day)} · ${date}`}
                        </span>
                        <span className="todo-time">{formatTime(log)}</span>
                        <span className="todo-why">{why(reason, stripped.has(log.id))}</span>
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
