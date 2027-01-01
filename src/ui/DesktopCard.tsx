import { memo, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { CoverTarget, LogId, PhotoId } from "../domain";
import { ChangeCover, type CoverState } from "./CoverPicker";
import { dayColor } from "./format";
import { useLanguage, useWords } from "./language-context";
import { cardTimes, ChoiceBox, EstimateRing, EstimateTag, Marks, photoLabel, logTitle, NoPoint, photoPosition, SetByYou, ShiftMark, thumbLabel, type Card, type Choice } from "./log-parts";
import { usePreferredPhotos } from "./preferred-photos";
import { coverIndex, coversFirst, type ShownPhoto } from "./shown-photos";

/** One transparent pixel. An image with no source would show its text alternative instead. */
const CLEAR_PICTURE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** A photo shown large, or a plain tile saying so when its copy did not load; it still counts. */
export function LargePhoto({ photos, index, near = true, onOpen }: { photos: readonly ShownPhoto[]; index: number; near?: boolean; onOpen?: () => void }) {
  const language = useLanguage();
  const words = useWords();
  const photo = photos[index];
  const label = photoLabel(photos, index, language);
  // NOTE: an image rather than a button around it, so assistive technology still meets a photo with
  // its text alternative; Enter and Space open it from the keyboard as a button would.
  const open = onOpen && {
    tabIndex: 0,
    onClick: onOpen,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      onOpen();
    },
  };
  if (!photo?.url && photo?.loading !== true) {
    return <div className="large-photo photo-missing" role="img" aria-label={label} {...open}>{words.photo.notLoaded}</div>;
  }
  // Still loading, it is the same image with a clear picture, so the plain background behind it
  // shows with no words, and focus or a press on it is not lost when the photo arrives.
  return <img className="large-photo" src={near ? photo.url ?? CLEAR_PICTURE : undefined} alt={label} loading="lazy" decoding="async" {...open} />;
}

/**
 * Whether the element has come near the view of the list it scrolls in, and stays so once it has.
 * The browser's own lazy loading was found to load the local copies of cards far down the list
 * all the same, and decoding dozens of large photos at once would stall it, so a card only hands
 * its photos to the browser as it comes within a few screens of being seen. `margin` is how far
 * that is, above and below.
 */
export function useNear(el: RefObject<HTMLElement | null>, margin = "1500px"): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const target = el.current;
    if (!target || near) return;
    const watch = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) setNear(true);
    }, { root: target.closest(".strip"), rootMargin: `${margin} 0px` });
    watch.observe(target);
    return () => { watch.disconnect(); };
  }, [el, near, margin]);
  return near;
}

/** How close to the view a desktop's card is when its photos are loaded ahead of the others. */
export const IN_VIEW = "200px";

/**
 * The photo a card or sheet shows: the cover, also as it changes while photos load, until the user
 * moves through the photos, here or in the viewer open on them. `picks` counts the covers chosen
 * in the picker: each one brings the new cover back into view.
 */
export function useShownPhoto(photos: readonly ShownPhoto[], viewedIndex: number | undefined, cover: PhotoId | undefined, picks: number): [number, (i: number) => void] {
  // Mounted under an open viewer, as when the window changes size, it has been moved through if
  // the viewer is not on the cover.
  const [chosen, setChosen] = useState(() => (viewedIndex === coverIndex(photos, cover) ? undefined : viewedIndex));
  const [viewed, setViewed] = useState(viewedIndex);
  const [picked, setPicked] = useState(picks);
  if (picks !== picked) {
    setPicked(picks);
    setChosen(undefined);
  }
  if (viewedIndex !== viewed) {
    setViewed(viewedIndex);
    // Opening the viewer is no move; a step inside it is.
    if (viewed !== undefined && viewedIndex !== undefined) setChosen(viewedIndex);
  }
  // An import can take photos away from the log, so the chosen one may be past the end now.
  return [Math.max(0, Math.min(viewedIndex ?? chosen ?? coverIndex(photos, cover), photos.length - 1)), setChosen];
}

/**
 * Previous and next over a log's photos shown large. Each is hidden at its end, since the photos do
 * not wrap around (spec/features/timeline.md, "Layout"); a single photo has neither.
 */
export function PhotoSteps({ photos, index, onShow }: { photos: readonly ShownPhoto[]; index: number; onShow: (i: number) => void }) {
  const words = useWords();
  return (
    <>
      {index > 0 && (
        <button type="button" className="step prev" aria-label={words.photo.previous} onClick={() => { onShow(index - 1); }}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
      )}
      {index < photos.length - 1 && (
        <button type="button" className="step next" aria-label={words.photo.next} onClick={() => { onShow(index + 1); }}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      )}
    </>
  );
}

/**
 * A desktop card's photos, a log's or a group's: the one shown large with previous and next, and
 * the thumbnails under it.
 */
