import { useEffect, useMemo, useRef, useState } from "react";
import { timeline, type Day, type Entry, type Log, type LogId, type Place, type PlaceId } from "../domain";
import { dayColor, formatDate, formatTime, withAlpha } from "./format";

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
export function TripScreen({ trip }: { trip: TripView }) {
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

  // The current log is the card nearest the middle of the row (spec/features/timeline.md).
  const onScroll = () => {
    const row = strip.current;
    if (!row) return;
    const middle = row.getBoundingClientRect().left + row.clientWidth / 2;
    let best: { id: string; distance: number } | undefined;
    for (const el of row.querySelectorAll<HTMLElement>("[data-log-id]")) {
      const r = el.getBoundingClientRect();
      const distance = Math.abs(r.left + r.width / 2 - middle);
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
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    setCurrentId(first.entry.log.id);
  };

  const current = cards.find((c) => c.entry.log.id === currentId);
  const open = cards.find((c) => c.entry.log.id === openId);

  return (
    <div className="trip">
      <header className="trip-bar">
        <h1>{trip.name}</h1>
        <span>
          {days.length > 0 ? `${formatDate(days[0]?.date ?? "")} – ${formatDate(days.at(-1)?.date ?? "")}` : "No logs yet"}
          {` · ${String(trip.logs.length)} logs`}
        </span>
      </header>

      <MapPlaceholder cards={cards} current={open ?? current} compact={open !== undefined} onSelect={showPlace} />

      <div ref={strip} className="strip" role="region" aria-label="Logs by day" onScroll={onScroll}>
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
                  <LogCard key={card.entry.log.id} card={card} current={card.entry.log.id === currentId} onOpen={() => { setOpenId(card.entry.log.id); }} />
                ))}
            </div>
          </section>
        ))}
      </div>

      {open && <LogSheet card={open} onClose={() => { setOpenId(undefined); }} />}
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
      style={cover ? { backgroundImage: `url("${cover}")` } : undefined}
      onClick={onOpen}
    >
      <span className="card-text">
        <span className="card-title">{placeName(card.place)}</span>
        <span className="card-meta">
          <span>{formatTime(card.entry.log)}</span>
          <ShiftMark card={card} />
          {card.photos.length > 0 && <span>{`${String(card.photos.length)} photos`}</span>}
        </span>
      </span>
    </button>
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
 * a plain background, joined in log order (spec/features/map.md).
 */
function MapPlaceholder({ cards, current, compact, onSelect }: {
  cards: Card[];
  current: Card | undefined;
  compact: boolean;
  onSelect: (id: PlaceId) => void;
}) {
  const route = cards.flatMap((c) => (c.place ? [c.place] : []));
  const pins = [...new Map(route.map((p) => [p.id, p])).values()];
  // Longitudes are taken east of 0 to 360 so a trip across the date line stays in one piece.
  const east = (lng: number) => (lng + 360) % 360;
  const lats = pins.map((p) => p.lat), lngs = pins.map((p) => east(p.lng));
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const at = (p: Place) => ({
    // Inset so pins clear the trip name above and the edges.
    x: 12 + 76 * ((east(p.lng) - minLng) / (maxLng - minLng || 1)),
    y: 28 + 54 * ((maxLat - p.lat) / (maxLat - minLat || 1)),
  });
  const firstAt = (id: PlaceId) => cards.find((c) => c.place?.id === id);

  return (
    <div className={compact ? "map compact" : "map"} aria-label="Map">
      <svg className="route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline
          points={route.map((p) => `${String(at(p).x)},${String(at(p).y)}`).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="0.5 6"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {pins.map((p) => {
        const first = firstAt(p.id);
        const photo = first?.photos[0];
        const isCurrent = current?.place?.id === p.id;
        const color = dayColor(first?.day.number ?? 1);
        const { x, y } = at(p);
        return (
          <button
            key={p.id}
            type="button"
            className={`pin${isCurrent ? " current" : ""}${photo ? "" : " no-photo"}`}
            style={{ left: `${String(x)}%`, top: `${String(y)}%`, backgroundImage: photo ? `url("${photo}")` : undefined, borderColor: color, boxShadow: isCurrent ? `0 0 0 6px ${withAlpha(color, 0.35)}, 0 2px 6px rgba(0, 0, 0, 0.3)` : undefined }}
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
