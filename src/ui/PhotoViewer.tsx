import { useEffect, useRef, type KeyboardEvent } from "react";
import { LargePhoto, PhotoSteps } from "./DesktopCard";
import { useViewerTouch } from "./use-viewer-touch";
import { dayAndDate, EstimateTag, logTitle, photoPosition, ShiftMark, type Card } from "./log-parts";

/**
 * A log's photos over the whole window, opened from a desktop card's main photo
 * (spec/features/timeline.md, "Layout"). It is modal: focus stays inside, the arrow keys move
 * through the photos, and Escape or a click on the dark area around the photo closes it. Whoever opened it holds which photo is shown, so the
 * card or sheet follows and the viewer outlives a change of arrangement.
 *
 * On a phone it is black, its head shows only the photo's time and position and Close (the title
 * stays as the dialog's name for assistive technology), and touch takes the place of the step
 * buttons: swipes, pinch and double tap ("On a phone").
 */
export function PhotoViewer({ card, index, phone, onShow, onClose }: { card: Card; index: number; phone: boolean; onShow: (i: number) => void; onClose: () => void }) {
  const dialog = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = `viewer-${card.entry.log.id}`;
  const last = card.photos.length - 1;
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

  // Tab and Shift+Tab wrap around inside the viewer rather than reach the page behind it.
  const trapTab = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || !dialog.current) return;
    const stops = [...dialog.current.querySelectorAll<HTMLElement>("button")];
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
          <h2 id={titleId}>{logTitle(card)}</h2>
          <p>
            {dayAndDate(card)}
            <ShiftMark card={card} long />
          </p>
        </div>
        <span className="viewer-count">{photoPosition(card.photos, index)}</span>
        <button ref={close} type="button" className="close" onClick={onClose}>Close</button>
      </header>
      {/* The dark area around the photo closes the viewer; the photo and the controls on it do not. */}
      <div className="viewer-stage" {...touch} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <LargePhoto photos={card.photos} index={index} />
        {card.photos[index]?.estimated !== undefined && <EstimateTag key={index} kind={card.photos[index].estimated} />}
        {!phone && <PhotoSteps photos={card.photos} index={index} onShow={onShow} />}
      </div>
    </section>
  );
}
