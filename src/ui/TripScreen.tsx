import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { timeline, type Day, type Entry, type Log, type LogId, type Place, type PlaceId } from "../domain";
import { dayColor, formatDate, formatTime, withAlpha, formatSpan, plural } from "./format";
import { fitToBox, type Box } from "./map-fit";

/** What the trip screen shows. Photos are image URLs per log, cover first. */
export interface TripView {
  name: string;
  places: Place[];
  logs: Log[];
  photos: Partial<Record<LogId, string[]>>;
}

interface Card {
  entry: Entry;
  day: Day;
  place: Place | undefined;
  photos: string[];
}

function placeName(place: Place | undefined): string {
  if (!place) return "Note";
  return place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`;
}

/** Layout D on a phone (spec/features/timeline.md, "Layout"): map above, day-grouped cards below. */
// Height of a sticky day heading in the desktop list; matches .day-head in app.css.
const LIST_HEADING_HEIGHT = 40;

/**
 * `tools` are the trip's actions, shown over the map. `panel`, such as the to-do list, takes the
 * timeline's place while it is open: beside the map on a desktop, over everything on a phone.
 */
export function TripScreen({ trip, tools, panel }: { trip: TripView; tools?: ReactNode; panel?: ReactNode }) {
  const days = useMemo(() => timeline(trip.logs), [trip.logs]);
  const placeById = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const cards = useMemo(
    () =>
      days.flatMap((day) =>
        day.entries.map((entry): Card => ({
          entry,
          day,
          place: entry.log.placeId ? placeById.get(entry.log.placeId) : undefined,
          photos: trip.photos[entry.log.id] ?? [],
        })),
      ),
    [days, placeById, trip.photos],
  );

  const [currentId, setCurrentId] = useState<LogId | undefined>(cards[0]?.entry.log.id);
  const [openId, setOpenId] = useState<LogId | undefined>();
  const strip = useRef<HTMLDivElement>(null);

  // The timeline is a row of cards on a phone and a list on a desktop; the stylesheet decides.
  const isList = () => strip.current !== null && getComputedStyle(strip.current).flexDirection === "column";

  // The current log is the card nearest the middle of the row on a phone, and the entry nearest
  // the top of the list on a desktop (spec/features/timeline.md, "Following the map").
  const onScroll = () => {
    const row = strip.current;
    if (!row) return;
    const box = row.getBoundingClientRect();
    const list = isList();
    let best: { id: string; distance: number } | undefined;
    for (const el of row.querySelectorAll<HTMLElement>("[data-log-id]")) {
      const r = el.getBoundingClientRect();
      // In the list a day heading sticks over the top, so measure from just below it.
      const distance = list ? Math.abs(r.top - (box.top + LIST_HEADING_HEIGHT)) : Math.abs(r.left + r.width / 2 - (box.left + box.width / 2));
      if (!best || distance < best.distance) best = { id: el.dataset.logId ?? "", distance };
    }
    if (best && best.id !== currentId) setCurrentId(best.id as LogId);
  };

  // Selecting a marker scrolls the timeline to the first log at that place.
  const showPlace = (placeId: PlaceId) => {
    const first = cards.find((c) => c.place?.id === placeId);
    if (!first) return;
    strip.current
      ?.querySelector(`[data-log-id="${first.entry.log.id}"]`)
      ?.scrollIntoView(isList() ? { behavior: "smooth", block: "start" } : { behavior: "smooth", inline: "center", block: "nearest" });
    setCurrentId(first.entry.log.id);
    // With a log open, the map highlights the open one, so the selection must move it too.
    if (openId !== undefined) setOpenId(first.entry.log.id);
  };

  const current = cards.find((c) => c.entry.log.id === currentId);
  const open = cards.find((c) => c.entry.log.id === openId);

  return (
    <div className={open ? "trip open" : "trip"}>
      <header className="trip-bar">
        <h1>{trip.name}</h1>
        <span>
          {days.length > 0 ? formatSpan(days[0]?.date ?? "", days.at(-1)?.date ?? "") : "No logs yet"}
          {` · ${String(trip.logs.length)} logs`}
        </span>
      </header>

      <MapPlaceholder cards={cards} current={open ?? current} compact={open !== undefined} onSelect={showPlace} />

      {tools && <div className="trip-tools">{tools}</div>}

      {panel ?? <div ref={strip} className="strip" role="region" aria-label="Logs by day" onScroll={onScroll}>
        {days.map((day) => (
          <section key={day.number} className="day" aria-labelledby={`day-${String(day.number)}`}>
            <div className="day-head">
              <span className="day-dot" style={{ background: dayColor(day.number) }} aria-hidden="true" />
              <h2 id={`day-${String(day.number)}`} data-day>{`Day ${String(day.number)}`}</h2>
              <span>
                {formatDate(day.date)}
                {cards.find((c) => c.day === day)?.place ? ` · ${placeName(cards.find((c) => c.day === day)?.place)}` : ""}
              </span>
            </div>
            <div className="cards">
              {cards
                .filter((c) => c.day === day)
                .map((card) => (
                  <LogCard key={card.entry.log.id} card={card} current={card.entry.log.id === currentId} onOpen={() => { setOpenId(card.entry.log.id); setCurrentId(card.entry.log.id); }} />
                ))}
            </div>
          </section>
        ))}
      </div>}

      {open && !panel && <LogSheet card={open} onClose={() => { setOpenId(undefined); }} />}
    </div>
  );
}

function ShiftMark({ card, long = false }: { card: Card; long?: boolean }) {
  if (card.entry.dateShift === 0) return null;
  const date = formatDate(card.day.date, card.entry.dateShift);
  const days = `${card.entry.dateShift > 0 ? "+" : ""}${String(card.entry.dateShift)}`;
  // The sheet already shows the log's own date beside the time, so it only needs the shift.
  return <span className="shift">{long ? `${days} day` : `${date} · ${days}`}</span>;
}

function LogCard({ card, current, onOpen }: { card: Card; current: boolean; onOpen: () => void }) {
  const cover = card.photos[0];
  return (
    <button
      type="button"
      className={`card${current ? " current" : ""}${cover ? "" : " plain"}`}
      data-log-id={card.entry.log.id}
      style={{ backgroundImage: cover ? `url("${cover}")` : undefined, borderColor: current ? dayColor(card.day.number) : undefined }}
      onClick={onOpen}
    >
      <Marks log={card.entry.log} />
      <span className="card-text">
        <span className="card-title">{placeName(card.place)}</span>
        <span className="card-meta">
          <span>{formatTime(card.entry.log)}</span>
          <ShiftMark card={card} />
          {card.photos.length > 0 && <span className="photo-count">{`${String(card.photos.length)} ${plural(card.photos.length, "photo", "photos")}`}</span>}
        </span>
      </span>
    </button>
  );
}

/**
 * What the import left on a log (spec/features/timeline.md, "Reviewing imported logs"). Marks are
 * read from the log, so a log written by hand never has one.
 */
function Marks({ log }: { log: Log }) {
  const todo = (log.todo ?? []).length > 0;
  if (log.estimated === undefined && !todo) return null;
  return (
    <span className="marks">
      {log.estimated !== undefined && (
        <span className="mark mark-estimated">
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /></svg>
          Estimated
        </span>
      )}
      {todo && <span className="mark mark-todo">To do</span>}
    </span>
  );
}

function LogSheet({ card, onClose }: { card: Card; onClose: () => void }) {
  const [shown, setShown] = useState(0);
  const titleId = `log-${card.entry.log.id}`;

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  const photo = card.photos[shown];
  return (
    <section className="sheet" role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-body">
        {photo && (
          <div className="cover" style={{ backgroundImage: `url("${photo}")` }}>
            <span className="day-tag" style={{ background: dayColor(card.day.number) }}>{`Day ${String(card.day.number)}`}</span>
            <span className="count">{`${String(shown + 1)} / ${String(card.photos.length)}`}</span>
          </div>
        )}
        <div className="sheet-head">
          <div>
            <h2 id={titleId}>{placeName(card.place)}</h2>
            <p className="when">
              {`${formatTime(card.entry.log)} · ${formatDate(card.day.date, card.entry.dateShift)}`}
              <ShiftMark card={card} long />
            </p>
          </div>
          <button type="button" className="close" onClick={onClose}>Close</button>
        </div>
        {card.entry.log.description && <p className="note">{card.entry.log.description}</p>}
        {card.photos.length > 1 && (
          <div className="thumbs">
            {card.photos.map((src, i) => (
              <button
                key={`${src}-${String(i)}`}
                type="button"
                className={i === shown ? "thumb on" : "thumb"}
                style={{ backgroundImage: `url("${src}")` }}
                aria-label={`Show photo ${String(i + 1)}`}
                aria-pressed={i === shown}
                onClick={() => { setShown(i); }}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Stands in for the real map until the map provider exists: places drawn at their coordinates on
 * a plain background with the real map's projection and scale, joined in log order
 * (spec/features/map.md).
 */
function MapPlaceholder({ cards, current, compact, onSelect }: {
  cards: Card[];
  current: Card | undefined;
  compact: boolean;
  onSelect: (id: PlaceId) => void;
}) {
  const route = cards.flatMap((c) => (c.place ? [c.place] : []));
  const pins = [...new Map(route.map((p) => [p.id, p])).values()];
  const firstAt = (id: PlaceId) => cards.find((c) => c.place?.id === id);

  // Refit whenever the map area changes size, as a real map's fit-to-bounds would. The space kept
  // clear at each edge comes from the stylesheet, which knows what overlaps the map.
  const area = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | undefined>();
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
      setBox({
        width: el.clientWidth,
        height: el.clientHeight,
        inset: { top: px("--fit-top"), right: px("--fit-side"), bottom: px("--fit-bottom"), left: px("--fit-side") },
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => { observer.disconnect(); };
  }, []);
  const fitted = box ? fitToBox(pins, box) : [];
  const at = new Map(pins.map((p, i) => [p.id, fitted[i]]));

  return (
    <div ref={area} className={compact ? "map compact" : "map"} aria-label="Map">
      <svg className="route" viewBox={`0 0 ${String(box?.width ?? 0)} ${String(box?.height ?? 0)}`} aria-hidden="true">
        <polyline
          points={route.flatMap((p) => { const q = at.get(p.id); return q ? [`${String(q.x)},${String(q.y)}`] : []; }).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="0.5 6"
        />
      </svg>
      {pins.map((p) => {
        const first = firstAt(p.id);
        const photo = first?.photos[0];
        const isCurrent = current?.place?.id === p.id;
        // The current log's place drawn with a dashed ring when only an estimate put it there.
        const estimated = isCurrent && current.entry.log.estimated !== undefined;
        const color = dayColor(first?.day.number ?? 1);
        const point = at.get(p.id);
        if (!point) return null;
        return (
          <button
            key={p.id}
            type="button"
            className={`pin${isCurrent ? " current" : ""}${estimated ? " estimated" : ""}${photo ? "" : " no-photo"}`}
            style={{ left: `${String(point.x)}px`, top: `${String(point.y)}px`, backgroundImage: photo ? `url("${photo}")` : undefined, borderColor: color, boxShadow: isCurrent ? `0 0 0 6px ${withAlpha(color, 0.35)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
            aria-label={placeName(p)}
            aria-current={isCurrent ? "location" : undefined}
            onClick={() => { onSelect(p.id); }}
          />
        );
      })}
      <span className="map-note">Map placeholder</span>
    </div>
  );
}
