import type { CoverTarget, PhotoId } from "../domain";
import { useWords } from "./language-context";
import { Menu } from "./Menu";

/** How the photo shown stands to one cover it could be: its log's, or its group's. */
export interface CoverOffer {
  target: CoverTarget;
  /** The log's title or the group's name. */
  name: string;
  isCover: boolean;
  /** It is the cover because the user chose it. */
  chosen: boolean;
}

/**
 * The cover control in the photo viewer's head (spec/features/timeline.md, "A log's own cover"):
 * what the photo already is, "Use automatic cover" for a choice, and "Set as cover" for the rest.
 * `offers` are the log's, and the group's when the log is a stop of one.
 */
export function CoverControl({ photo, offers, waiting, onChoose }: {
  photo: PhotoId;
  offers: readonly CoverOffer[];
  /** The trip has work running. */
  waiting: boolean;
  onChoose: (target: CoverTarget, photo: PhotoId | undefined) => void;
}) {
  const words = useWords();
  const chosen = offers.filter((o) => o.chosen);
  const rest = offers.filter((o) => !o.isCover);
  return (
    <>
      {offers.filter((o) => o.isCover).map((o) => <span key={"log" in o.target ? "log" : "group"} className="viewer-cover-mark">{"log" in o.target ? words.cover.cover : words.cover.groupCover}</span>)}
      {chosen.map((o) => (
        <button key={"log" in o.target ? "log" : "group"} type="button" className="viewer-cover-button" disabled={waiting} onClick={() => { onChoose(o.target, undefined); }}>
          {chosen.length > 1 ? words.cover.automaticOf(o.name) : words.cover.automatic}
        </button>
      ))}
      {rest.length > 0 && (offers.length === 1 ? (
        <button type="button" className="viewer-cover-button" disabled={waiting} onClick={() => { rest.forEach((o) => { onChoose(o.target, photo); }); }}>{words.cover.set}</button>
      ) : (
        // With a group there are two covers to mean, so the choice is named even when one is left.
        <Menu
          label={words.cover.set}
          icon={words.cover.set}
          disabled={waiting}
          className="viewer-cover-menu"
          buttonClassName="viewer-cover-button"
          itemsClassName="add-menu viewer-cover-items"
          items={rest.map((o) => ({ label: words.cover.of(o.name), onChoose: () => { onChoose(o.target, photo); } }))}
        />
      ))}
    </>
  );
}
