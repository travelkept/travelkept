import { useRef, type MouseEvent, type ReactNode } from "react";
import { ChangeCover, type CoverState } from "./CoverPicker";
import { CardPhotos, IN_VIEW, useNear, useShownPhoto } from "./DesktopCard";
import { dayColor } from "./format";
import { groupPosition, type GroupView } from "./group-views";
import { useLanguage, useWords } from "./language-context";
import { Menu, MoreIcon } from "./Menu";
import { usePreferredPhotos } from "./preferred-photos";
import { coversFirst } from "./shown-photos";

/** What a group's "⋯" menu does. */
export interface GroupChanges {
  waiting: boolean;
  onRename: () => void;
  onUngroup: () => void;
}

/** The group's "⋯" menu, the same on its card and by its day's heading. */
export function GroupMenu({ name, changes, ...classes }: { name: string; changes: GroupChanges; className: string; buttonClassName: string; itemsClassName: string }) {
  const words = useWords().groups;
  return (
    <Menu
      label={words.more(name)}
      icon={<MoreIcon />}
      {...classes}
      items={[
        { label: words.rename, disabled: changes.waiting, onChoose: changes.onRename },
        { label: words.ungroup, disabled: changes.waiting, onChoose: changes.onUngroup },
      ]}
    />
  );
}

/**
 * A group's card, one for the whole run, standing where its first stop would be. Its stops are
 * not inside it: when expanded their own cards follow it. A tap anywhere but the chevron and the
 * menu opens it, as a log opens.
 */
export function GroupCard({ view, list, current, expanded, choosing, onExpand, onCollapse, onOpen, changes, viewedIndex, onView, coverState, coverPicks, onChangeCover }: {
  view: GroupView;
  /** A desktop's list, rather than a phone's row. */
  list: boolean;
  /** One of its stops is current. */
  current: boolean;
  expanded: boolean;
  /** Logs are being chosen: a tap expands the group. */
  choosing: boolean;
  onExpand: () => void;
  /** Absent while the group cannot be collapsed. */
  onCollapse: (() => void) | undefined;
  onOpen: () => void;
  /** The menu's Rename and Ungroup; absent where a group cannot be changed. */
  changes?: GroupChanges | undefined;
  /** The photo the viewer shows while it is open on this group, which a desktop's card follows. */
  viewedIndex: number | undefined;
  /** Opens the viewer on a desktop's large photo. */
  onView: (index: number) => void;
  coverState: CoverState;
  coverPicks: number;
  onChangeCover: (button: HTMLElement) => void;
}) {
  const groupWords = useWords().groups;
  const { group, cards, counts, mosaic } = view;
  const color = dayColor(cards[0]?.day.number ?? 1);
  // Only one card of the row is lifted: of an open group it is the current stop's own, not this one.
  const lifted = current && !expanded && !list;
  const onClick = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("button:not(.card-title), .log-photos, .group-menu")) return;
    if (choosing) onExpand();
    else onOpen();
  };
  const chevron = (
    <button
      type="button"
      className={`group-chevron${expanded ? " open" : ""}`}
      disabled={expanded && !onCollapse}
      onClick={expanded ? onCollapse : onExpand}
    >
      {/* Its name is its text; the arrow is drawn, and the stylesheet turns it to where the stops are. */}
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      <span className="name-only">{expanded ? groupWords.hideStops : groupWords.showStops(cards.length)}</span>
    </button>
  );
  const menu = changes && <GroupMenu name={group.name} changes={changes} className="group-menu" buttonClassName="trip-menu-button" itemsClassName="add-menu group-menu-items" />;
  const words: ReactNode = (
    <>
      <button type="button" className="card-title"><GroupTitle view={view} /></button>
      <span className="card-meta"><span>{counts}</span></span>
    </>
  );
  return (
    <article
      className={`group-card${current ? " current" : ""}${lifted ? " lifted" : ""}`}
      data-group-id={group.id}
      tabIndex={-1}
      aria-label={group.name}
      aria-current={current ? "true" : undefined}
      style={current ? (list ? { outlineColor: color } : { borderColor: color }) : undefined}
      onClick={onClick}
    >
      {list ? (
        <>
          <div className="group-head">
            {chevron}
            <div className="group-words">{words}</div>
            {menu}
          </div>
          {view.photos.length > 0 && <GroupPhotos view={view} viewedIndex={viewedIndex} onView={onView} coverState={coverState} coverPicks={coverPicks} onChangeCover={onChangeCover} />}
        </>
      ) : (
        <>
          {mosaic.length > 0 && (
            <div className={`group-mosaic tiles-${String(mosaic.length)}`}>
              {mosaic.map((p) => <span key={p.id} className="todo-tile">{p.url ? <img src={p.url} alt="" loading="lazy" decoding="async" /> : null}</span>)}
            </div>
          )}
          <div className="group-text">
            <div className="group-words">{words}</div>
            {menu}
            {chevron}
          </div>
        </>
      )}
    </article>
  );
}

/** "故宫博物院 · 11:18–13:27", on the card and on the open group. */
export function GroupTitle({ view }: { view: GroupView }) {
  return <><span>{view.group.name}</span><span className="group-dot">{" · "}</span><span className="group-time">{view.time}</span></>;
}

/** A desktop's card holds every photo of the group, shown as a log's card shows its own. */
function GroupPhotos({ view, viewedIndex, onView, coverState, coverPicks, onChangeCover }: {
  view: GroupView;
  viewedIndex: number | undefined;
  onView: (index: number) => void;
  coverState: CoverState;
  coverPicks: number;
  onChangeCover: (button: HTMLElement) => void;
}) {
  const language = useLanguage();
  const self = useRef<HTMLDivElement>(null);
  const near = useNear(self);
  usePreferredPhotos(useNear(self, IN_VIEW) ? "in view" : "", () => coversFirst([view.photos], new Set(view.mosaic.slice(0, 1).map((p) => p.id))));
  const [shown, setShown] = useShownPhoto(view.photos, viewedIndex, view.mosaic[0]?.id, coverPicks);
  return (
    <div ref={self} className="group-photos">
      <CardPhotos photos={view.photos} index={shown} near={near} position={groupPosition(language, view, shown)} onShow={setShown} onOpen={() => { onView(shown); }} cover={<ChangeCover state={coverState} onOpen={onChangeCover} />} />
    </div>
  );
}
