import { useEffect, useId, useRef } from "react";
import { ChangeCover, type CoverState } from "./CoverPicker";
import { LargePhoto, useShownPhoto } from "./DesktopCard";
import { GroupTitle } from "./GroupCard";
import { groupPosition, type GroupView } from "./group-views";
import { useLanguage, useWords } from "./language-context";
import { EstimateRing, EstimateTag, thumbLabel } from "./log-parts";
import { useSheetDrag } from "./use-sheet-drag";

/**
 * A group opened on a phone, in the sheet a log opens in: all its stops' photos, shown as a log's
 * are, with nothing to edit (spec/features/timeline.md, "Opening a group").
 */
export function GroupSheet({ view, viewedIndex, onView, onClose, coverState, coverPicks, onChangeCover }: {
  view: GroupView;
  /** The photo the viewer shows while it is open on this group, which the sheet follows. */
  viewedIndex: number | undefined;
  onView: (index: number) => void;
  onClose: () => void;
  coverState: CoverState;
  coverPicks: number;
  onChangeCover: (button: HTMLElement) => void;
}) {
  const language = useLanguage();
  const words = useWords().groups;
  const { photos } = view;
  const [shown, setShown] = useShownPhoto(photos, viewedIndex, view.mosaic[0]?.id, coverPicks);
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
            <span className="count">{groupPosition(language, view, shown)}</span>
            <ChangeCover state={coverState} onOpen={onChangeCover} />
          </div>
        )}
        <div className="sheet-head">
          <div>
            <h2 id={titleId}><GroupTitle view={view} /></h2>
            <p className="when">{view.counts}</p>
          </div>
          <div className="sheet-actions">
            <button type="button" className="close" onClick={onClose}>{words.close}</button>
          </div>
        </div>
        {photos.length > 1 && (
          <div className="thumbs">
            {photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={i === shown ? "thumb on" : "thumb"}
                style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                aria-label={thumbLabel(p, i, language)}
                aria-pressed={i === shown}
                onClick={() => { setShown(i); }}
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
