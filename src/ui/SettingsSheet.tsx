import { useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardSize, NameLookup } from "../storage";
import { chooseCardSize, useCardSize } from "./card-size-setting";
import type { ErrorReport } from "./ErrorNotice";
import { LanguageChoices } from "./LanguageChoices";
import { useWords } from "./language-context";
import { useMenuDialog, type MenuItem } from "./Menu";
import { chooseNameLookup, useNameLookupChoice } from "./name-lookup-setting";
import { SettingsFoot } from "./SettingsFoot";
import { Dialog } from "./TripDialogs";

/**
 * "Settings…" and the one sheet it opens, the same from the trip menu and from the menu of the list
 * and the new-trip form (spec/features/trips.md, "Settings"): `item` goes in the menu, which never
 * disables it, and `dialog` is drawn while `open`. `lookup` is false where nothing is ever looked
 * up, as in the demo.
 */
export function useSettings(onError: (report: ErrorReport) => void, { lookup }: { lookup: boolean }) {
  const words = useWords();
  const { open, show, close } = useMenuDialog();
  const item: MenuItem = { label: words.settings.item, onChoose: show };
  // On the page itself, so no click or key in it reaches the screen whose menu opened it.
  const dialog = open && createPortal(<SettingsSheet lookup={lookup} foot={<SettingsFoot onError={onError} />} onClose={close} onError={onError} />, document.body);
  return { item, dialog, open, close };
}

function SettingsSheet({ lookup, foot, onClose, onError }: {
  lookup: boolean;
  /** Below the settings, above "Close": where the version line and "Check for updates" go. */
  foot?: ReactNode;
  onClose: () => void;
  onError: (report: ErrorReport) => void;
}) {
  const words = useWords();
  const size = useCardSize();
  const lookingUp = useNameLookupChoice();
  const { cardSize, nameLookup } = words;
  const sizes: readonly Segment<CardSize>[] = [["small", cardSize.small, cardSize.smallName], ["medium", cardSize.medium, cardSize.mediumName], ["large", cardSize.large, cardSize.largeName]];
  const switches: readonly Segment<NameLookup>[] = [["on", nameLookup.on, nameLookup.onName], ["off", nameLookup.off, nameLookup.offName]];
  return (
    <Dialog
      title={words.settings.title}
      description={words.settings.subtitle}
      className="settings"
      alone
      onClose={onClose}
      actions={<button type="button" className="secondary" onClick={onClose}>{words.settings.close}</button>}
    >
      <LanguageChoices onError={onError} />
      {/* The stylesheet leaves this row out on a desktop, whose list of cards has no size to choose. */}
      <Segmented className="setting setting-card-size" label={cardSize.label} segments={sizes} value={size} onChoose={(next) => { chooseCardSize(next, onError); }} />
      {lookup && (
        <Segmented className="setting" label={nameLookup.label} description={nameLookup.explanation} segments={switches} value={lookingUp} onChoose={(next) => { chooseNameLookup(next, nameLookup, onError); }} />
      )}
      {foot}
    </Dialog>
  );
}

/** A value, what its button shows, and the button's accessible name. */
type Segment<T> = readonly [T, string, string];

/** A row that sets one of a few values: its label, then its buttons side by side. */
function Segmented<T extends string>({ className, label, description, segments, value, onChoose }: {
  className: string;
  /** The row's visible label, and the group's accessible name. */
  label: string;
  /** A line under the row that also describes the group. */
  description?: string;
  segments: readonly Segment<T>[];
  value: T;
  onChoose: (value: T) => void;
}) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <div className={className} role="group" aria-labelledby={labelId} aria-describedby={description === undefined ? undefined : descriptionId}>
      <span id={labelId} className="setting-label">{label}</span>
      <span className="setting-segments">
        {segments.map(([segment, short, name]) => (
          <button key={segment} type="button" aria-label={name} aria-pressed={segment === value} onClick={() => { onChoose(segment); }}>{short}</button>
        ))}
      </span>
      {description !== undefined && <p id={descriptionId} className="setting-description">{description}</p>}
    </div>
  );
}
