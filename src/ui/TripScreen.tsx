import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { timeline, type Day, type EstimateKind, type Entry, type Log, type LogId, type Place, type PlaceId } from "../domain";
import { dayColor, formatDate, formatTime, formatTimes, withAlpha, formatSpan, plural } from "./format";
import { fitToBox, type Box } from "./map-fit";
import { coverIndex, type ShownPhoto } from "./shown-photos";

/** What the trip screen shows: each log's photos in time order. */
export interface TripView {
  name: string;
  places: Place[];
  logs: Log[];
  photos: Partial<Record<LogId, ShownPhoto[]>>;
}

interface Card {
  entry: Entry;
  day: Day;
  place: Place | undefined;
  photos: ShownPhoto[];
}

/** The card's cover photo, if it has any. */
const coverOf = (card: Card): ShownPhoto | undefined => card.photos[coverIndex(card.photos)];

/** "12:12 – 12:25" from the first photo to the last, or the log's own time without photos. */
function cardTimes(card: Card): string {
  const last = card.photos.at(-1);
  return last ? formatTimes(card.entry.log.time, last.time) : formatTime(card.entry.log);
}

/** "1 of 4 estimated", when the log holds photos placed by estimate. */
function estimatedCount(card: Card): string | undefined {
  const n = card.photos.filter((p) => p.estimated !== undefined).length;
  return n > 0 ? `${String(n)} of ${String(card.photos.length)} estimated` : undefined;
}

