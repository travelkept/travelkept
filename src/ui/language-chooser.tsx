import { useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { saveLanguageChoice } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { htmlLang, type LanguageChoice } from "./language";
import { LanguageContext, useWords } from "./language-context";
import type { MenuItem } from "./Menu";
import { Dialog } from "./TripDialogs";
import { languageNames, wordsFor } from "./words";

/**
 * "Language" and its chooser, for every menu that offers it (spec/platform.md, "The interface
 * language"): `item` goes in the menu, and `dialog` is drawn while `open`.
 */
export function useLanguageChooser(onError: (report: ErrorReport) => void) {
  const { chosen, choose } = useContext(LanguageContext);
  const words = useWords();
  const [open, setOpen] = useState(false);
  // The menu's button, which gets focus back when the chooser closes.
  const opener = useRef<Element>(null);

  const close = () => {
    setOpen(false);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };
  const pick = (next: LanguageChoice) => {
    // Applied even when it cannot be kept, until the app is closed.
    const language = choose(next);
    close();
    try {
      saveLanguageChoice(next);
    } catch (e) {
      // In the language just chosen, which the screen's own words are still catching up with.
      onError(errorReport(wordsFor(language).language.keepFailed, e));
    }
  };

  const item: MenuItem = {
    label: words.language.label,
    onChoose: () => {
      opener.current = document.activeElement;
      setOpen(true);
    },
  };
  // Each language is named in its own, so it can be found by someone who cannot read the one in use.
  const choices: readonly [LanguageChoice, string][] = [["auto", words.language.automatic], ["en", languageNames.en], ["zh-Hant", languageNames["zh-Hant"]]];
  const dialog = open && createPortal(
    <Dialog title={words.language.label} onClose={close} actions={<button type="button" className="secondary" onClick={close}>{words.language.close}</button>}>
      <div className="language-choices" role="group" aria-label={words.language.label}>
        {choices.map(([value, name]) => (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={value === chosen}
            lang={value === "auto" ? undefined : htmlLang[value]}
            autoFocus={value === chosen}
            onClick={() => { pick(value); }}
          >
            {name}
          </button>
        ))}
      </div>
    </Dialog>,
    document.body,
  );
  return { item, dialog, open };
}