export function CardPhotos({ photos, index, near, position, onShow, onOpen, cover }: {
  photos: readonly ShownPhoto[];
  index: number;
  near: boolean;
  /** What is said over the large photo of where it stands. */
  position: string;
  onShow: (i: number) => void;
  onOpen: () => void;
  /** The "Change cover" button over the large photo. */
  cover: ReactNode;
}) {
  const language = useLanguage();
  const photo = photos[index];
  return (
    <div className="log-photos">
      <div className="log-photo">
        <LargePhoto photos={photos} index={index} near={near} onOpen={onOpen} />
        {photo?.estimated !== undefined && <EstimateTag key={index} kind={photo.estimated} />}
        <PhotoSteps photos={photos} index={index} onShow={onShow} />
        <span className="count">{position}</span>
        {cover}
      </div>
      {photos.length > 1 && (
        <div className="log-thumbs">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === index ? "thumb on" : "thumb"}
              aria-label={thumbLabel(p, i, language)}
              aria-pressed={i === index}
              onClick={() => { onShow(i); }}
            >
              {p.url && <img src={near ? p.url : undefined} alt="" loading="lazy" decoding="async" />}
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
  );
}

/**
 * A log on a desktop, shown in full (spec/features/timeline.md, "Layout"): there is nothing to
 * open. It keeps its own shown photo, starting on the cover, so moving through one card's photos
 * re-renders that card alone; it is memoized for the same reason, since a trip can hold many.
 * `viewedIndex` is the photo the viewer shows while it is open on this log, which the card follows.
 */
export const DesktopCard = memo(function DesktopCard({ card, current, viewedIndex, onSelect, onView, edit, onEdit, form, heading, choice, onToggle, coverState, coverPicks, onChangeCover }: {
  card: Card;
  current: boolean;
  viewedIndex: number | undefined;
  onSelect: (id: LogId) => void;
  onView: (id: LogId, index: number) => void;
  /** Whether Edit is offered, and whether it waits. */
  edit: "none" | "wait" | "ready";
  onEdit: (id: LogId) => void;
  /** The edit form, while this card's log is being edited: it takes the card's place of reading. */
  form: ReactNode;
  /** What the card is called while its form is open: the title typed in it. */
  heading: string | undefined;
  /** While logs are chosen: a click ticks the card instead of making it current. */
  choice: Choice | undefined;
  onToggle: ((id: LogId) => void) | undefined;
  coverState: CoverState;
  coverPicks: number;
  onChangeCover: (target: CoverTarget, button: HTMLElement) => void;
}) {
  const language = useLanguage();
  const words = useWords();
  const id = card.entry.log.id;
  const photos = card.photos;
  const self = useRef<HTMLElement>(null);
  const near = useNear(self);
  usePreferredPhotos(useNear(self, IN_VIEW) ? "in view" : "", () => coversFirst([photos], new Set(card.entry.log.cover === undefined ? [] : [card.entry.log.cover])));
  const [shown, setShown] = useShownPhoto(photos, viewedIndex, card.entry.log.cover, coverPicks);
  const photo = photos[shown];

  // A click anywhere on the card makes it current, except on its photo controls, which act on the
  // photos alone, and on its buttons, which do their own thing.
  const onClick = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("button, input, .log-photos, .edit-form")) return;
    choose();
  };
  const choose = () => {
    if (choice === undefined) onSelect(id);
    else onToggle?.(id);
  };

  return (
    <article
      ref={self}
      className={`log-card${current ? " current" : ""}`}
      data-log-id={id}
      aria-current={current ? "true" : undefined}
      style={current ? { outlineColor: dayColor(card.day.number) } : undefined}
      onClick={onClick}
    >
      <Marks card={card} />
      <div className="card-head">
        {choice !== undefined && <ChoiceBox card={card} choice={choice} onToggle={onToggle} />}
        <button type="button" className="card-title" onClick={choose}>{heading ?? logTitle(card, language)}</button>
        {!form && edit !== "none" && <button type="button" className="edit-button" disabled={edit === "wait"} onClick={() => { onEdit(id); }}>{words.card.edit}</button>}
      </div>
      {!form && (
        <span className="card-meta">
          <span>{cardTimes(card, language)}</span>
          <NoPoint card={card} />
          <SetByYou card={card} />
          <ShiftMark card={card} />
          {photos.length > 0 && <span className="photo-count">{words.counts.photos(photos.length)}</span>}
        </span>
      )}
      {form}
      {!form && card.entry.log.description && <p className="log-note">{card.entry.log.description}</p>}
      {!form && photo && <CardPhotos photos={photos} index={shown} near={near} position={photoPosition(photos, shown, language)} onShow={setShown} onOpen={() => { onView(id, shown); }} cover={<ChangeCover state={coverState} onOpen={(button) => { onChangeCover({ log: id }, button); }} />} />}
    </article>
  );
});
