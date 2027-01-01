import { appVersion } from "../platform";
import type { ErrorReport } from "./ErrorNotice";
import { useLanguageChooser } from "./language-chooser";
import { useWords } from "./language-context";
import { Menu, MoreIcon } from "./Menu";

/** The menu of what is not about one trip, at the top of the screens that have no trip open, with the app's version at its foot (spec/platform.md, "Versions"). */
export function AppMenu({ onError }: { onError: (report: ErrorReport) => void }) {
  const words = useWords();
  const language = useLanguageChooser(onError);
  return (
    <>
      <Menu label={words.menu.button} icon={<MoreIcon />} className="app-menu" buttonClassName="trip-menu-button" itemsClassName="add-menu trip-menu-items" items={[language.item]} footer={words.menu.version(appVersion())} />
      {language.dialog}
    </>
  );
}
