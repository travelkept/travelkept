import { useEffect, useId, useRef, useState } from "react";
import { LargePhoto } from "./DesktopCard";
import { GroupTitle } from "./GroupCard";
import { groupPosition, type GroupView } from "./group-views";
import { EstimateRing, EstimateTag, PhotoLock, thumbLabel } from "./log-parts";
import { coverIndex } from "./shown-photos";
import { useSheetDrag } from "./use-sheet-drag";

/**
 * A group opened on a phone, in the sheet a log opens in: all its stops' photos, shown as a log's
 * are, with nothing to edit (spec/features/timeline.md, "Opening a group").
 */
export function GroupSheet({ view, viewedIndex, onView, onClose }: {
  view: GroupView;
  /** The photo the viewer shows while it is open on this group, which the sheet follows. */
  viewedIndex: number | undefined;
  onView: (index: number) => void;
  onClose: () => void;
}) {
  const { photos } = view;
  const [chosen, setChosen] = useState(() => coverIndex(photos));
  if (viewedIndex !== undefined && viewedIndex !== chosen) setChosen(viewedIndex);
  const shown = Math.max(0, Math.min(chosen, photos.length - 1));
  const titleId = useId();
  const sheet = useRef<HTMLElement>(null);
  useSheetDrag(sheet, true, onClose);
  // While the viewer is open, Escape is the viewer's to answer.
  const viewing = viewedIndex !== undefined;
  useEffect(() => {
    if (viewing) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose, viewing]);

  const photo = photos[shown];
  return (
    <section ref={sheet} className="sheet" role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-body">
        {photo && (
          <div className="cover">
            <LargePhoto photos={photos} index={shown} onOpen={() => { onView(shown); }} />
            {photo.estimated !== undefined && <EstimateTag key={shown} kind={photo.estimated} />}
            <span className="count">{groupPosition(view, shown)}</span>
          </div>
        )}
        <div className="sheet-head">
          <div>
            <h2 id={titleId}><GroupTitle view={view} /></h2>
            <p className="when">{view.counts}</p>
          </div>
          <div className="sheet-actions">
            <button type="button" className="close" onClick={onClose}>Close</button>
          </div>
        </div>
        {photos.length > 1 && (
          <div className="thumbs">
            {photos.map((p, i) => (
              <button
                key={`${p.url ?? "missing"}-${String(i)}`}
                type="button"
                className={i === shown ? "thumb on" : "thumb"}
                style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                aria-label={thumbLabel(p, i)}
                aria-pressed={i === shown}
                onClick={() => { setChosen(i); }}
              >
                {p.estimated !== undefined && (
                  <span className="thumb-mark">
                    <EstimateRing />
                  </span>
                )}
                <PhotoLock photo={p} />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
