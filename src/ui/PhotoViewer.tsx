import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { LargePhoto, PhotoSteps } from "./DesktopCard";
import { useViewerTouch } from "./use-viewer-touch";
import { useLanguage, useWords } from "./language-context";
import { EstimateTag, photoPosition, type PhotoCaption } from "./log-parts";
import { usePreferredPhotos } from "./preferred-photos";
import type { ShownPhoto } from "./shown-photos";

/**
 * What the viewer shows: a run of photos under a title and, where there is one, a line beneath it.
 * A log's card gives its own photos; a row of the to-do list gives the photos its tiles stand for,
 * which may come from several logs.
 */
export interface PhotoRun {
  title: string;
  subtitle?: ReactNode;
  photos: readonly ShownPhoto[];
  /** For a group's photos, which stop each one is of. */
  caption?: (index: number) => PhotoCaption | undefined;
}

/**
 * A run of photos over the whole window, opened from a desktop card's main photo or a to-do row's
 * photos (spec/features/timeline.md, "Layout"). It is modal: focus stays inside, the arrow keys move
 * through the photos, and Escape or a click on the dark area around the photo closes it. Whoever opened it holds which photo is shown, so the
 * card or sheet follows and the viewer outlives a change of arrangement.
 *
 * On a phone it is black, its head shows only the photo's time and position and Close (the title
 * stays as the dialog's name for assistive technology), and touch takes the place of the step
 * buttons: swipes, pinch and double tap ("On a phone").
 */
export function PhotoViewer({ run, index, phone, onShow, onClose, coverControl }: {
  run: PhotoRun;
  index: number;
  phone: boolean;
  onShow: (i: number) => void;
  onClose: () => void;
  /** What stands before Close for the photo shown, where the opener offers a cover. */
  coverControl?: ReactNode;
}) {
  const language = useLanguage();
  const words = useWords();
  const dialog = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { photos } = run;
  const last = photos.length - 1;
  // A phone's head names the stop beside the time; a desktop's has a line under the title for it.
  const caption = run.caption?.(index);
  const position = photoPosition(photos, index, language);
  const subtitle = caption && !phone ? `${caption.stop} · ${caption.day}` : run.subtitle;
  // The photo shown loads first, then the ones a step away.
  usePreferredPhotos(photos[index]?.id ?? "", () => [index, index + 1, index - 1].flatMap((i) => photos[i]?.id ?? []));
  const touch = useViewerTouch({ enabled: phone, index, last, onShow, onClose });

  // Listened for on the document, so the keys work wherever focus is inside, and only while open.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) onShow(index - 1);
      else if (e.key === "ArrowRight" && index < last) onShow(index + 1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, [index, last, onShow, onClose]);

  useEffect(() => { close.current?.focus(); }, []);
  // Reaching an end hides the button that was pressed, which would drop focus out of the viewer.
  useEffect(() => {
    if (dialog.current && !dialog.current.contains(document.activeElement)) dialog.current.focus();
  }, [index]);
  // A cover button that went, or that waits while the choice is saved, drops focus too.
  useEffect(() => {
    const active = document.activeElement;
    if (active === document.body || active?.matches(":disabled")) dialog.current?.focus();
  });

  // Tab and Shift+Tab wrap around inside the viewer rather than reach the page behind it.
  const trapTab = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || !dialog.current) return;
    const stops = [...dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const [first, end] = [stops[0], stops.at(-1)];
    if (!first || !end) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog.current)) {
      e.preventDefault();
      end.focus();
    } else if (!e.shiftKey && (active === end || active === dialog.current)) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <section ref={dialog} className={phone ? "viewer phone" : "viewer"} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={trapTab}>
      <header className="viewer-head">
        <div>
          <h2 id={titleId}>{run.title}</h2>
          {subtitle !== undefined && <p>{subtitle}</p>}
        </div>
        <span className="viewer-count">{caption && phone ? `${caption.stop} · ${position}` : position}</span>
        {coverControl && <span className="viewer-cover">{coverControl}</span>}
        <button ref={close} type="button" className="close" onClick={onClose}>{words.photo.viewerClose}</button>
      </header>
      {/* The dark area around the photo closes the viewer; the photo and the controls on it do not. */}
      <div className="viewer-stage" {...touch} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <LargePhoto photos={photos} index={index} />
        {photos[index]?.estimated !== undefined && <EstimateTag key={index} kind={photos[index].estimated} />}
        {!phone && <PhotoSteps photos={photos} index={index} onShow={onShow} />}
      </div>
    </section>
  );
}
