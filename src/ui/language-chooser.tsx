import { useContext, useRef, useState, type KeyboardEvent } from "react";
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
      // In the language just chosen, which the screen's own words are still catching up with. The
      // browser's own error is kept for its details, not said in the message.
      const said = wordsFor(language).language.keepFailed;
      onError(errorReport(said, e, said));
    }
  };

  const item: MenuItem = {
    label: words.language.label,
    onChoose: () => {
      opener.current = document.activeElement;
      setOpen(true);
    },
  };
  // The arrows only move the focus, and Enter or Space chooses: choosing closes the chooser, so
  // checking as the focus moves, as other radio groups do, would close it at the first arrow.
  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
    const from = radios.findIndex((radio) => radio === document.activeElement);
    radios[(from + step + radios.length) % radios.length]?.focus();
  };
  // Each language is named in its own, so it can be found by someone who cannot read the one in use.
  const choices: readonly [LanguageChoice, string][] = [["auto", words.language.automatic], ["en", languageNames.en], ["zh-Hant", languageNames["zh-Hant"]]];
  const dialog = open && createPortal(
    <Dialog title={words.language.label} onClose={close} actions={<button type="button" className="secondary" onClick={close}>{words.language.close}</button>}>
      <div className="language-choices" role="radiogroup" aria-label={words.language.label} onKeyDown={moveFocus}>
        {choices.map(([value, name]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={value === chosen}
            // One stop for Tab, as a radio group is; the arrows move within it.
            tabIndex={value === chosen ? 0 : -1}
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
