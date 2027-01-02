import type { ErrorReport } from "./ErrorNotice";
import { useInstallItem } from "./Install";
import { useWords } from "./language-context";
import { Menu, MoreIcon } from "./Menu";
import { useSettings } from "./SettingsSheet";

/** The menu of what is not about one trip, at the top of the screens that have no trip open. */
export function AppMenu({ onError }: { onError: (report: ErrorReport) => void }) {
  const words = useWords();
  const settings = useSettings(onError, { lookup: true });
  const install = useInstallItem();
  return (
    <>
      <Menu label={words.menu.button} icon={<MoreIcon />} className="app-menu" buttonClassName="trip-menu-button" itemsClassName="add-menu trip-menu-items" items={[settings.item, ...install.items]} />
      {settings.dialog}
      {install.dialog}
    </>
  );
}