function placeName(place: Place | undefined): string {
  if (!place) return "Note";
  return place.name ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`;
}

/** Layout D on a phone (spec/features/timeline.md, "Layout"): map above, day-grouped cards below. */
/**
 * `tools` are the trip's actions, shown over the map. `back`, the way to the trip list, and `menu` sit beside the trip's title. `panel`, such as the to-do list, takes the
 * timeline's place while it is open: beside the map on a desktop, over everything on a phone.
 */
export function TripScreen({ trip, tools, menu, panel, back }: { trip: TripView; tools?: ReactNode; menu?: ReactNode; panel?: ReactNode; back?: ReactNode }) {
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
  // While the row scrolls to a selected pin, the selection is the current log, not the cards
  // scrolled past, nor the card nearest the middle when that log cannot reach it. The hold ends
  // when that scroll ends or the user scrolls by hand.
  const holding = useRef(false);
  const release = () => { holding.current = false; };

  // The timeline is a row of cards on a phone and a list on a desktop; the stylesheet decides.
  const isList = () => strip.current !== null && getComputedStyle(strip.current).flexDirection === "column";

  // On a phone the current log is the card nearest the middle of the row. On a desktop the list
  // sits beside the map, so scrolling it leaves the current log alone; opening an entry or
  // selecting a pin changes it (spec/features/timeline.md, "Following the map").
  const onScroll = () => {
    const row = strip.current;
    if (!row || holding.current || isList()) return;
    const box = row.getBoundingClientRect();
    let best: { id: string; distance: number } | undefined;
    for (const el of row.querySelectorAll<HTMLElement>("[data-log-id]")) {
      const r = el.getBoundingClientRect();
      const distance = Math.abs(r.left + r.width / 2 - (box.left + box.width / 2));
      if (!best || distance < best.distance) best = { id: el.dataset.logId ?? "", distance };
    }
    if (best && best.id !== currentId) setCurrentId(best.id as LogId);
  };

  // Selecting a marker scrolls the timeline to the first log at that place.
  const showPlace = (placeId: PlaceId) => {
    const first = cards.find((c) => c.place?.id === placeId);
    if (!first) return;
    holding.current = true;
    strip.current
      ?.querySelector(`[data-log-id="${first.entry.log.id}"]`)
      ?.scrollIntoView(isList() ? { behavior: "smooth", block: "center" } : { behavior: "smooth", inline: "center", block: "nearest" });
    setCurrentId(first.entry.log.id);
    // With a log open, the map highlights the open one, so the selection must move it too.
    if (openId !== undefined) setOpenId(first.entry.log.id);
  };

  const current = cards.find((c) => c.entry.log.id === currentId);
  const open = cards.find((c) => c.entry.log.id === openId);

  return (
    <div className={open ? "trip open" : "trip"}>
      <header className="trip-bar">
        {back}
        <div className="trip-title">
          <h1>{trip.name}</h1>
          <span>
            {days.length > 0 ? formatSpan(days[0]?.date ?? "", days.at(-1)?.date ?? "") : "No logs yet"}
            {` · ${String(trip.logs.length)} ${plural(trip.logs.length, "log", "logs")}`}
          </span>
        </div>
        {menu}
      </header>

      <MapPlaceholder cards={cards} current={open ?? current} compact={open !== undefined} onSelect={showPlace} />

      {tools && <div className="trip-tools">{tools}</div>}

      {panel ?? <div ref={strip} className="strip" role="region" aria-label="Logs by day" onScroll={onScroll} onScrollEnd={release} onWheel={release} onTouchStart={release} onKeyDown={release}>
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

      {open && !panel && <LogSheet key={open.entry.log.id} card={open} onClose={() => { setOpenId(undefined); }} />}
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
  const cover = coverOf(card);
  return (
    <button
      type="button"
      className={`card${current ? " current" : ""}${cover?.url ? "" : " plain"}`}
      data-log-id={card.entry.log.id}
      style={{ backgroundImage: cover?.url ? `url("${cover.url}")` : undefined, borderColor: current ? dayColor(card.day.number) : undefined }}
      onClick={onOpen}
    >
      <Marks card={card} />
      <span className="card-text">
        <span className="card-title">{placeName(card.place)}</span>
        <span className="card-meta">
          <span>{cardTimes(card)}</span>
          <ShiftMark card={card} />
          {card.photos.length > 0 && <span className="photo-count">{`${String(card.photos.length)} ${plural(card.photos.length, "photo", "photos")}`}</span>}
        </span>
      </span>
    </button>
  );
}

/** The dashed ring that marks a photo placed by estimate, wherever it is shown. */
function EstimateRing() {
  return (
    <svg className="estimate-ring" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /></svg>
  );
}

/**
 * What the import left on a log (spec/features/timeline.md, "Reviewing imported logs"): how many
 * of its photos were estimated, and whether it is on the to-do list. Marks are recorded at import,
 * so a log written by hand never has one.
 */
function Marks({ card }: { card: Card }) {
  const todo = (card.entry.log.todo ?? []).length > 0;
  const estimated = estimatedCount(card);
  if (estimated === undefined && !todo) return null;
  return (
    <span className="marks">
      {estimated !== undefined && (
        <span className="mark mark-estimated">
          <EstimateRing />
          {estimated}
        </span>
      )}
      {todo && <span className="mark mark-todo">To do</span>}
    </span>
  );
}

/** Why a photo was placed where it is, for the tag on an estimated photo. */
function whyEstimated(kind: EstimateKind): string {
  switch (kind) {
    case "neighbours":
      return "This photo had no location. The photos taken just before it and just after it were both here, so it was placed here too.";
    case "other":
      return "This photo had no location. A newer version of the app placed it here.";
  }
}

function LogSheet({ card, onClose }: { card: Card; onClose: () => void }) {
  // It opens on the cover, the photo the card showed.
  const [shown, setShown] = useState(() => coverIndex(card.photos));
  const [explained, setExplained] = useState(false);
  const titleId = `log-${card.entry.log.id}`;
  const show = (i: number) => {
    setShown(i);
    setExplained(false);
  };

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  const photo = card.photos[shown];
  const estimated = estimatedCount(card);
  return (
    <section className="sheet" role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-body">
        {photo && (
          <div className="cover" style={{ backgroundImage: photo.url ? `url("${photo.url}")` : undefined }}>
            {photo.estimated !== undefined && (
              <>
                <button type="button" className="estimate-tag" aria-expanded={explained} onClick={() => { setExplained(!explained); }}>
                  <EstimateRing />
                  Estimated
                  <svg className="info" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></svg>
                </button>
                {explained && <p className="estimate-why" role="tooltip">{whyEstimated(photo.estimated)}</p>}
              </>
            )}
            <span className="day-tag" style={{ background: dayColor(card.day.number) }}>{`Day ${String(card.day.number)}`}</span>
            <span className="count">{`${formatTime(photo)} · ${String(shown + 1)} / ${String(card.photos.length)}`}</span>
          </div>
        )}
        <div className="sheet-head">
          <div>
            <h2 id={titleId}>{placeName(card.place)}</h2>
            <p className="when">
              {`${cardTimes(card)} · ${formatDate(card.day.date, card.entry.dateShift)}${estimated ? ` · ${estimated}` : ""}`}
              <ShiftMark card={card} long />
            </p>
          </div>
          <button type="button" className="close" onClick={onClose}>Close</button>
        </div>
        {card.entry.log.description && <p className="note">{card.entry.log.description}</p>}
        {card.photos.length > 1 && (
          <div className="thumbs">
            {card.photos.map((p, i) => (
              <button
                key={`${p.url ?? "missing"}-${String(i)}`}
                type="button"
                className={i === shown ? "thumb on" : "thumb"}
                style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                aria-label={`Show photo ${String(i + 1)}, ${formatTime(p)}${p.estimated !== undefined ? ", estimated" : ""}`}
                aria-pressed={i === shown}
                onClick={() => { show(i); }}
              >
                {p.estimated !== undefined && (
                  <span className="thumb-mark">
                    <EstimateRing />
                  </span>
                )}
              </button>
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
        // A pin shows the cover of the first log at its place (spec/features/map.md, "Overview").
        // It carries no estimate mark: a place always comes from photos with coordinates.
        const first = firstAt(p.id);
        const photo = first && coverOf(first)?.url;
        const isCurrent = current?.place?.id === p.id;
        const color = dayColor(first?.day.number ?? 1);
        const point = at.get(p.id);
        if (!point) return null;
        return (
          <button
            key={p.id}
            type="button"
            className={`pin${isCurrent ? " current" : ""}${photo ? "" : " no-photo"}`}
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
